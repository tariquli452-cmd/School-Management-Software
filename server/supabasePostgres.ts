import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { db } from './db.ts';

// Parse PostgreSQL BIGINT (OID 20) as JS number for clean ID fidelity with SQLite
pg.types.setTypeParser(20, (val: string) => Number(val));

interface SyncTableSpec {
  name: string;
  pk: string;
  pkType: 'text' | 'bigint';
  hasSequence: boolean;
}

// Topological order: parent tables first, dependent child tables last
export const SYNC_TABLES: readonly SyncTableSpec[] = [
  { name: 'system_config', pk: 'key', pkType: 'text', hasSequence: false },
  { name: 'super_admin_credentials', pk: 'id', pkType: 'bigint', hasSequence: false },
  { name: 'schools', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'subscription_payment_requests', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'school_settings', pk: 'id', pkType: 'bigint', hasSequence: false },
  { name: 'admin_credentials', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'admin_emails', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'students', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'teachers', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'subjects', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'marks', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'fees', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'routines', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'exam_schedules', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'attendance', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'notices', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'payment_requests', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'online_admissions', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'public_applicants', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'teacher_attendance', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'homework', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'leave_requests', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'accounts_ledger', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'class_sections', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'teacher_payroll', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'holidays', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'exam_rooms', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'audit_logs', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'class_fee_structures', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'library_books', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'library_issues', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'transport_routes', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'transport_allocations', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'hostel_rooms', pk: 'id', pkType: 'bigint', hasSequence: true },
  { name: 'hostel_allocations', pk: 'id', pkType: 'bigint', hasSequence: true },
];

const BATCH_SIZE = 150;

let pool: pg.Pool | null = null;
let configured = false;
let connected = false;
let hydrationFailed = false;
let lastSyncedAt = '';
let lastError = '';
let syncQueue: Promise<void> = Promise.resolve();
let scheduledTimer: NodeJS.Timeout | null = null;
const lastSyncedHashes = new Map<string, string>();
const sqliteColsCache = new Map<string, string[]>();

function getDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL || process.env.SUPABASE_DB_URL || '';
  return raw.trim();
}

function stripOuterQuotes(value: string): string {
  let out = value.trim();
  if (
    (out.startsWith('"') && out.endsWith('"') && out.length >= 2) ||
    (out.startsWith("'") && out.endsWith("'") && out.length >= 2)
  ) {
    out = out.slice(1, -1).trim();
  }
  return out;
}

export function normalizeDatabaseUrl(
  raw: string
): { ok: true; url: string } | { ok: false; reason: string } {
  let candidate = stripOuterQuotes(raw);
  if (!candidate) {
    return { ok: true, url: '' };
  }

  // Handle accidental copy-paste of "DATABASE_URL=postgresql://..."
  if (/^(?:DATABASE_URL|SUPABASE_DB_URL)\s*=/i.test(candidate)) {
    candidate = stripOuterQuotes(candidate.replace(/^(?:DATABASE_URL|SUPABASE_DB_URL)\s*=/i, ''));
  }
  if (!candidate) {
    return { ok: true, url: '' };
  }

  if (/^https?:\/\//i.test(candidate)) {
    return {
      ok: false,
      reason:
        'DATABASE_URL must be the postgresql:// Session Pooler URI (port 5432), not an https:// Project URL.',
    };
  }

  if (!/^postgres(?:ql)?:\/\//i.test(candidate)) {
    return {
      ok: false,
      reason:
        'DATABASE_URL must start with postgresql:// or postgres:// (copy the Supabase Session Pooler URI, port 5432).',
    };
  }

  // Recover URLs whose password contains unencoded special chars (@, #, ?, /, :, %, etc.)
  // Must run BEFORE new URL(), which can silently treat '#' or '?' as fragment/query.
  const match = candidate.match(
    /^(postgres(?:ql)?:\/\/)([^:/?#\s]+):(.+)@([^/@?#\s]+(?::\d+)?(?:[/?#].*)?)$/i
  );
  if (match) {
    const [, scheme, user, rawPass, rest] = match;
    let decodedPass = rawPass;
    try {
      decodedPass = decodeURIComponent(rawPass);
    } catch {
      decodedPass = rawPass;
    }
    if (/^\[YOUR[-_ ]?PASSWORD\]$/i.test(decodedPass)) {
      return {
        ok: false,
        reason: 'Replace [YOUR-PASSWORD] in DATABASE_URL with your real Supabase database password.',
      };
    }
    if (/[@#?/\s:]/.test(rawPass)) {
      const rebuilt = `${scheme}${user}:${encodeURIComponent(decodedPass)}@${rest}`;
      try {
        const parsed = new URL(rebuilt);
        if (parsed.hostname) {
          return { ok: true, url: rebuilt };
        }
      } catch {
        // Fall through to standard parser error
      }
    }
  }

  // Fast path: already a valid URL
  try {
    const parsed = new URL(candidate);
    if (parsed.hostname) {
      let decodedPwd = parsed.password;
      try {
        decodedPwd = decodeURIComponent(parsed.password);
      } catch {
        decodedPwd = parsed.password;
      }
      if (/^\[YOUR[-_ ]?PASSWORD\]$/i.test(decodedPwd)) {
        return {
          ok: false,
          reason: 'Replace [YOUR-PASSWORD] in DATABASE_URL with your real Supabase database password.',
        };
      }
      return { ok: true, url: candidate };
    }
  } catch {
    // Fall through to clear error
  }

  return {
    ok: false,
    reason:
      'DATABASE_URL is not a valid PostgreSQL URI. Copy the Supabase Session Pooler URI (port 5432) and remove extra spaces, quotes, or [ ] brackets.',
  };
}

function isLocalConnection(connStr: string): boolean {
  try {
    const parsed = new URL(connStr);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

function getSqliteColumns(tableName: string): string[] {
  const cached = sqliteColsCache.get(tableName);
  if (cached) return cached;
  const cols = (db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
  sqliteColsCache.set(tableName, cols);
  return cols;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function hashRows(rows: Array<Record<string, unknown>>): string {
  return crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

function readAllSqliteRows(spec: SyncTableSpec): Array<Record<string, unknown>> {
  return db
    .prepare(`SELECT * FROM ${spec.name} ORDER BY ${spec.pk} ASC`)
    .all() as Array<Record<string, unknown>>;
}

function safeErrorMessage(err: unknown): string {
  if (!err) return 'Unknown database error';
  const msg = err instanceof Error ? err.message : String(err);
  // Strip any accidental connection URI fragments
  return msg.replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]').slice(0, 240);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function applySchema(client: pg.PoolClient): Promise<void> {
  const schemaPath = path.resolve(process.cwd(), 'supabase', 'schema.sql');
  if (!fs.existsSync(schemaPath)) {
    throw new Error('supabase/schema.sql file is missing');
  }
  const sql = fs.readFileSync(schemaPath, 'utf8');
  await client.query(sql);
}

async function hasExistingPostgresData(client: pg.PoolClient): Promise<boolean> {
  const checks = ['super_admin_credentials', 'schools', 'students', 'admin_credentials'];
  for (const tbl of checks) {
    const res = await client.query(`SELECT COUNT(*)::int AS cnt FROM ${quoteIdent(tbl)}`);
    const cnt = Number(res.rows[0]?.cnt || 0);
    if (cnt > 0) return true;
  }
  return false;
}

async function hydrateSqliteFromPostgres(client: pg.PoolClient): Promise<void> {
  const fetched = new Map<string, Array<Record<string, unknown>>>();

  for (const spec of SYNC_TABLES) {
    const res = await client.query(
      `SELECT * FROM ${quoteIdent(spec.name)} ORDER BY ${quoteIdent(spec.pk)} ASC`
    );
    fetched.set(spec.name, res.rows as Array<Record<string, unknown>>);
  }

  db.pragma('foreign_keys = OFF');
  try {
    const tx = db.transaction(() => {
      // Delete existing working cache children first
      for (let i = SYNC_TABLES.length - 1; i >= 0; i -= 1) {
        db.prepare(`DELETE FROM ${SYNC_TABLES[i].name}`).run();
      }
      // Insert parents first with exact column intersection
      for (const spec of SYNC_TABLES) {
        const rows = fetched.get(spec.name) || [];
        if (rows.length === 0) continue;
        const sqliteCols = new Set(getSqliteColumns(spec.name));
        const sampleCols = Object.keys(rows[0]).filter((c) => sqliteCols.has(c));
        if (sampleCols.length === 0) continue;
        const colList = sampleCols.join(', ');
        const placeholders = sampleCols.map(() => '?').join(', ');
        const stmt = db.prepare(
          `INSERT INTO ${spec.name} (${colList}) VALUES (${placeholders})`
        );
        for (const row of rows) {
          stmt.run(...sampleCols.map((c) => (row[c] === undefined ? null : row[c])));
        }
      }
    });
    tx.immediate();
  } finally {
    db.pragma('foreign_keys = ON');
  }

  // Record hashes matching what is now in both SQLite and Postgres
  lastSyncedHashes.clear();
  for (const spec of SYNC_TABLES) {
    const currentRows = readAllSqliteRows(spec);
    lastSyncedHashes.set(spec.name, hashRows(currentRows));
  }
}

async function getPgColumns(client: pg.PoolClient, tableName: string): Promise<Set<string>> {
  const res = await client.query(
    `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1`,
    [tableName]
  );
  return new Set(res.rows.map((r) => String(r.column_name)));
}

async function upsertTableRows(
  client: pg.PoolClient,
  spec: SyncTableSpec,
  rows: Array<Record<string, unknown>>,
  pgCols: Set<string>
): Promise<void> {
  if (rows.length === 0) return;
  const cols = Object.keys(rows[0]).filter((c) => pgCols.has(c));
  if (cols.length === 0) return;

  const quotedCols = cols.map(quoteIdent).join(', ');
  const nonPkCols = cols.filter((c) => c !== spec.pk);
  const updateClause =
    nonPkCols.length > 0
      ? `DO UPDATE SET ${nonPkCols.map((c) => `${quoteIdent(c)} = EXCLUDED.${quoteIdent(c)}`).join(', ')}`
      : 'DO NOTHING';

  for (let start = 0; start < rows.length; start += BATCH_SIZE) {
    const batch = rows.slice(start, start + BATCH_SIZE);
    const values: unknown[] = [];
    const tupleSql: string[] = [];

    for (const row of batch) {
      const rowPlaceholders: string[] = [];
      for (const col of cols) {
        values.push(row[col] === undefined ? null : row[col]);
        rowPlaceholders.push(`$${values.length}`);
      }
      tupleSql.push(`(${rowPlaceholders.join(', ')})`);
    }

    await client.query(
      `INSERT INTO ${quoteIdent(spec.name)} (${quotedCols}) VALUES ${tupleSql.join(', ')} ON CONFLICT (${quoteIdent(spec.pk)}) ${updateClause}`,
      values
    );
  }
}

async function deleteRemovedTableRows(
  client: pg.PoolClient,
  spec: SyncTableSpec,
  rows: Array<Record<string, unknown>>
): Promise<void> {
  if (rows.length === 0) {
    await client.query(`DELETE FROM ${quoteIdent(spec.name)}`);
    return;
  }
  const keepIds = rows.map((r) => r[spec.pk]);
  const arrayCast = spec.pkType === 'bigint' ? 'bigint[]' : 'text[]';
  await client.query(
    `DELETE FROM ${quoteIdent(spec.name)} WHERE NOT (${quoteIdent(spec.pk)} = ANY($1::${arrayCast}))`,
    [keepIds]
  );
}

async function resetPgSequence(client: pg.PoolClient, spec: SyncTableSpec): Promise<void> {
  if (!spec.hasSequence) return;
  await client.query(
    `SELECT setval(pg_get_serial_sequence($1, 'id'), COALESCE((SELECT MAX(id) FROM ${quoteIdent(spec.name)}), 1), (SELECT COUNT(*) > 0 FROM ${quoteIdent(spec.name)}))`,
    [spec.name]
  );
}

async function runSyncChangedTables(forceAll = false): Promise<boolean> {
  if (!pool) return false;

  const changed: Array<{
    spec: SyncTableSpec;
    rows: Array<Record<string, unknown>>;
    nextHash: string;
  }> = [];

  for (const spec of SYNC_TABLES) {
    const rows = readAllSqliteRows(spec);
    const nextHash = hashRows(rows);
    if (forceAll || lastSyncedHashes.get(spec.name) !== nextHash) {
      changed.push({ spec, rows, nextHash });
    }
  }

  if (changed.length === 0) return true;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Step 1: Delete removed rows in reverse order (children before parents)
    for (let i = changed.length - 1; i >= 0; i -= 1) {
      await deleteRemovedTableRows(client, changed[i].spec, changed[i].rows);
    }

    // Step 2: Upsert current rows in topological order (parents before children)
    for (const item of changed) {
      if (item.rows.length > 0) {
        const pgCols = await getPgColumns(client, item.spec.name);
        await upsertTableRows(client, item.spec, item.rows, pgCols);
      }
      await resetPgSequence(client, item.spec);
    }

    await client.query('COMMIT');

    for (const item of changed) {
      lastSyncedHashes.set(item.spec.name, item.nextHash);
    }
    connected = true;
    lastSyncedAt = new Date().toISOString();
    lastError = '';
    return true;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    connected = false;
    lastError = safeErrorMessage(err);
    console.error('[Supabase Postgres] Sync failed:', lastError);
    return false;
  } finally {
    client.release();
  }
}

export async function initSupabasePostgres(): Promise<void> {
  const rawUrl = getDatabaseUrl();
  if (!rawUrl) {
    configured = false;
    connected = false;
    hydrationFailed = false;
    console.log('[Database] DATABASE_URL not set; using local SQLite mode.');
    return;
  }

  const normalized = normalizeDatabaseUrl(rawUrl);
  if (!normalized.ok) {
    configured = true;
    connected = false;
    hydrationFailed = true;
    lastError = normalized.reason;
    console.error('[Supabase Postgres] Startup connection failed:', lastError);
    return;
  }
  const url = normalized.url;
  if (!url) {
    configured = false;
    connected = false;
    hydrationFailed = false;
    console.log('[Database] DATABASE_URL not set; using local SQLite mode.');
    return;
  }

  configured = true;
  pool = new pg.Pool({
    connectionString: url,
    ssl: isLocalConnection(url) ? false : { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });

  pool.on('error', (err) => {
    lastError = safeErrorMessage(err);
    console.error('[Supabase Postgres] Pool error:', lastError);
  });

  const retryDelays = [1000, 2000, 4000];
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= retryDelays.length; attempt += 1) {
    let client: pg.PoolClient | null = null;
    try {
      client = await pool.connect();
      await applySchema(client);
      const hasData = await hasExistingPostgresData(client);
      if (hasData) {
        await hydrateSqliteFromPostgres(client);
        console.log('[Supabase Postgres] Hydrated all tables from Supabase Postgres.');
      } else {
        client.release();
        client = null;
        const seeded = await runSyncChangedTables(true);
        if (!seeded) {
          throw new Error(lastError || 'Initial Supabase Postgres seed failed');
        }
        console.log('[Supabase Postgres] Initialized empty Supabase Postgres schema and seeded defaults.');
      }
      connected = true;
      hydrationFailed = false;
      lastSyncedAt = new Date().toISOString();
      lastError = '';
      return;
    } catch (err) {
      lastErr = err;
      const errMsg = safeErrorMessage(err);
      if (/invalid url/i.test(errMsg)) {
        break;
      }
      if (attempt < retryDelays.length) {
        await sleep(retryDelays[attempt]);
      }
    } finally {
      if (client) client.release();
    }
  }

  connected = false;
  hydrationFailed = true;
  lastError = safeErrorMessage(lastErr);
  console.error('[Supabase Postgres] Startup connection failed:', lastError);
}

export function syncChangedTablesToSupabase(): Promise<void> {
  if (!pool || hydrationFailed) return Promise.resolve();
  syncQueue = syncQueue
    .then(async () => {
      await runSyncChangedTables(false);
    })
    .catch(() => {
      // already logged inside runSyncChangedTables
    });
  return syncQueue;
}

export function scheduleSupabaseSync(delayMs = 250): void {
  if (!pool || hydrationFailed) return;
  if (scheduledTimer) return;
  scheduledTimer = setTimeout(() => {
    scheduledTimer = null;
    void syncChangedTablesToSupabase();
  }, delayMs);
}

export function isSupabaseBootstrapBlocked(): boolean {
  return configured && hydrationFailed;
}

export function getSupabaseDatabaseStatus(): {
  engine: 'supabase_postgres' | 'sqlite_local';
  configured: boolean;
  connected: boolean;
  hydrationFailed: boolean;
  lastSyncedAt: string;
  tableCount: number;
} {
  return {
    engine: configured ? 'supabase_postgres' : 'sqlite_local',
    configured,
    connected,
    hydrationFailed,
    lastSyncedAt,
    tableCount: SYNC_TABLES.length,
  };
}

export async function flushSupabaseBeforeExit(): Promise<void> {
  if (scheduledTimer) {
    clearTimeout(scheduledTimer);
    scheduledTimer = null;
  }
  if (pool && !hydrationFailed) {
    await syncChangedTablesToSupabase();
    await pool.end().catch(() => {});
  }
}
