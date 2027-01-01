import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  clearSessionCookie,
  hashPassword,
  isRequestSecure,
  requireApplicantAuth,
  requireAuth,
  requireRole,
  setSessionCookie,
  signApplicantToken,
  signToken,
  timingSafeEqualStr,
  verifyPassword,
  type ApplicantAuthenticatedRequest,
  type AuthenticatedRequest,
  type UserRole,
} from './server/auth.ts';
import {
  CLASS_LIST,
  DEFAULT_SCHOOL_ID,
  db,
  generateNextSchoolId,
  getDefaultSchool,
  getSchoolById,
  initDatabase,
  isSchoolSubscriptionActive,
  normalizeSchoolId,
  type SchoolRecord,
} from './server/db.ts';
import {
  getMasterExcelBufferAndSync,
  getMasterExcelStatus,
  syncMasterAdmissionsExcel,
} from './server/excelMaster.ts';
import { registerSuperAdminRoutes } from './server/superAdminRoutes.ts';
import {
  flushSupabaseBeforeExit,
  initSupabasePostgres,
  scheduleSupabaseSync,
} from './server/supabasePostgres.ts';
import {
  DEFAULT_ADMIT_CARD_DESIGN,
  DEFAULT_ID_CARD_DESIGN,
  DEFAULT_MARKSHEET_DESIGN,
  normalizeAdmitCardDesign,
  normalizeDocumentDesign,
  normalizeIdCardDesign,
  normalizeMarksheetDesign,
} from './src/lib/documentDesign.ts';

initDatabase();

function safeSyncMasterExcel(schoolId: string = DEFAULT_SCHOOL_ID): void {
  void syncMasterAdmissionsExcel(schoolId).catch((err) => {
    console.error('Master Excel sync warning:', err instanceof Error ? err.message : err);
  });
}

safeSyncMasterExcel(DEFAULT_SCHOOL_ID);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Modern HTTP security headers (iframe-compatible for AI Studio preview)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(), payment=(), usb=()');
  if (isRequestSecure(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
});

app.use(express.json({ limit: '15mb' }));

// Schedule Supabase Postgres diff-sync after successful mutating API calls
app.use((req, res, next) => {
  if (
    req.path.startsWith('/api/') &&
    (req.method === 'POST' ||
      req.method === 'PUT' ||
      req.method === 'PATCH' ||
      req.method === 'DELETE')
  ) {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        scheduleSupabaseSync();
      }
    });
  }
  next();
});

function logAuditEntry(
  user: AuthenticatedRequest['authUser'] | undefined,
  action: string,
  module: string,
  targetLabel: string,
  details = ''
): void {
  if (!user || user.role === 'super_admin') return;
  try {
    db.prepare(
      `INSERT INTO audit_logs (
        school_id, actor_role, actor_code, actor_name, action, module, target_label, details, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      user.school_id,
      user.role,
      String(user.code || '').slice(0, 60),
      String(user.name || '').slice(0, 100),
      String(action || '').slice(0, 30),
      String(module || '').slice(0, 40),
      String(targetLabel || '').slice(0, 160),
      String(details || '').slice(0, 400),
      new Date().toISOString()
    );
  } catch (err) {
    console.error('Audit log warning:', err instanceof Error ? err.message : err);
  }
}

app.use((req, res, next) => {
  if (!['POST', 'PUT', 'DELETE'].includes(req.method) || !req.path.startsWith('/api/')) {
    next();
    return;
  }
  if (req.path.startsWith('/api/auth/') || req.path.startsWith('/api/super-admin/') || req.path.startsWith('/api/public/')) {
    next();
    return;
  }
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    const authUser = (req as AuthenticatedRequest).authUser;
    if (!authUser || authUser.role === 'super_admin') return;
    const parts = req.path.replace(/^\/api\//, '').split('/').filter(Boolean);
    const mod = parts[0] || 'system';
    if (mod === 'audit-logs') return;
    const action = req.method === 'DELETE' ? 'DELETE' : req.method === 'PUT' ? 'UPDATE' : 'CREATE';
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const targetCandidate =
      body.name ||
      body.title ||
      body.receipt_no ||
      body.student_code ||
      body.teacher_code ||
      body.room_no ||
      body.class_name ||
      body.fee_month ||
      body.salary_month ||
      body.holiday_date ||
      parts[1] ||
      '';
    const targetLabel = typeof targetCandidate === 'string' || typeof targetCandidate === 'number'
      ? String(targetCandidate).slice(0, 140)
      : '';
    const detailParts: string[] = [];
    if (parts.length > 1) detailParts.push(req.path);
    if (body.class_name && typeof body.class_name === 'string') detailParts.push(`Class: ${body.class_name.slice(0, 30)}`);
    if (body.exam_term && typeof body.exam_term === 'string') detailParts.push(`Term: ${body.exam_term.slice(0, 20)}`);
    if (body.amount !== undefined && !Number.isNaN(Number(body.amount))) detailParts.push(`₹${Number(body.amount)}`);
    if (body.net_salary !== undefined && !Number.isNaN(Number(body.net_salary))) detailParts.push(`Net ₹${Number(body.net_salary)}`);
    if (body.status && typeof body.status === 'string') detailParts.push(`Status: ${body.status.slice(0, 20)}`);
    logAuditEntry(authUser, action, mod, targetLabel || mod, detailParts.join(' · '));
  });
  next();
});

function safeStr(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function safeImageDataOrUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('data:image/png;base64,') ||
    trimmed.startsWith('data:image/jpeg;base64,') ||
    trimmed.startsWith('data:image/webp;base64,')
  ) {
    return trimmed.slice(0, 4_000_000);
  }
  if (trimmed.startsWith('/src/assets/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, 500);
  }
  return '';
}

function getEnvAdminPasscode(): string {
  return process.env.ADMIN_PASSCODE ? process.env.ADMIN_PASSCODE.trim() : '';
}

function resolvePublicSchool(rawSchoolId: unknown): SchoolRecord | undefined {
  const cleaned = normalizeSchoolId(rawSchoolId);
  if (cleaned) {
    return getSchoolById(cleaned);
  }
  return getDefaultSchool();
}

function parseSchoolDesignConfig(school: SchoolRecord | undefined) {
  if (!school?.design_config_json) {
    return normalizeDocumentDesign(null);
  }
  try {
    const parsed = JSON.parse(school.design_config_json);
    return normalizeDocumentDesign(parsed && typeof parsed === 'object' ? parsed : null);
  } catch {
    return normalizeDocumentDesign(null);
  }
}

function formatSchoolForClient(school: SchoolRecord | undefined): Record<string, unknown> {
  if (!school) return {};
  const { design_config_json: _ignored, ...rest } = school;
  return {
    ...rest,
    design_config: parseSchoolDesignConfig(school),
  };
}

function toPublicSchoolInfo(school: SchoolRecord | undefined): Record<string, unknown> {
  if (!school) return {};
  return {
    school_id: school.school_id,
    school_name: school.school_name,
    address: school.address,
    phone: school.phone,
    email: school.email,
    logo_url: school.logo_url,
    academic_session: school.academic_session,
    principal_name: school.principal_name,
    registration_no: school.registration_no,
    admission_fee_amount: school.admission_fee_amount,
    admission_fee_note: school.admission_fee_note,
    upi_id: school.upi_id,
    upi_payee_name: school.upi_payee_name,
    payment_qr_url: school.payment_qr_url,
    online_admission_enabled: school.online_admission_enabled,
    online_admission_closed_note: school.online_admission_closed_note,
    subscription_status: school.subscription_status,
    subscription_plan: school.subscription_plan === 'trial' ? 'trial' : 'paid',
    trial_started_at: school.trial_started_at || '',
    subscription_fee: Number(school.subscription_fee) || 0,
    billing_cycle: school.billing_cycle === 'monthly' || school.billing_cycle === 'half_yearly' ? school.billing_cycle : 'yearly',
    expiry_date: school.expiry_date,
    design_config: parseSchoolDesignConfig(school),
  };
}

function hasValidImageMagicBytes(buf: Buffer, ext: string): boolean {
  if (buf.length < 12) return false;
  if (ext === 'png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (ext === 'jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (ext === 'webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

function syncPwaIconsFromLogo(logoUrl: string): void {
  const m = logoUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,(.+)$/);
  if (!m) return;
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const decoded = Buffer.from(m[2], 'base64');
  if (decoded.length === 0 || decoded.length > 3 * 1024 * 1024) return;
  if (!hasValidImageMagicBytes(decoded, ext)) return;

  const tmpSrc = path.join(os.tmpdir(), `school-logo-sync-${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`);
  try {
    fs.writeFileSync(tmpSrc, decoded);
  } catch {
    return;
  }

  const publicDir = path.resolve(process.cwd(), 'public');
  const distDir = path.resolve(process.cwd(), 'dist');
  const targets = [
    { file: 'pwa-512x512.png', inner: '472x472', outer: '512x512' },
    { file: 'pwa-192x192.png', inner: '176x176', outer: '192x192' },
    { file: 'pwa-maskable-512x512.png', inner: '368x368', outer: '512x512' },
    { file: 'apple-touch-icon.png', inner: '156x156', outer: '180x180' },
    { file: 'favicon-64x64.png', inner: '58x58', outer: '64x64' },
    { file: 'school-logo.png', inner: '512x512', outer: '512x512' },
  ];

  let remaining = targets.length;
  const cleanup = () => {
    remaining -= 1;
    if (remaining <= 0) {
      fs.unlink(tmpSrc, () => {});
    }
  };

  for (const t of targets) {
    const outPublic = path.join(publicDir, t.file);
    execFile(
      'convert',
      [
        tmpSrc,
        '-background',
        'white',
        '-alpha',
        'remove',
        '-alpha',
        'off',
        '-resize',
        t.inner,
        '-gravity',
        'center',
        '-extent',
        t.outer,
        outPublic,
      ],
      (err) => {
        if (!err && fs.existsSync(distDir)) {
          try {
            fs.copyFileSync(outPublic, path.join(distDir, t.file));
          } catch {
            // ignore copy errors if dist is read-only
          }
        }
        cleanup();
      }
    );
  }
}

// Simple in-memory IP rate limit
const admissionRateMap = new Map<string, { count: number; resetAt: number }>();

function pruneRateMap(now: number): void {
  if (admissionRateMap.size < 2000) return;
  for (const [k, v] of admissionRateMap.entries()) {
    if (now > v.resetAt) admissionRateMap.delete(k);
  }
}

function checkPublicRateLimit(key: string, maxRequests = 20, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  pruneRateMap(now);
  const entry = admissionRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    admissionRateMap.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxRequests) return false;
  entry.count += 1;
  return true;
}

function clearRateLimitKey(key: string): void {
  admissionRateMap.delete(key);
}

function getClientIp(req: express.Request): string {
  return safeStr(req.headers['x-forwarded-for'], 100).split(',')[0].trim() || req.ip || 'unknown';
}

function normalizePhoneDigits(phone: string): string {
  const d = (phone || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d;
}

// Mount dedicated Super Admin routes (/api/super-admin/*)
registerSuperAdminRoutes(app, {
  checkPublicRateLimit,
  clearRateLimitKey,
  getClientIp,
});

// ============================================================
// PUBLIC & AUTH ROUTES (MULTI-TENANT SCOPED)
// ============================================================

app.get('/api/public/school-info', (req, res) => {
  const school = resolvePublicSchool(req.query.school_id || req.query.school);
  if (!school) {
    res.json({});
    return;
  }
  res.json(toPublicSchoolInfo(school));
});

function getOnlineAdmissionStatus(schoolId: string): { enabled: boolean; closedNote: string } {
  const row = db
    .prepare('SELECT online_admission_enabled, online_admission_closed_note FROM schools WHERE school_id = ?')
    .get(schoolId) as { online_admission_enabled?: number; online_admission_closed_note?: string } | undefined;
  return {
    enabled: row?.online_admission_enabled !== 0,
    closedNote: row?.online_admission_closed_note || '',
  };
}

function computeNextAdmissionSerial(schoolId: string): { serial: number; studentCode: string } {
  const year = new Date().getFullYear();
  let maxSerial = 0;

  const stuRows = db
    .prepare('SELECT id, student_code FROM students WHERE school_id = ?')
    .all(schoolId) as Array<{ id: number; student_code: string }>;
  for (const r of stuRows) {
    const m = String(r.student_code || '').match(/(\d+)\s*$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSerial) maxSerial = n;
    }
  }
  if (stuRows.length > maxSerial) maxSerial = stuRows.length;

  const appRows = db
    .prepare("SELECT admission_serial, student_code FROM online_admissions WHERE school_id = ? AND status != 'rejected'")
    .all(schoolId) as Array<{ admission_serial: number; student_code: string }>;
  for (const a of appRows) {
    if (Number.isFinite(a.admission_serial) && a.admission_serial > maxSerial) {
      maxSerial = a.admission_serial;
    }
    const m = String(a.student_code || '').match(/(\d+)\s*$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSerial) maxSerial = n;
    }
  }

  const nextSerial = maxSerial + 1;
  return {
    serial: nextSerial,
    studentCode: `VN-${year}-${String(nextSerial).padStart(3, '0')}`,
  };
}

function computeNextRollForClassIncludingPending(schoolId: string, className: string): string {
  let maxRoll = 0;
  const stuRows = db
    .prepare('SELECT roll_no FROM students WHERE school_id = ? AND class_name = ?')
    .all(schoolId, className) as Array<{ roll_no: string }>;
  for (const r of stuRows) {
    const n = Number(r.roll_no);
    if (Number.isFinite(n) && n > maxRoll) maxRoll = n;
  }

  const pendingRows = db
    .prepare("SELECT assigned_roll_no FROM online_admissions WHERE school_id = ? AND class_name = ? AND status = 'pending'")
    .all(schoolId, className) as Array<{ assigned_roll_no: string }>;
  for (const p of pendingRows) {
    const n = Number(p.assigned_roll_no);
    if (Number.isFinite(n) && n > maxRoll) maxRoll = n;
  }

  return String(maxRoll + 1).padStart(2, '0');
}

function generateApplicationNo(serial: number): string {
  const year = new Date().getFullYear();
  return `APP-${year}-${String(serial).padStart(4, '0')}`;
}

app.post('/api/public/schools/register', (req, res) => {
  const ip = getClientIp(req);
  if (!checkPublicRateLimit(`school_trial_reg:${ip}`, 10, 15 * 60 * 1000)) {
    res.status(429).json({
      error: 'Too many school registration attempts. Please wait a few minutes and try again.',
    });
    return;
  }

  const schoolName = safeStr(req.body?.school_name, 160);
  const address = safeStr(req.body?.address, 250);
  const phone = safeStr(req.body?.phone, 40);
  const academicSession =
    safeStr(req.body?.academic_session, 40) ||
    `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`;
  const adminName = safeStr(req.body?.admin_name, 120) || 'School Admin';
  const adminEmail = safeStr(req.body?.admin_email, 120).toLowerCase();
  const rawUsername = safeStr(req.body?.admin_username, 60);
  const adminUsername = rawUsername ? rawUsername.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) : 'admin';
  const password = typeof req.body?.admin_password === 'string' ? req.body.admin_password.trim() : '';

  if (!schoolName) {
    res.status(400).json({ error: 'School name is required.' });
    return;
  }
  if (phone.replace(/\D/g, '').length < 8) {
    res.status(400).json({ error: 'Please enter a valid school mobile number.' });
    return;
  }
  if (!adminEmail || !isValidEmail(adminEmail)) {
    res.status(400).json({ error: 'Please enter a valid admin email address.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const duplicateAdmin = db
    .prepare('SELECT id FROM admin_credentials WHERE LOWER(email) = ? LIMIT 1')
    .get(adminEmail);
  if (duplicateAdmin) {
    res.status(409).json({
      error: 'A school account with this email already exists. Please Sign In instead.',
    });
    return;
  }

  const normalizedPhone = normalizePhoneDigits(phone);
  const existingSchools = db
    .prepare('SELECT school_id, school_name, phone FROM schools')
    .all() as Array<{ school_id: string; school_name: string; phone: string }>;
  const duplicatePhone = existingSchools.find(
    (s) =>
      normalizedPhone.length >= 10 &&
      normalizePhoneDigits(s.phone) === normalizedPhone &&
      s.school_name.trim().toLowerCase() === schoolName.toLowerCase()
  );
  if (duplicatePhone) {
    res.status(409).json({
      error: 'This school appears to already be registered. Please Sign In with your existing account.',
    });
    return;
  }

  const TRIAL_DAYS = 15;
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const trialExpiry = new Date(Date.now() + TRIAL_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const passwordHash = hashPassword(password);

  let createdSchoolId = '';
  let createdAdminId = 0;

  try {
    const tx = db.transaction(() => {
      createdSchoolId = generateNextSchoolId();
      db.prepare(`
        INSERT INTO schools (
          school_id, school_name, address, phone, email, logo_url, academic_session,
          principal_name, registration_no, headmaster_signature_url, upi_id, upi_payee_name,
          payment_qr_url, admission_fee_amount, admission_fee_note, online_admission_enabled,
          online_admission_closed_note, subscription_status, subscription_plan, trial_started_at,
          expiry_date, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '', ?, ?, '', '', '', '', '', 0, '', 1, '', 'Active', 'trial', ?, ?, ?, ?)
      `).run(
        createdSchoolId,
        schoolName,
        address,
        phone,
        adminEmail,
        academicSession,
        adminName,
        today,
        trialExpiry,
        now,
        now
      );

      const adminInsert = db
        .prepare(`
          INSERT INTO admin_credentials (school_id, username, email, display_name, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `)
        .run(createdSchoolId, adminUsername || 'admin', adminEmail, adminName, passwordHash, now);
      createdAdminId = Number(adminInsert.lastInsertRowid);

      db.prepare(`
        INSERT OR IGNORE INTO admin_emails (school_id, email, label, created_at)
        VALUES (?, ?, 'Primary Admin', ?)
      `).run(createdSchoolId, adminEmail, now);
    });
    tx.immediate();
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to register school trial account.',
    });
    return;
  }

  const createdSchool = getSchoolById(createdSchoolId);
  const user = {
    role: 'admin' as const,
    id: createdAdminId || 1,
    school_id: createdSchoolId,
    code: adminEmail,
    name: adminName,
  };
  const token = signToken(user);
  setSessionCookie(req, res, token);

  res.status(201).json({
    token,
    user,
    school: toPublicSchoolInfo(createdSchool),
    trial_days: TRIAL_DAYS,
    expiry_date: trialExpiry,
  });
});

app.post('/api/public/auth/register', (req, res) => {
  if (!checkPublicRateLimit(`reg:${getClientIp(req)}`, 20)) {
    res.status(429).json({ error: 'Too many signup attempts. Please wait a few minutes.' });
    return;
  }

  const school = resolvePublicSchool(req.body?.school_id || req.query.school_id || req.query.school);
  if (!school) {
    res.status(404).json({ error: 'Selected school was not found.' });
    return;
  }
  const sub = isSchoolSubscriptionActive(school);
  if (!sub.active) {
    res.status(403).json({ error: sub.reason, subscriptionInactive: true });
    return;
  }

  const admStatus = getOnlineAdmissionStatus(school.school_id);
  if (!admStatus.enabled) {
    res.status(403).json({
      error:
        admStatus.closedNote ||
        'Online admission is currently closed. Please contact the school office.',
    });
    return;
  }

  const name = safeStr(req.body?.name, 140);
  const phone = safeStr(req.body?.phone, 40);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (!name || phone.replace(/\D/g, '').length < 8) {
    res.status(400).json({ error: 'Full name and a valid mobile number are required.' });
    return;
  }
  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const normalizedPhone = normalizePhoneDigits(phone);
  const existingRows = db
    .prepare('SELECT id, phone, email FROM public_applicants WHERE school_id = ?')
    .all(school.school_id) as Array<{ id: number; phone: string; email: string }>;
  const duplicate = existingRows.find(
    (row) =>
      normalizePhoneDigits(row.phone) === normalizedPhone ||
      (email && row.email && row.email.toLowerCase() === email)
  );
  if (duplicate) {
    res.status(409).json({
      error: 'An account with this mobile number or email already exists. Please Sign In instead.',
    });
    return;
  }

  const now = new Date().toISOString();
  const passwordHash = hashPassword(password);
  const result = db
    .prepare(
      'INSERT INTO public_applicants (school_id, name, phone, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(school.school_id, name, phone, email, passwordHash, now);

  const applicant = {
    id: Number(result.lastInsertRowid),
    school_id: school.school_id,
    name,
    phone,
    email,
  };
  const token = signApplicantToken(applicant);
  res.status(201).json({ token, applicant });
});

app.post('/api/public/auth/login', (req, res) => {
  if (!checkPublicRateLimit(`login:${getClientIp(req)}`, 30)) {
    res.status(429).json({ error: 'Too many login attempts. Please wait a few minutes.' });
    return;
  }

  const school = resolvePublicSchool(req.body?.school_id || req.query.school_id || req.query.school);
  if (!school) {
    res.status(404).json({ error: 'Selected school was not found.' });
    return;
  }
  const sub = isSchoolSubscriptionActive(school);
  if (!sub.active) {
    res.status(403).json({ error: sub.reason, subscriptionInactive: true });
    return;
  }

  const identifier = safeStr(req.body?.identifier, 120);
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  if (!identifier || !password) {
    res.status(400).json({ error: 'Mobile number / email and password are required.' });
    return;
  }

  const lowerId = identifier.toLowerCase();
  const normPhone = normalizePhoneDigits(identifier);
  const allApplicants = db
    .prepare('SELECT id, school_id, name, phone, email, password_hash FROM public_applicants WHERE school_id = ?')
    .all(school.school_id) as Array<{
    id: number;
    school_id: string;
    name: string;
    phone: string;
    email: string;
    password_hash: string;
  }>;

  const matched = allApplicants.find(
    (a) =>
      (a.email && a.email.toLowerCase() === lowerId) ||
      (normPhone.length >= 8 && normalizePhoneDigits(a.phone) === normPhone)
  );

  if (!matched || !verifyPassword(password, matched.password_hash)) {
    res.status(401).json({ error: 'Invalid mobile/email or password.' });
    return;
  }

  const applicant = {
    id: matched.id,
    school_id: matched.school_id,
    name: matched.name,
    phone: matched.phone,
    email: matched.email || '',
  };
  const token = signApplicantToken(applicant);
  res.json({ token, applicant });
});

app.get('/api/public/auth/me', requireApplicantAuth, (req: ApplicantAuthenticatedRequest, res) => {
  res.json({ applicant: req.applicantUser });
});

app.get('/api/public/admission-config', requireApplicantAuth, (req: ApplicantAuthenticatedRequest, res) => {
  const schoolId = req.applicantUser!.school_id;
  const school = getSchoolById(schoolId);
  const nextSeq = computeNextAdmissionSerial(schoolId);
  const nextRollByClass: Record<string, string> = {};
  for (const cls of CLASS_LIST) {
    nextRollByClass[cls] = computeNextRollForClassIncludingPending(schoolId, cls);
  }
  res.json({
    school: toPublicSchoolInfo(school),
    nextAdmissionSerial: nextSeq.serial,
    nextStudentCode: nextSeq.studentCode,
    nextRollByClass,
  });
});

app.get('/api/public/my-admissions', requireApplicantAuth, (req: ApplicantAuthenticatedRequest, res) => {
  const schoolId = req.applicantUser!.school_id;
  const rows = db
    .prepare(
      `SELECT id, application_no, admission_serial, assigned_roll_no, name, dob, class_name,
              father_name, mother_name, father_occupation, phone, email, aadhaar_no, blood_group,
              address, previous_school, photo_url, status, student_code,
              payment_amount, payment_mode, payment_month, transaction_ref, payment_status, payer_note,
              payment_proof_url, admin_note, created_at, reviewed_at
       FROM online_admissions
       WHERE school_id = ? AND applicant_id = ?
       ORDER BY id DESC`
    )
    .all(schoolId, req.applicantUser!.id);
  res.json(rows);
});

app.post('/api/public/admissions', requireApplicantAuth, (req: ApplicantAuthenticatedRequest, res) => {
  const schoolId = req.applicantUser!.school_id;
  if (!checkPublicRateLimit(`adm:${schoolId}:${req.applicantUser!.id}:${getClientIp(req)}`, 15)) {
    res.status(429).json({
      error: 'Too many applications submitted. Please wait a few minutes and try again.',
    });
    return;
  }

  const admStatus = getOnlineAdmissionStatus(schoolId);
  if (!admStatus.enabled) {
    res.status(403).json({
      error:
        admStatus.closedNote ||
        'Online admission is currently closed. New applications cannot be submitted right now.',
    });
    return;
  }

  const name = safeStr(req.body?.name, 140);
  const dob = safeStr(req.body?.dob, 30);
  const className = safeStr(req.body?.class_name, 40);
  const fatherName = safeStr(req.body?.father_name, 140);
  const motherName = safeStr(req.body?.mother_name, 140);
  const fatherOccupation = safeStr(req.body?.father_occupation, 120);
  const phone = safeStr(req.body?.phone, 40) || req.applicantUser!.phone;
  const email = safeStr(req.body?.email, 120).toLowerCase() || req.applicantUser!.email;
  const aadhaarNo = safeStr(req.body?.aadhaar_no, 30);
  const bloodGroup = safeStr(req.body?.blood_group, 15);
  const address = safeStr(req.body?.address, 300);
  const previousSchool = safeStr(req.body?.previous_school, 160);
  const rawPhoto = req.body?.photo_url;
  const photoUrl =
    typeof rawPhoto === 'string' && rawPhoto.length <= 450_000 ? safeImageDataOrUrl(rawPhoto) : '';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  const rawPaymentMode = safeStr(req.body?.payment_mode, 40);
  const rawPaymentMonth = safeStr(req.body?.payment_month, 40);
  const transactionRef = safeStr(req.body?.transaction_ref, 100);
  const payerNote = safeStr(req.body?.payer_note, 200);
  const paymentConfirmed = req.body?.payment_confirmed === true;

  if (!name || !dob || !className || !fatherName || !phone || !address) {
    res.status(400).json({
      error: 'Student Name, Date of Birth, Class, Father Name, Phone, and Address are required.',
    });
    return;
  }

  if (!(CLASS_LIST as readonly string[]).includes(className)) {
    res.status(400).json({ error: 'Please select a valid class.' });
    return;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) {
    res.status(400).json({ error: 'Please enter a valid Date of Birth.' });
    return;
  }

  if (phone.replace(/\D/g, '').length < 8) {
    res.status(400).json({ error: 'Please enter a valid mobile / WhatsApp number.' });
    return;
  }

  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (password && password.length < 6) {
    res.status(400).json({ error: 'Portal password must be at least 6 characters (or leave blank).' });
    return;
  }

  const feeCfg = db
    .prepare('SELECT admission_fee_amount FROM schools WHERE school_id = ?')
    .get(schoolId) as { admission_fee_amount?: number } | undefined;
  const requiredFee = Math.max(0, Number(feeCfg?.admission_fee_amount) || 0);

  let paymentMode = 'Free';
  let paymentMonth = '';
  let paymentStatus = 'free';
  let finalTxnRef = '';

  if (requiredFee > 0) {
    const allowedModes = ['QR Code Scan', 'PhonePe'];
    if (!allowedModes.includes(rawPaymentMode)) {
      res.status(400).json({
        error: `Admission fee payment of ₹${requiredFee} via QR Code Scan or PhonePe is mandatory before submitting this form.`,
      });
      return;
    }
    if (!paymentConfirmed) {
      res.status(400).json({
        error: `Please complete the ₹${requiredFee} admission fee payment and confirm payment before submitting.`,
      });
      return;
    }
    const ymCompact = new Date().toISOString().slice(0, 7).replace('-', '');
    if (/^\d{4}-\d{2}$/.test(rawPaymentMonth)) {
      const [y, m] = rawPaymentMonth.split('-').map(Number);
      paymentMonth = new Date(Date.UTC(y, Math.max(0, m - 1), 1)).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
    } else if (rawPaymentMonth) {
      paymentMonth = rawPaymentMonth;
    } else {
      paymentMonth = new Date().toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }

    const cleanedRef = transactionRef.replace(/\s+/g, '');
    if (cleanedRef) {
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(cleanedRef)) {
        res.status(400).json({
          error: 'Please enter a valid payment reference number or leave it blank for an auto-generated receipt ID.',
        });
        return;
      }
      const dupOnline = db
        .prepare(
          "SELECT id FROM online_admissions WHERE school_id = ? AND LOWER(transaction_ref) = LOWER(?) AND status != 'rejected'"
        )
        .get(schoolId, cleanedRef);
      const dupFee = db
        .prepare("SELECT id FROM fees WHERE school_id = ? AND transaction_ref != '' AND LOWER(transaction_ref) = LOWER(?)")
        .get(schoolId, cleanedRef);
      if (dupOnline || dupFee) {
        res.status(409).json({
          error: 'This payment reference number has already been used.',
        });
        return;
      }
      finalTxnRef = cleanedRef.toUpperCase();
    } else {
      finalTxnRef = `ADM-${ymCompact}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    }
    paymentMode = rawPaymentMode;
    paymentStatus = 'submitted';
  }

  const passwordHash = password ? hashPassword(password) : '';
  const now = new Date().toISOString();

  try {
    let createdRecord: Record<string, unknown> | undefined;

    const tx = db.transaction(() => {
      const nextSeq = computeNextAdmissionSerial(schoolId);
      const assignedRollNo = computeNextRollForClassIncludingPending(schoolId, className);
      const applicationNo = generateApplicationNo(nextSeq.serial);

      const result = db
        .prepare(`
          INSERT INTO online_admissions (
            school_id, application_no, applicant_id, admission_serial, assigned_roll_no,
            name, dob, class_name, father_name, mother_name,
            father_occupation, phone, email, aadhaar_no, blood_group, address,
            previous_school, photo_url, password_hash, status, student_code,
            payment_amount, payment_mode, payment_month, transaction_ref, payment_status, payer_note,
            payment_proof_url, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          schoolId,
          applicationNo,
          req.applicantUser!.id,
          nextSeq.serial,
          assignedRollNo,
          name,
          dob,
          className,
          fatherName,
          motherName,
          fatherOccupation,
          phone,
          email,
          aadhaarNo,
          bloodGroup,
          address,
          previousSchool,
          photoUrl,
          passwordHash,
          nextSeq.studentCode,
          requiredFee,
          paymentMode,
          paymentMonth,
          finalTxnRef,
          paymentStatus,
          payerNote,
          '',
          now
        );

      createdRecord = db
        .prepare(
          `SELECT id, application_no, admission_serial, assigned_roll_no, name, dob, class_name,
                  father_name, mother_name, father_occupation, phone, email, aadhaar_no, blood_group,
                  address, previous_school, photo_url, status, student_code,
                  payment_amount, payment_mode, payment_month, transaction_ref, payment_status, payer_note,
                  payment_proof_url, admin_note, created_at, reviewed_at
           FROM online_admissions WHERE id = ? AND school_id = ?`
        )
        .get(result.lastInsertRowid, schoolId) as Record<string, unknown>;
    });
    tx.immediate();

    safeSyncMasterExcel(schoolId);
    res.status(201).json(createdRecord);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to submit online admission application.',
    });
  }
});

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeBatText(str: string): string {
  return str.replace(/["\r\n&|%<>^!]/g, '').trim();
}

function resolveSafeAppOrigin(req: express.Request): string {
  const rawOrigin = safeStr(req.query.origin, 300);
  if (rawOrigin) {
    try {
      const parsed = new URL(rawOrigin);
      if (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        if (/^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(parsed.host)) {
          return parsed.origin;
        }
      }
    } catch {
      // fall through
    }
  }
  const protoHeader = safeStr(req.headers['x-forwarded-proto'], 20).split(',')[0].trim().toLowerCase();
  const proto = protoHeader === 'https' ? 'https' : req.protocol === 'http' ? 'http' : 'https';
  const rawHost = safeStr(req.headers['x-forwarded-host'] || req.headers.host, 200).split(',')[0].trim();
  const host = /^[a-zA-Z0-9.-]+(:\d{1,5})?$/.test(rawHost) ? rawHost : `localhost:${PORT}`;
  return `${proto}://${host}`;
}

app.get('/api/download/desktop-launcher', (req, res) => {
  const appUrl = sanitizeBatText(resolveSafeAppOrigin(req));
  const school = resolvePublicSchool(req.query.school_id || req.query.school);
  const schoolName = sanitizeBatText(school?.school_name || 'School Management Software') || 'School Management Software';

  const batContent = [
    '@echo off',
    `title ${schoolName}`,
    `set "APP_URL=${appUrl}"`,
    'where msedge >nul 2>nul && (start "" msedge --app="%APP_URL%" & exit /b)',
    'if exist "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" (start "" "%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%" & exit /b)',
    'if exist "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" (start "" "%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe" --app="%APP_URL%" & exit /b)',
    'if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" (start "" "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%" & exit /b)',
    'if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" (start "" "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" --app="%APP_URL%" & exit /b)',
    'start "" "%APP_URL%"',
    '',
  ].join('\r\n');

  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Content-Disposition', 'attachment; filename="School_Portal_App.bat"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(batContent);
});

app.get('/api/download/html-launcher', (req, res) => {
  const appUrl = resolveSafeAppOrigin(req);
  const school = resolvePublicSchool(req.query.school_id || req.query.school);
  const schoolName = escapeHtmlText(school?.school_name || 'School Management Portal');
  const escapedUrl = escapeHtmlText(appUrl);
  const safeJsonUrl = JSON.stringify(appUrl).replace(/</g, '\\u003c');

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="refresh" content="0;url=${escapedUrl}" />
  <title>${schoolName}</title>
  <style>
    body{font-family:system-ui,sans-serif;background:#F8FAFC;color:#0F172A;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0}
    .card{background:#fff;padding:28px;border:1px solid #d4d4d8;border-radius:14px;text-align:center;max-width:380px}
    a{display:inline-block;margin-top:14px;padding:10px 18px;background:#0D3440;color:#fff;text-decoration:none;border-radius:8px;font-weight:600}
  </style>
</head>
<body>
  <div class="card">
    <h2>${schoolName}</h2>
    <p>Opening School Management App...</p>
    <a href="${escapedUrl}">Open App Now</a>
  </div>
  <script>window.location.replace(${safeJsonUrl});</script>
</body>
</html>`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="School_Portal.html"');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(html);
});

app.get('/api/auth/status', (req, res) => {
  const school = resolvePublicSchool(req.query.school_id || req.query.school);
  const schoolId = school?.school_id || DEFAULT_SCHOOL_ID;
  const envPass = schoolId === DEFAULT_SCHOOL_ID ? getEnvAdminPasscode() : '';
  const adminRow = db
    .prepare('SELECT id, username, display_name FROM admin_credentials WHERE school_id = ? ORDER BY id ASC LIMIT 1')
    .get(schoolId) as { id: number; username: string; display_name: string } | undefined;
  const anyAdminCount = (db.prepare('SELECT COUNT(*) as c FROM admin_credentials').get() as { c: number }).c;

  res.json({
    adminConfigured: Boolean(envPass || adminRow || anyAdminCount > 0),
    usesEnvPasscode: Boolean(envPass),
    adminUsername: adminRow?.username || 'admin',
    schoolId,
  });
});

app.post('/api/auth/bootstrap-admin', (req, res) => {
  const clientIp = getClientIp(req);
  if (!checkPublicRateLimit(`bootstrap:${clientIp}`, 10, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes and try again.' });
    return;
  }

  const envPass = getEnvAdminPasscode();
  if (envPass) {
    res.status(409).json({ error: 'Admin passcode is managed via server environment configuration.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM admin_credentials LIMIT 1').get();
  if (existing) {
    res.status(409).json({ error: 'Admin account is already configured.' });
    return;
  }

  const school = getDefaultSchool();
  const schoolId = school?.school_id || DEFAULT_SCHOOL_ID;
  const username = safeStr(req.body?.username, 60) || 'admin';
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const displayName = safeStr(req.body?.displayName, 100) || 'School Administrator';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const now = new Date().toISOString();
  const hash = hashPassword(password);

  const info = db
    .prepare(`
      INSERT INTO admin_credentials (school_id, username, email, display_name, password_hash, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(schoolId, username, email, displayName, hash, now);

  if (email) {
    db.prepare(`
      INSERT OR IGNORE INTO admin_emails (school_id, email, label, created_at)
      VALUES (?, ?, ?, ?)
    `).run(schoolId, email, 'Primary Admin', now);
  }

  const user = {
    role: 'admin' as const,
    id: Number(info.lastInsertRowid),
    school_id: schoolId,
    code: email || username,
    name: displayName,
  };
  const token = signToken(user);
  setSessionCookie(req, res, token);
  res.json({ token, user, school: toPublicSchoolInfo(getSchoolById(schoolId)) });
});

app.post('/api/auth/login', (req, res) => {
  const clientIp = getClientIp(req);
  const role = safeStr(req.body?.role, 20) as UserRole;
  const identifier = safeStr(req.body?.identifier, 120);
  const requestedSchoolId = normalizeSchoolId(req.body?.school_id);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  const rateKeyIp = `login_ip:${clientIp}`;
  const rateKeyUser = `login_user:${clientIp}:${role}:${requestedSchoolId}:${identifier.toLowerCase()}`;
  if (!checkPublicRateLimit(rateKeyIp, 40, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes and try again.' });
    return;
  }

  if (!['admin', 'teacher', 'student'].includes(role) || !identifier || !password) {
    res.status(400).json({ error: 'Role, ID/Username, and Password are required.' });
    return;
  }

  if (!checkPublicRateLimit(rateKeyUser, 12, 15 * 60 * 1000)) {
    res.status(429).json({ error: 'Too many attempts for this account. Please wait 15 minutes and try again.' });
    return;
  }

  const normalizedId = identifier.toLowerCase();

  if (requestedSchoolId) {
    const targetSchool = getSchoolById(requestedSchoolId);
    if (!targetSchool) {
      res.status(404).json({ error: `School ID "${requestedSchoolId}" was not found.` });
      return;
    }
    const sub = isSchoolSubscriptionActive(targetSchool);
    if (!sub.active) {
      res.status(403).json({ error: sub.reason, subscriptionInactive: true });
      return;
    }
  }

  if (role === 'admin') {
    const envPass = getEnvAdminPasscode();
    const candidates = requestedSchoolId
      ? (db
          .prepare('SELECT id, school_id, username, email, display_name, password_hash FROM admin_credentials WHERE school_id = ?')
          .all(requestedSchoolId) as Array<{
          id: number;
          school_id: string;
          username: string;
          email: string;
          display_name: string;
          password_hash: string;
        }>)
      : (db
          .prepare('SELECT id, school_id, username, email, display_name, password_hash FROM admin_credentials')
          .all() as Array<{
          id: number;
          school_id: string;
          username: string;
          email: string;
          display_name: string;
          password_hash: string;
        }>);

    const extraEmailMatches = requestedSchoolId
      ? (db
          .prepare('SELECT school_id, email FROM admin_emails WHERE school_id = ? AND LOWER(email) = ?')
          .all(requestedSchoolId, normalizedId) as Array<{ school_id: string; email: string }>)
      : (db
          .prepare('SELECT school_id, email FROM admin_emails WHERE LOWER(email) = ?')
          .all(normalizedId) as Array<{ school_id: string; email: string }>);
    const extraEmailSchoolIds = new Set(extraEmailMatches.map((m) => m.school_id));

    const matchedAdmins = candidates.filter((adminRow) => {
      const usernameMatch = adminRow.username.toLowerCase() === normalizedId;
      const primaryEmailMatch = Boolean(adminRow.email) && adminRow.email.toLowerCase() === normalizedId;
      const extraMatch = extraEmailSchoolIds.has(adminRow.school_id);
      return usernameMatch || primaryEmailMatch || extraMatch;
    });

    // Also allow default school env passcode login even if admin_credentials row is absent
    const envDefaultMatch =
      Boolean(envPass) &&
      (!requestedSchoolId || requestedSchoolId === DEFAULT_SCHOOL_ID) &&
      (normalizedId === 'admin' || extraEmailSchoolIds.has(DEFAULT_SCHOOL_ID)) &&
      matchedAdmins.every((m) => m.school_id !== DEFAULT_SCHOOL_ID);

    if (matchedAdmins.length === 0 && !envDefaultMatch) {
      res.status(401).json({ error: 'Invalid admin email/username, School ID, or password.' });
      return;
    }

    // Verify password against matching admin records
    const authenticatedMatches = matchedAdmins.filter((adminRow) => {
      const envOk =
        adminRow.school_id === DEFAULT_SCHOOL_ID &&
        Boolean(envPass) &&
        timingSafeEqualStr(password, envPass);
      const dbOk = Boolean(adminRow.password_hash) && verifyPassword(password, adminRow.password_hash);
      return envOk || dbOk;
    });

    if (authenticatedMatches.length === 0 && envDefaultMatch && timingSafeEqualStr(password, envPass)) {
      const school = getSchoolById(DEFAULT_SCHOOL_ID);
      const sub = isSchoolSubscriptionActive(school);
      if (!sub.active) {
        res.status(403).json({ error: sub.reason, subscriptionInactive: true });
        return;
      }
      clearRateLimitKey(rateKeyUser);
      const user = {
        role: 'admin' as const,
        id: 1,
        school_id: DEFAULT_SCHOOL_ID,
        code: normalizedId,
        name: 'School Administrator',
      };
      const token = signToken(user);
      setSessionCookie(req, res, token);
      res.json({ token, user, school: toPublicSchoolInfo(school) });
      return;
    }

    if (authenticatedMatches.length === 0) {
      res.status(401).json({ error: 'Invalid admin email/username or password.' });
      return;
    }

    if (authenticatedMatches.length > 1 && !requestedSchoolId) {
      res.status(400).json({
        error: 'Multiple schools match this username. Please enter your School ID (e.g. SCH-001).',
        requiresSchoolId: true,
      });
      return;
    }

    const adminRow = authenticatedMatches[0];
    const school = getSchoolById(adminRow.school_id);
    const sub = isSchoolSubscriptionActive(school);
    if (!sub.active) {
      res.status(403).json({ error: sub.reason, subscriptionInactive: true });
      return;
    }

    clearRateLimitKey(rateKeyUser);
    const user = {
      role: 'admin' as const,
      id: adminRow.id,
      school_id: adminRow.school_id,
      code:
        adminRow.email.toLowerCase() === normalizedId || extraEmailSchoolIds.has(adminRow.school_id)
          ? normalizedId
          : adminRow.username,
      name: adminRow.display_name || 'School Administrator',
    };
    const token = signToken(user);
    setSessionCookie(req, res, token);
    res.json({ token, user, school: toPublicSchoolInfo(school) });
    return;
  }

  if (role === 'teacher') {
    const rows = requestedSchoolId
      ? (db
          .prepare(
            "SELECT id, school_id, teacher_code, name, email, password_hash FROM teachers WHERE school_id = ? AND (LOWER(teacher_code) = LOWER(?) OR (email != '' AND LOWER(email) = LOWER(?)))"
          )
          .all(requestedSchoolId, identifier, identifier) as Array<{
          id: number;
          school_id: string;
          teacher_code: string;
          name: string;
          email: string;
          password_hash: string;
        }>)
      : (db
          .prepare(
            "SELECT id, school_id, teacher_code, name, email, password_hash FROM teachers WHERE LOWER(teacher_code) = LOWER(?) OR (email != '' AND LOWER(email) = LOWER(?))"
          )
          .all(identifier, identifier) as Array<{
          id: number;
          school_id: string;
          teacher_code: string;
          name: string;
          email: string;
          password_hash: string;
        }>);

    const valid = rows.filter((t) => t.password_hash && verifyPassword(password, t.password_hash));
    if (valid.length === 0) {
      res.status(401).json({
        error: 'Invalid Teacher Email/ID or password. Ask Admin to set your valid email and password.',
      });
      return;
    }
    if (valid.length > 1 && !requestedSchoolId) {
      res.status(400).json({
        error: 'Multiple schools match this Teacher ID. Please enter your School ID (e.g. SCH-001).',
        requiresSchoolId: true,
      });
      return;
    }

    const teacher = valid[0];
    const school = getSchoolById(teacher.school_id);
    const sub = isSchoolSubscriptionActive(school);
    if (!sub.active) {
      res.status(403).json({ error: sub.reason, subscriptionInactive: true });
      return;
    }

    clearRateLimitKey(rateKeyUser);
    const user = {
      role: 'teacher' as const,
      id: teacher.id,
      school_id: teacher.school_id,
      code: teacher.email || teacher.teacher_code,
      name: teacher.name,
    };
    const token = signToken(user);
    setSessionCookie(req, res, token);
    res.json({ token, user, school: toPublicSchoolInfo(school) });
    return;
  }

  if (role === 'student') {
    const rows = requestedSchoolId
      ? (db
          .prepare(
            "SELECT id, school_id, student_code, name, email, class_name, password_hash FROM students WHERE school_id = ? AND (LOWER(student_code) = LOWER(?) OR (email != '' AND LOWER(email) = LOWER(?)))"
          )
          .all(requestedSchoolId, identifier, identifier) as Array<{
          id: number;
          school_id: string;
          student_code: string;
          name: string;
          email: string;
          class_name: string;
          password_hash: string;
        }>)
      : (db
          .prepare(
            "SELECT id, school_id, student_code, name, email, class_name, password_hash FROM students WHERE LOWER(student_code) = LOWER(?) OR (email != '' AND LOWER(email) = LOWER(?))"
          )
          .all(identifier, identifier) as Array<{
          id: number;
          school_id: string;
          student_code: string;
          name: string;
          email: string;
          class_name: string;
          password_hash: string;
        }>);

    const valid = rows.filter((s) => s.password_hash && verifyPassword(password, s.password_hash));
    if (valid.length === 0) {
      res.status(401).json({
        error: 'Invalid Student Email/ID or password. Ask Admin to set your valid email and password.',
      });
      return;
    }
    if (valid.length > 1 && !requestedSchoolId) {
      res.status(400).json({
        error: 'Multiple schools match this Student ID. Please enter your School ID (e.g. SCH-001).',
        requiresSchoolId: true,
      });
      return;
    }

    const student = valid[0];
    const school = getSchoolById(student.school_id);
    const sub = isSchoolSubscriptionActive(school);
    if (!sub.active) {
      res.status(403).json({ error: sub.reason, subscriptionInactive: true });
      return;
    }

    clearRateLimitKey(rateKeyUser);
    const user = {
      role: 'student' as const,
      id: student.id,
      school_id: student.school_id,
      code: student.email || student.student_code,
      name: student.name,
      class_name: student.class_name,
    };
    const token = signToken(user);
    setSessionCookie(req, res, token);
    res.json({ token, user, school: toPublicSchoolInfo(school) });
    return;
  }
});

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const school = user.role === 'super_admin' ? undefined : getSchoolById(user.school_id);
  res.json({ user, school: school ? toPublicSchoolInfo(school) : null });
});

app.post('/api/auth/refresh', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const token = signToken(user);
  setSessionCookie(req, res, token);
  const school = user.role === 'super_admin' ? undefined : getSchoolById(user.school_id);
  res.json({ token, user, school: school ? toPublicSchoolInfo(school) : null });
});

// ============================================================
// ADMIN ACCOUNT & MULTI-EMAIL ACCESS (SCHOOL SCOPED)
// ============================================================

app.get('/api/admin/account', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const adminRow = db
    .prepare('SELECT id, username, email, display_name, created_at FROM admin_credentials WHERE id = ? AND school_id = ?')
    .get(req.authUser!.id, schoolId) as
    | { id: number; username: string; email: string; display_name: string; created_at: string }
    | undefined;
  const schoolRow = getSchoolById(schoolId);
  const extraEmails = db
    .prepare('SELECT id, email, label, created_at FROM admin_emails WHERE school_id = ? ORDER BY id ASC')
    .all(schoolId);

  res.json({
    username: adminRow?.username || 'admin',
    email: adminRow?.email || '',
    display_name: adminRow?.display_name || 'School Administrator',
    school_email: schoolRow?.email || '',
    school_id: schoolId,
    usesEnvPasscode: schoolId === DEFAULT_SCHOOL_ID && Boolean(getEnvAdminPasscode()),
    extraEmails,
  });
});

app.put('/api/admin/account', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const username = safeStr(req.body?.username, 60) || 'admin';
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const displayName = safeStr(req.body?.display_name, 100) || 'School Administrator';
  const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password : '';

  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  if (newPassword && newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, password_hash FROM admin_credentials WHERE id = ? AND school_id = ?')
    .get(req.authUser!.id, schoolId) as { id: number; password_hash: string } | undefined;
  const now = new Date().toISOString();

  let targetAdminId = req.authUser!.id;
  if (!existing) {
    const initialPass = newPassword || (schoolId === DEFAULT_SCHOOL_ID ? getEnvAdminPasscode() : '');
    if (!initialPass || initialPass.length < 6) {
      res.status(400).json({ error: 'A password of at least 6 characters is required to initialize the admin account.' });
      return;
    }
    const hash = hashPassword(initialPass);
    const info = db
      .prepare(`
        INSERT INTO admin_credentials (school_id, username, email, display_name, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(schoolId, username, email, displayName, hash, now);
    targetAdminId = Number(info.lastInsertRowid);
  } else {
    const passwordHash = newPassword ? hashPassword(newPassword) : existing.password_hash;
    db.prepare(`
      UPDATE admin_credentials
      SET username = ?, email = ?, display_name = ?, password_hash = ?
      WHERE id = ? AND school_id = ?
    `).run(username, email, displayName, passwordHash, existing.id, schoolId);
  }

  let rotatedToken: string | undefined;
  if (newPassword) {
    rotatedToken = signToken({
      role: 'admin',
      id: targetAdminId,
      school_id: schoolId,
      code: email || username,
      name: displayName,
    });
    setSessionCookie(req, res, rotatedToken);
  }

  const extraEmails = db
    .prepare('SELECT id, email, label, created_at FROM admin_emails WHERE school_id = ? ORDER BY id ASC')
    .all(schoolId);

  res.json({
    username,
    email,
    display_name: displayName,
    extraEmails,
    ...(rotatedToken ? { token: rotatedToken } : {}),
  });
});

app.post('/api/admin/emails', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const label = safeStr(req.body?.label, 60) || 'Admin Access';

  if (!email || !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }

  const dup = db
    .prepare('SELECT id FROM admin_emails WHERE school_id = ? AND LOWER(email) = ?')
    .get(schoolId, email);
  if (dup) {
    res.status(409).json({ error: 'This email is already registered for admin access in this school.' });
    return;
  }

  const now = new Date().toISOString();
  const info = db
    .prepare('INSERT INTO admin_emails (school_id, email, label, created_at) VALUES (?, ?, ?, ?)')
    .run(schoolId, email, label, now);

  const created = db
    .prepare('SELECT id, email, label, created_at FROM admin_emails WHERE id = ? AND school_id = ?')
    .get(info.lastInsertRowid, schoolId);
  res.json(created);
});

app.delete('/api/admin/emails/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    res.status(400).json({ error: 'Invalid email id' });
    return;
  }
  db.prepare('DELETE FROM admin_emails WHERE id = ? AND school_id = ?').run(id, schoolId);
  res.json({ success: true });
});

// ============================================================
// SCHOOL SETTINGS (SCHOOL SCOPED)
// ============================================================

app.get('/api/settings', requireAuth, (req: AuthenticatedRequest, res) => {
  const school = getSchoolById(req.authUser!.school_id);
  res.json(formatSchoolForClient(school));
});

app.put('/api/settings', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const schoolName = safeStr(req.body?.school_name, 160);
  const address = safeStr(req.body?.address, 250);
  const phone = safeStr(req.body?.phone, 60);
  const email = safeStr(req.body?.email, 120);
  const rawLogo = req.body?.logo_url;
  const logoUrl = rawLogo === '' ? '' : safeImageDataOrUrl(rawLogo);
  const academicSession = safeStr(req.body?.academic_session, 40);
  const principalName = safeStr(req.body?.principal_name, 120);
  const registrationNo = safeStr(req.body?.registration_no, 80);
  const rawSignature = req.body?.headmaster_signature_url;
  const parsedSignature = rawSignature === '' ? '' : safeImageDataOrUrl(rawSignature);
  const upiId = safeStr(req.body?.upi_id, 120);
  const upiPayeeName = safeStr(req.body?.upi_payee_name, 120);
  const admissionFeeAmount = Math.max(0, Number(req.body?.admission_fee_amount) || 0);
  const admissionFeeNote = safeStr(req.body?.admission_fee_note, 250);
  const rawAdmEnabled = req.body?.online_admission_enabled;
  const rawAdmClosedNote = req.body?.online_admission_closed_note;
  const rawPaymentQr = req.body?.payment_qr_url;
  const parsedPaymentQr = rawPaymentQr === '' ? '' : safeImageDataOrUrl(rawPaymentQr);

  const current = getSchoolById(schoolId);
  if (!current) {
    res.status(404).json({ error: 'School not found.' });
    return;
  }

  const finalLogo = rawLogo === undefined ? current.logo_url || '' : logoUrl;
  const finalSignature =
    rawSignature === undefined ? current.headmaster_signature_url || '' : parsedSignature;
  const finalPaymentQr =
    rawPaymentQr === undefined ? current.payment_qr_url || '' : parsedPaymentQr;
  const finalAdmEnabled =
    rawAdmEnabled === undefined ? (current.online_admission_enabled ?? 1) : rawAdmEnabled ? 1 : 0;
  const finalAdmClosedNote =
    rawAdmClosedNote === undefined
      ? current.online_admission_closed_note || ''
      : safeStr(rawAdmClosedNote, 250);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE schools
    SET school_name = ?, address = ?, phone = ?, email = ?, logo_url = ?, academic_session = ?, principal_name = ?,
        registration_no = ?, headmaster_signature_url = ?, upi_id = ?, upi_payee_name = ?, payment_qr_url = ?,
        admission_fee_amount = ?, admission_fee_note = ?, online_admission_enabled = ?, online_admission_closed_note = ?,
        updated_at = ?
    WHERE school_id = ?
  `).run(
    schoolName,
    address,
    phone,
    email,
    finalLogo,
    academicSession,
    principalName,
    registrationNo,
    finalSignature,
    upiId,
    upiPayeeName,
    finalPaymentQr,
    admissionFeeAmount,
    admissionFeeNote,
    finalAdmEnabled,
    finalAdmClosedNote,
    now,
    schoolId
  );

  if (schoolId === DEFAULT_SCHOOL_ID && logoUrl) {
    syncPwaIconsFromLogo(finalLogo);
  }

  res.json(formatSchoolForClient(getSchoolById(schoolId)));
});

app.delete('/api/settings', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE schools
    SET school_name = '', address = '', phone = '', email = '', logo_url = '', academic_session = '',
        principal_name = '', registration_no = '', headmaster_signature_url = '', upi_id = '',
        upi_payee_name = '', payment_qr_url = '', admission_fee_amount = 0, admission_fee_note = '',
        online_admission_enabled = 1, online_admission_closed_note = '', updated_at = ?
    WHERE school_id = ?
  `).run(now, schoolId);
  res.json(formatSchoolForClient(getSchoolById(schoolId)));
});

app.get('/api/design-config', requireAuth, (req: AuthenticatedRequest, res) => {
  const school = getSchoolById(req.authUser!.school_id);
  if (!school) {
    res.status(404).json({ error: 'School not found.' });
    return;
  }
  res.json(parseSchoolDesignConfig(school));
});

app.put('/api/design-config', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const current = getSchoolById(schoolId);
  if (!current) {
    res.status(404).json({ error: 'School not found.' });
    return;
  }

  const existing = parseSchoolDesignConfig(current);
  const body = req.body && typeof req.body === 'object' ? req.body : {};

  const next = {
    marksheet: body.marksheet
      ? normalizeMarksheetDesign({ ...existing.marksheet, ...body.marksheet })
      : existing.marksheet,
    id_card: body.id_card
      ? normalizeIdCardDesign({ ...existing.id_card, ...body.id_card })
      : existing.id_card,
    admit_card: body.admit_card
      ? normalizeAdmitCardDesign({ ...existing.admit_card, ...body.admit_card })
      : existing.admit_card,
  };

  const now = new Date().toISOString();
  db.prepare('UPDATE schools SET design_config_json = ?, updated_at = ? WHERE school_id = ?').run(
    JSON.stringify(next),
    now,
    schoolId
  );

  const updated = getSchoolById(schoolId);
  res.json({
    design_config: next,
    school: formatSchoolForClient(updated),
  });
});

app.delete('/api/design-config/:section', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const section = String(req.params.section || '');
  if (!['marksheet', 'id_card', 'admit_card'].includes(section)) {
    res.status(400).json({ error: 'Invalid design section.' });
    return;
  }

  const current = getSchoolById(schoolId);
  if (!current) {
    res.status(404).json({ error: 'School not found.' });
    return;
  }

  const existing = parseSchoolDesignConfig(current);
  const next = {
    marksheet: section === 'marksheet' ? DEFAULT_MARKSHEET_DESIGN : existing.marksheet,
    id_card: section === 'id_card' ? DEFAULT_ID_CARD_DESIGN : existing.id_card,
    admit_card: section === 'admit_card' ? DEFAULT_ADMIT_CARD_DESIGN : existing.admit_card,
  };

  const now = new Date().toISOString();
  db.prepare('UPDATE schools SET design_config_json = ?, updated_at = ? WHERE school_id = ?').run(
    JSON.stringify(next),
    now,
    schoolId
  );

  const updated = getSchoolById(schoolId);
  res.json({
    design_config: next,
    school: formatSchoolForClient(updated),
  });
});

app.put('/api/admissions/online/toggle', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const enabled = req.body?.enabled ? 1 : 0;
  const rawClosedNote = req.body?.closed_note;
  const current = getSchoolById(schoolId);
  const closedNote =
    rawClosedNote === undefined
      ? current?.online_admission_closed_note || ''
      : safeStr(rawClosedNote, 250);

  db.prepare(
    'UPDATE schools SET online_admission_enabled = ?, online_admission_closed_note = ?, updated_at = ? WHERE school_id = ?'
  ).run(enabled, closedNote, new Date().toISOString(), schoolId);

  res.json(getSchoolById(schoolId));
});

// ============================================================
// DASHBOARD OVERVIEW STATS (SCHOOL SCOPED)
// ============================================================

app.get('/api/dashboard/stats', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const totalStudents = (
    db.prepare('SELECT COUNT(*) as cnt FROM students WHERE school_id = ?').get(schoolId) as { cnt: number }
  ).cnt;
  const totalTeachers = (
    db.prepare('SELECT COUNT(*) as cnt FROM teachers WHERE school_id = ?').get(schoolId) as { cnt: number }
  ).cnt;
  const totalSubjects = (
    db.prepare('SELECT COUNT(*) as cnt FROM subjects WHERE school_id = ?').get(schoolId) as { cnt: number }
  ).cnt;
  const totalFees = (
    db.prepare('SELECT COALESCE(SUM(total_amount), 0) as total FROM fees WHERE school_id = ?').get(schoolId) as {
      total: number;
    }
  ).total;

  const classDistribution = db
    .prepare('SELECT class_name, COUNT(*) as count FROM students WHERE school_id = ? GROUP BY class_name ORDER BY class_name')
    .all(schoolId);

  const recentStudents = db
    .prepare(
      'SELECT id, student_code, roll_no, name, class_name, admission_date FROM students WHERE school_id = ? ORDER BY id DESC LIMIT 5'
    )
    .all(schoolId);

  const recentReceipts = db
    .prepare(`
      SELECT f.id, f.receipt_no, f.fee_month, f.total_amount, f.payment_date, s.name as student_name, s.class_name, s.roll_no
      FROM fees f
      JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
      WHERE f.school_id = ?
      ORDER BY f.id DESC LIMIT 5
    `)
    .all(schoolId);

  res.json({
    totalStudents,
    totalTeachers,
    totalSubjects,
    totalFees,
    classDistribution,
    recentStudents,
    recentReceipts,
  });
});

// ============================================================
// STUDENTS & ADMISSIONS (SCHOOL SCOPED)
// ============================================================

const STUDENT_PUBLIC_COLUMNS = `
  id, school_id, student_code, roll_no, name, dob, class_name, section, father_name, mother_name,
  father_occupation, phone, email, aadhaar_no, blood_group, address, photo_url,
  fee_due, fee_due_note, admission_date, created_at,
  CASE WHEN password_hash != '' THEN 1 ELSE 0 END as has_password
`;

app.get('/api/students', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  if (user.role === 'student') {
    const row = db
      .prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE id = ? AND school_id = ?`)
      .get(user.id, schoolId);
    res.json(row ? [row] : []);
    return;
  }
  const className = safeStr(req.query.className, 40);
  if (className && className !== 'All') {
    const rows = db
      .prepare(
        `SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE school_id = ? AND class_name = ? ORDER BY CAST(roll_no AS INTEGER), roll_no, name`
      )
      .all(schoolId, className);
    res.json(rows);
    return;
  }
  const rows = db
    .prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE school_id = ? ORDER BY id DESC`)
    .all(schoolId);
  res.json(rows);
});

app.post('/api/students', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const name = safeStr(req.body?.name, 140);
  const rollNo = safeStr(req.body?.roll_no, 30);
  const dob = safeStr(req.body?.dob, 30);
  const className = safeStr(req.body?.class_name, 40);
  const section = safeStr(req.body?.section, 10).toUpperCase() || 'A';
  const fatherName = safeStr(req.body?.father_name, 140);
  const motherName = safeStr(req.body?.mother_name, 140);
  const fatherOccupation = safeStr(req.body?.father_occupation, 120);
  const phone = safeStr(req.body?.phone, 40);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const aadhaarNo = safeStr(req.body?.aadhaar_no, 30);
  const bloodGroup = safeStr(req.body?.blood_group, 15);
  const address = safeStr(req.body?.address, 300);
  const photoUrl = safeImageDataOrUrl(req.body?.photo_url);
  const admissionDate = safeStr(req.body?.admission_date, 30) || new Date().toISOString().slice(0, 10);
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const customCode = safeStr(req.body?.student_code, 40);
  const feeDue = Math.max(0, Number(req.body?.fee_due) || 0);
  const feeDueNote = safeStr(req.body?.fee_due_note, 200);

  if (!name || !rollNo || !dob || !className || !fatherName || !phone || !address) {
    res.status(400).json({ error: 'Name, Roll No, DOB, Class, Father Name, Phone, and Address are required.' });
    return;
  }

  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid student email address.' });
    return;
  }

  if (email) {
    const dupEmail = db
      .prepare('SELECT id FROM students WHERE school_id = ? AND LOWER(email) = LOWER(?)')
      .get(schoolId, email);
    if (dupEmail) {
      res.status(409).json({ error: 'This student email ID is already in use in this school.' });
      return;
    }
  }

  const studentCode = customCode || computeNextAdmissionSerial(schoolId).studentCode;
  const passwordHash = password ? hashPassword(password) : '';
  const now = new Date().toISOString();

  try {
    const result = db
      .prepare(`
        INSERT INTO students (
          school_id, student_code, roll_no, name, dob, class_name, section, father_name, mother_name,
          father_occupation, phone, email, aadhaar_no, blood_group, address, photo_url,
          password_hash, fee_due, fee_due_note, admission_date, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        schoolId,
        studentCode,
        rollNo,
        name,
        dob,
        className,
        section,
        fatherName,
        motherName,
        fatherOccupation,
        phone,
        email,
        aadhaarNo,
        bloodGroup,
        address,
        photoUrl,
        passwordHash,
        feeDue,
        feeDueNote,
        admissionDate,
        now
      );

    safeSyncMasterExcel(schoolId);
    const created = db
      .prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE id = ? AND school_id = ?`)
      .get(result.lastInsertRowid, schoolId);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to admit student' });
  }
});

app.put('/api/students/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid student ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM students WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as
    | { photo_url: string; password_hash: string; student_code: string; email: string; fee_due: number; fee_due_note: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const name = safeStr(req.body?.name, 140);
  const rollNo = safeStr(req.body?.roll_no, 30);
  const dob = safeStr(req.body?.dob, 30);
  const className = safeStr(req.body?.class_name, 40);
  const section = req.body?.section !== undefined ? (safeStr(req.body.section, 10).toUpperCase() || 'A') : ((existing as any).section || 'A');
  const fatherName = safeStr(req.body?.father_name, 140);
  const motherName = safeStr(req.body?.mother_name, 140);
  const fatherOccupation = safeStr(req.body?.father_occupation, 120);
  const phone = safeStr(req.body?.phone, 40);
  const email = req.body?.email !== undefined ? safeStr(req.body.email, 120).toLowerCase() : existing.email;
  const aadhaarNo = safeStr(req.body?.aadhaar_no, 30);
  const bloodGroup = safeStr(req.body?.blood_group, 15);
  const address = safeStr(req.body?.address, 300);
  const photoUrl = req.body?.photo_url !== undefined ? safeImageDataOrUrl(req.body.photo_url) : existing.photo_url;
  const admissionDate = safeStr(req.body?.admission_date, 30) || new Date().toISOString().slice(0, 10);
  const newPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const passwordHash = newPassword ? hashPassword(newPassword) : existing.password_hash;
  const feeDue =
    req.body?.fee_due !== undefined ? Math.max(0, Number(req.body.fee_due) || 0) : existing.fee_due || 0;
  const feeDueNote =
    req.body?.fee_due_note !== undefined ? safeStr(req.body.fee_due_note, 200) : existing.fee_due_note || '';

  if (!name || !rollNo || !dob || !className || !fatherName || !phone || !address) {
    res.status(400).json({ error: 'Required fields missing' });
    return;
  }

  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid student email address.' });
    return;
  }

  if (email) {
    const dupEmail = db
      .prepare('SELECT id FROM students WHERE school_id = ? AND LOWER(email) = LOWER(?) AND id != ?')
      .get(schoolId, email, id);
    if (dupEmail) {
      res.status(409).json({ error: 'This student email ID is already assigned to another student.' });
      return;
    }
  }

  db.prepare(`
    UPDATE students
    SET roll_no = ?, name = ?, dob = ?, class_name = ?, section = ?, father_name = ?, mother_name = ?,
        father_occupation = ?, phone = ?, email = ?, aadhaar_no = ?, blood_group = ?, address = ?,
        photo_url = ?, password_hash = ?, fee_due = ?, fee_due_note = ?, admission_date = ?
    WHERE id = ? AND school_id = ?
  `).run(
    rollNo,
    name,
    dob,
    className,
    section,
    fatherName,
    motherName,
    fatherOccupation,
    phone,
    email,
    aadhaarNo,
    bloodGroup,
    address,
    photoUrl,
    passwordHash,
    feeDue,
    feeDueNote,
    admissionDate,
    id,
    schoolId
  );

  safeSyncMasterExcel(schoolId);
  const updated = db
    .prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE id = ? AND school_id = ?`)
    .get(id, schoolId);
  res.json(updated);
});

app.put('/api/students/:id/fee-due', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid student ID' });
    return;
  }
  const existing = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(id, schoolId);
  if (!existing) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }
  const feeDue = Math.max(0, Number(req.body?.fee_due) || 0);
  const feeDueNote = safeStr(req.body?.fee_due_note, 200);
  db.prepare('UPDATE students SET fee_due = ?, fee_due_note = ? WHERE id = ? AND school_id = ?').run(
    feeDue,
    feeDueNote,
    id,
    schoolId
  );
  safeSyncMasterExcel(schoolId);
  const updated = db
    .prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE id = ? AND school_id = ?`)
    .get(id, schoolId);
  res.json(updated);
});

app.delete('/api/students/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid student ID' });
    return;
  }
  db.prepare('DELETE FROM students WHERE id = ? AND school_id = ?').run(id, schoolId);
  safeSyncMasterExcel(schoolId);
  res.json({ success: true });
});

app.post('/api/students/import', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'No student rows supplied' });
    return;
  }

  const now = new Date().toISOString();
  const insertStmt = db.prepare(`
    INSERT INTO students (
      school_id, student_code, roll_no, name, dob, class_name, father_name, mother_name,
      father_occupation, phone, email, aadhaar_no, blood_group, address, photo_url,
      password_hash, fee_due, fee_due_note, admission_date, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, '', ?, ?)
    ON CONFLICT(school_id, student_code) DO UPDATE SET
      roll_no = excluded.roll_no,
      name = excluded.name,
      dob = excluded.dob,
      class_name = excluded.class_name,
      father_name = excluded.father_name,
      mother_name = excluded.mother_name,
      father_occupation = excluded.father_occupation,
      phone = excluded.phone,
      email = CASE WHEN excluded.email != '' THEN excluded.email ELSE students.email END,
      aadhaar_no = excluded.aadhaar_no,
      blood_group = excluded.blood_group,
      address = excluded.address
  `);

  let imported = 0;
  const tx = db.transaction(() => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>;
      const pick = (...keys: string[]) => {
        for (const k of keys) {
          const val = r[k];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
          }
        }
        return '';
      };

      const name = safeStr(pick('name', 'Student Name', 'Name', 'নাম', 'শিক্ষার্থীর নাম', 'স্টুডেন্টের নাম'), 140);
      if (!name) continue;
      const rollNo = safeStr(pick('roll_no', 'Roll No', 'Roll', 'Roll Number', 'রোল', 'রোল নাম্বার') || String(i + 1), 30);
      const dob = safeStr(pick('dob', 'DOB', 'Date of Birth', 'জন্মতারিখ') || '2018-01-01', 30);
      const className = safeStr(pick('class_name', 'Class', 'শ্রেণি', 'ক্লাস') || 'Class 1', 40);
      const fatherName = safeStr(pick('father_name', 'Father Name', "Father's Name", 'বাবার নাম', 'পিতার নাম') || 'Guardian', 140);
      const motherName = safeStr(pick('mother_name', 'Mother Name', "Mother's Name", 'মায়ের নাম', 'মাতার নাম'), 140);
      const occupation = safeStr(pick('father_occupation', 'Occupation', "Father's Occupation", 'পেশা', 'বাবার পেশা'), 120);
      const phone = safeStr(pick('phone', 'Phone', 'Phone Number', 'Contact', 'ফোন', 'ফোন নাম্বার') || 'N/A', 40);
      const emailRaw = safeStr(pick('email', 'Email', 'ইমেইল'), 120).toLowerCase();
      const email = emailRaw && isValidEmail(emailRaw) ? emailRaw : '';
      const aadhaar = safeStr(pick('aadhaar_no', 'Aadhaar', 'Aadhaar No', 'Aadhaar Number', 'আধার', 'আধার নাম্বার'), 30);
      const bloodGroup = safeStr(pick('blood_group', 'Blood Group', 'Blood', 'ব্লাড গ্রুপ'), 15);
      const address = safeStr(pick('address', 'Address', 'ঠিকানা', 'অ্যাড্রেস') || 'N/A', 300);
      const feeDue = Math.max(0, Number(pick('fee_due', 'Fee Due', 'Due', 'বকেয়া')) || 0);
      const code =
        safeStr(pick('student_code', 'Student ID', 'ID', 'আইডি'), 40) ||
        `${computeNextAdmissionSerial(schoolId).studentCode}-${i + 1}`;
      const admDate = safeStr(pick('admission_date', 'Admission Date', 'ভর্তির তারিখ') || now.slice(0, 10), 30);

      insertStmt.run(
        schoolId,
        code,
        rollNo,
        name,
        dob,
        className,
        fatherName,
        motherName,
        occupation,
        phone,
        email,
        aadhaar,
        bloodGroup,
        address,
        feeDue,
        admDate,
        now
      );
      imported++;
    }
  });
  tx();

  safeSyncMasterExcel(schoolId);
  res.json({ imported });
});

app.post('/api/students/promote', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const fromClass = safeStr(req.body?.from_class, 40);
  const toClass = safeStr(req.body?.to_class, 40);
  const studentIds = Array.isArray(req.body?.student_ids)
    ? req.body.student_ids.map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];

  if (!toClass || studentIds.length === 0) {
    res.status(400).json({ error: 'Target class and at least one student are required.' });
    return;
  }

  const updateStmt = fromClass
    ? db.prepare('UPDATE students SET class_name = ? WHERE id = ? AND class_name = ? AND school_id = ?')
    : db.prepare('UPDATE students SET class_name = ? WHERE id = ? AND school_id = ?');

  let promoted = 0;
  const tx = db.transaction(() => {
    for (const id of studentIds) {
      const info = fromClass
        ? updateStmt.run(toClass, id, fromClass, schoolId)
        : updateStmt.run(toClass, id, schoolId);
      promoted += info.changes;
    }
  });
  tx();

  safeSyncMasterExcel(schoolId);
  res.json({ promoted, to_class: toClass });
});

// ============================================================
// ONLINE ADMISSIONS & SINGLE MASTER EXCEL REGISTER (SCHOOL SCOPED)
// ============================================================

const ONLINE_ADMISSION_PUBLIC_COLUMNS = `
  id, school_id, application_no, admission_serial, assigned_roll_no, name, dob, class_name,
  father_name, mother_name, father_occupation, phone, email, aadhaar_no, blood_group,
  address, previous_school, photo_url, status, student_code,
  payment_amount, payment_mode, payment_month, transaction_ref, payment_status, payer_note, payment_proof_url,
  admin_note, reviewed_by, reviewed_at, created_at,
  CASE WHEN password_hash != '' THEN 1 ELSE 0 END as has_password
`;

app.get('/api/admissions/master-excel/status', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  res.json(getMasterExcelStatus(req.authUser!.school_id));
});

app.get('/api/admissions/master-excel', requireAuth, requireRole('admin', 'teacher'), async (req: AuthenticatedRequest, res) => {
  try {
    const { buffer, stats } = await getMasterExcelBufferAndSync(req.authUser!.school_id);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${stats.filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(buffer);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate master Excel register.',
    });
  }
});

app.get('/api/admissions/online', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(`SELECT ${ONLINE_ADMISSION_PUBLIC_COLUMNS} FROM online_admissions WHERE school_id = ? ORDER BY id DESC`)
    .all(req.authUser!.school_id);
  res.json(rows);
});

function suggestNextRollNoForClass(schoolId: string, className: string): string {
  const rows = db
    .prepare('SELECT roll_no FROM students WHERE school_id = ? AND class_name = ?')
    .all(schoolId, className) as Array<{ roll_no: string }>;
  let maxRoll = 0;
  for (const r of rows) {
    const n = Number(r.roll_no);
    if (Number.isFinite(n) && n > maxRoll) maxRoll = n;
  }
  return String(maxRoll + 1).padStart(2, '0');
}

app.post('/api/admissions/online/:id/approve', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid application ID' });
    return;
  }

  const appRow = db
    .prepare('SELECT * FROM online_admissions WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as
    | {
        id: number;
        application_no: string;
        admission_serial: number;
        assigned_roll_no: string;
        name: string;
        dob: string;
        class_name: string;
        father_name: string;
        mother_name: string;
        father_occupation: string;
        phone: string;
        email: string;
        aadhaar_no: string;
        blood_group: string;
        address: string;
        photo_url: string;
        password_hash: string;
        status: string;
        student_code: string;
        payment_amount: number;
        payment_mode: string;
        transaction_ref: string;
        payment_status: string;
      }
    | undefined;

  if (!appRow) {
    res.status(404).json({ error: 'Online admission application not found.' });
    return;
  }

  if (appRow.status === 'approved') {
    res.status(409).json({
      error: `This application is already approved (Student ID: ${appRow.student_code}).`,
    });
    return;
  }

  const rollNo =
    safeStr(req.body?.roll_no, 30) ||
    appRow.assigned_roll_no ||
    suggestNextRollNoForClass(schoolId, appRow.class_name);
  const adminNote = safeStr(req.body?.admin_note, 200);
  const studentEmail = appRow.email ? appRow.email.toLowerCase() : '';

  if (studentEmail) {
    const dupEmail = db
      .prepare('SELECT id FROM students WHERE school_id = ? AND LOWER(email) = LOWER(?)')
      .get(schoolId, studentEmail);
    if (dupEmail) {
      res.status(409).json({
        error: 'A student with this email already exists. Please verify before approving.',
      });
      return;
    }
  }

  let studentCode = appRow.student_code || '';
  if (studentCode) {
    const codeTaken = db
      .prepare('SELECT id FROM students WHERE school_id = ? AND student_code = ?')
      .get(schoolId, studentCode);
    if (codeTaken) {
      studentCode = computeNextAdmissionSerial(schoolId).studentCode;
    }
  } else {
    studentCode = computeNextAdmissionSerial(schoolId).studentCode;
  }

  const now = new Date().toISOString();
  const admissionDate = now.slice(0, 10);
  const nextPaymentStatus = Number(appRow.payment_amount) > 0 ? 'verified' : 'free';

  try {
    let createdStudentId = 0;
    const tx = db.transaction(() => {
      const result = db
        .prepare(`
          INSERT INTO students (
            school_id, student_code, roll_no, name, dob, class_name, father_name, mother_name,
            father_occupation, phone, email, aadhaar_no, blood_group, address, photo_url,
            password_hash, fee_due, fee_due_note, admission_date, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
        `)
        .run(
          schoolId,
          studentCode,
          rollNo,
          appRow.name,
          appRow.dob,
          appRow.class_name,
          appRow.father_name,
          appRow.mother_name,
          appRow.father_occupation,
          appRow.phone,
          studentEmail,
          appRow.aadhaar_no,
          appRow.blood_group,
          appRow.address,
          appRow.photo_url,
          appRow.password_hash,
          admissionDate,
          now
        );
      createdStudentId = Number(result.lastInsertRowid);

      db.prepare(`
        UPDATE online_admissions
        SET status = 'approved', student_code = ?, assigned_roll_no = ?, payment_status = ?,
            admin_note = ?, reviewed_by = ?, reviewed_at = ?
        WHERE id = ? AND school_id = ?
      `).run(studentCode, rollNo, nextPaymentStatus, adminNote, req.authUser!.name, now, id, schoolId);

      const feeAmt = Number(appRow.payment_amount) || 0;
      if (feeAmt > 0 && req.body?.create_fee_receipt !== false) {
        const classTag = appRow.class_name.replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() || 'ADM';
        const rollTag = rollNo.replace(/[^A-Za-z0-9]/g, '').slice(0, 4) || '00';
        const seq = String(Date.now()).slice(-4);
        const receiptNo = `RCP-ADM-${classTag}-R${rollTag}-${seq}`;
        db.prepare(`
          INSERT INTO fees (
            school_id, receipt_no, student_id, fee_month, tuition_fee, admission_fee,
            exam_fee, book_fee, other_fee, total_amount, payment_mode,
            payment_date, transaction_ref, notes, created_at
          ) VALUES (?, ?, ?, 'Admission Fee', 0, ?, 0, 0, 0, ?, ?, ?, ?, ?, ?)
        `).run(
          schoolId,
          receiptNo,
          createdStudentId,
          feeAmt,
          feeAmt,
          appRow.payment_mode || 'UPI / QR',
          admissionDate,
          appRow.transaction_ref || '',
          `Online Admission (${appRow.application_no})`,
          now
        );
      }
    });
    tx.immediate();

    safeSyncMasterExcel(schoolId);

    const student = db
      .prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE id = ? AND school_id = ?`)
      .get(createdStudentId, schoolId);
    const application = db
      .prepare(`SELECT ${ONLINE_ADMISSION_PUBLIC_COLUMNS} FROM online_admissions WHERE id = ? AND school_id = ?`)
      .get(id, schoolId);

    res.json({ student, application });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Failed to approve online admission.',
    });
  }
});

app.post('/api/admissions/online/:id/reject', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid application ID' });
    return;
  }
  const existing = db
    .prepare('SELECT id, status FROM online_admissions WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as { id: number; status: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Application not found.' });
    return;
  }
  if (existing.status === 'approved') {
    res.status(400).json({ error: 'Cannot reject an already approved application.' });
    return;
  }
  const adminNote = safeStr(req.body?.admin_note, 200);
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE online_admissions
    SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ? AND school_id = ?
  `).run(adminNote, req.authUser!.name, now, id, schoolId);

  safeSyncMasterExcel(schoolId);
  const updated = db
    .prepare(`SELECT ${ONLINE_ADMISSION_PUBLIC_COLUMNS} FROM online_admissions WHERE id = ? AND school_id = ?`)
    .get(id, schoolId);
  res.json(updated);
});

app.delete('/api/admissions/online/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid application ID' });
    return;
  }
  db.prepare('DELETE FROM online_admissions WHERE id = ? AND school_id = ?').run(id, schoolId);
  safeSyncMasterExcel(schoolId);
  res.json({ success: true });
});

// ============================================================
// TEACHERS & APPOINTMENT LETTERS (SCHOOL SCOPED)
// ============================================================

const TEACHER_PUBLIC_COLUMNS = `
  id, school_id, teacher_code, name, phone, email, address, qualification, studied_subject,
  highest_education, experience, designation, joining_date, salary, photo_url,
  created_at,
  CASE WHEN password_hash != '' THEN 1 ELSE 0 END as has_password
`;

app.get('/api/teachers', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare(`SELECT ${TEACHER_PUBLIC_COLUMNS} FROM teachers WHERE school_id = ? ORDER BY id DESC`)
    .all(req.authUser!.school_id);
  res.json(rows);
});

function generateTeacherCode(schoolId: string): string {
  const year = new Date().getFullYear();
  const rows = db
    .prepare('SELECT teacher_code FROM teachers WHERE school_id = ?')
    .all(schoolId) as Array<{ teacher_code: string }>;
  let maxNum = rows.length;
  for (const r of rows) {
    const m = String(r.teacher_code || '').match(/(\d+)\s*$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `TCH-${year}-${String(maxNum + 1).padStart(3, '0')}`;
}

app.post('/api/teachers', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const name = safeStr(req.body?.name, 140);
  const phone = safeStr(req.body?.phone, 40);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const address = safeStr(req.body?.address, 250);
  const qualification = safeStr(req.body?.qualification, 140);
  const studiedSubject = safeStr(req.body?.studied_subject, 140);
  const highestEducation = safeStr(req.body?.highest_education, 140);
  const experience = safeStr(req.body?.experience, 160);
  const designation = safeStr(req.body?.designation, 100) || 'Assistant Teacher';
  const joiningDate = safeStr(req.body?.joining_date, 30) || new Date().toISOString().slice(0, 10);
  const salary = safeStr(req.body?.salary, 40);
  const photoUrl = safeImageDataOrUrl(req.body?.photo_url);
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const customCode = safeStr(req.body?.teacher_code, 40);

  if (!name || !phone || !qualification || !studiedSubject || !highestEducation || !experience) {
    res.status(400).json({ error: 'Name, Phone, Qualification, Subject, Highest Education, and Experience are required.' });
    return;
  }

  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid teacher email address.' });
    return;
  }

  if (email) {
    const dupEmail = db
      .prepare('SELECT id FROM teachers WHERE school_id = ? AND LOWER(email) = LOWER(?)')
      .get(schoolId, email);
    if (dupEmail) {
      res.status(409).json({ error: 'This teacher email ID is already in use in this school.' });
      return;
    }
  }

  const teacherCode = customCode || generateTeacherCode(schoolId);
  const passwordHash = password ? hashPassword(password) : '';
  const now = new Date().toISOString();

  try {
    const result = db
      .prepare(`
        INSERT INTO teachers (
          school_id, teacher_code, name, phone, email, address, qualification, studied_subject,
          highest_education, experience, designation, joining_date, salary, photo_url,
          password_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        schoolId,
        teacherCode,
        name,
        phone,
        email,
        address,
        qualification,
        studiedSubject,
        highestEducation,
        experience,
        designation,
        joiningDate,
        salary,
        photoUrl,
        passwordHash,
        now
      );

    const created = db
      .prepare(`SELECT ${TEACHER_PUBLIC_COLUMNS} FROM teachers WHERE id = ? AND school_id = ?`)
      .get(result.lastInsertRowid, schoolId);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create teacher' });
  }
});

app.put('/api/teachers/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid teacher ID' });
    return;
  }

  const existing = db
    .prepare('SELECT * FROM teachers WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as { photo_url: string; password_hash: string } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Teacher not found' });
    return;
  }

  const name = safeStr(req.body?.name, 140);
  const phone = safeStr(req.body?.phone, 40);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const address = safeStr(req.body?.address, 250);
  const qualification = safeStr(req.body?.qualification, 140);
  const studiedSubject = safeStr(req.body?.studied_subject, 140);
  const highestEducation = safeStr(req.body?.highest_education, 140);
  const experience = safeStr(req.body?.experience, 160);
  const designation = safeStr(req.body?.designation, 100) || 'Assistant Teacher';
  const joiningDate = safeStr(req.body?.joining_date, 30) || new Date().toISOString().slice(0, 10);
  const salary = safeStr(req.body?.salary, 40);
  const photoUrl = req.body?.photo_url !== undefined ? safeImageDataOrUrl(req.body.photo_url) : existing.photo_url;
  const newPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
  const passwordHash = newPassword ? hashPassword(newPassword) : existing.password_hash;

  if (!name || !phone || !qualification || !studiedSubject || !highestEducation || !experience) {
    res.status(400).json({ error: 'Required teacher fields missing' });
    return;
  }

  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid teacher email address.' });
    return;
  }

  if (email) {
    const dupEmail = db
      .prepare('SELECT id FROM teachers WHERE school_id = ? AND LOWER(email) = LOWER(?) AND id != ?')
      .get(schoolId, email, id);
    if (dupEmail) {
      res.status(409).json({ error: 'This teacher email ID is already assigned to another teacher.' });
      return;
    }
  }

  db.prepare(`
    UPDATE teachers
    SET name = ?, phone = ?, email = ?, address = ?, qualification = ?, studied_subject = ?,
        highest_education = ?, experience = ?, designation = ?, joining_date = ?, salary = ?,
        photo_url = ?, password_hash = ?
    WHERE id = ? AND school_id = ?
  `).run(
    name,
    phone,
    email,
    address,
    qualification,
    studiedSubject,
    highestEducation,
    experience,
    designation,
    joiningDate,
    salary,
    photoUrl,
    passwordHash,
    id,
    schoolId
  );

  const updated = db
    .prepare(`SELECT ${TEACHER_PUBLIC_COLUMNS} FROM teachers WHERE id = ? AND school_id = ?`)
    .get(id, schoolId);
  res.json(updated);
});

app.delete('/api/teachers/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid teacher ID' });
    return;
  }
  db.prepare('DELETE FROM teachers WHERE id = ? AND school_id = ?').run(id, schoolId);
  res.json({ success: true });
});

app.post('/api/teachers/credentials', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const name = safeStr(req.body?.name, 140);
  const customCode = safeStr(req.body?.teacher_code, 40);
  const email = safeStr(req.body?.email, 120).toLowerCase();
  const phone = safeStr(req.body?.phone, 40) || 'N/A';
  const designation = safeStr(req.body?.designation, 100) || 'Assistant Teacher';
  const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (!name) {
    res.status(400).json({ error: 'Teacher name is required.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (email && !isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid teacher email address.' });
    return;
  }

  const teacherCode = customCode || generateTeacherCode(schoolId);
  const dupCode = db
    .prepare('SELECT id FROM teachers WHERE school_id = ? AND LOWER(teacher_code) = LOWER(?)')
    .get(schoolId, teacherCode);
  if (dupCode) {
    res.status(409).json({ error: `Teacher ID "${teacherCode}" is already in use.` });
    return;
  }

  if (email) {
    const dupEmail = db
      .prepare('SELECT id FROM teachers WHERE school_id = ? AND LOWER(email) = LOWER(?)')
      .get(schoolId, email);
    if (dupEmail) {
      res.status(409).json({ error: 'This teacher email ID is already in use.' });
      return;
    }
  }

  const passwordHash = hashPassword(password);
  const now = new Date().toISOString();
  const joiningDate = now.slice(0, 10);

  try {
    const result = db
      .prepare(`
        INSERT INTO teachers (
          school_id, teacher_code, name, phone, email, address, qualification, studied_subject,
          highest_education, experience, designation, joining_date, salary, photo_url,
          password_hash, created_at
        ) VALUES (?, ?, ?, ?, ?, '', '-', '-', '-', '-', ?, ?, '', '', ?, ?)
      `)
      .run(schoolId, teacherCode, name, phone, email, designation, joiningDate, passwordHash, now);

    const created = db
      .prepare(`SELECT ${TEACHER_PUBLIC_COLUMNS} FROM teachers WHERE id = ? AND school_id = ?`)
      .get(result.lastInsertRowid, schoolId);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create teacher account' });
  }
});

app.put('/api/teachers/:id/credentials', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid teacher ID' });
    return;
  }

  const existing = db
    .prepare('SELECT id, teacher_code, email, password_hash FROM teachers WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as { id: number; teacher_code: string; email: string; password_hash: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Teacher not found' });
    return;
  }

  const nextCode =
    req.body?.teacher_code !== undefined ? safeStr(req.body.teacher_code, 40) : existing.teacher_code;
  const nextEmail =
    req.body?.email !== undefined ? safeStr(req.body.email, 120).toLowerCase() : existing.email;
  const newPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

  if (!nextCode) {
    res.status(400).json({ error: 'Teacher login ID cannot be empty.' });
    return;
  }
  if (nextEmail && !isValidEmail(nextEmail)) {
    res.status(400).json({ error: 'Please enter a valid teacher email address.' });
    return;
  }
  if (newPassword && newPassword.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const dupCode = db
    .prepare('SELECT id FROM teachers WHERE school_id = ? AND LOWER(teacher_code) = LOWER(?) AND id != ?')
    .get(schoolId, nextCode, id);
  if (dupCode) {
    res.status(409).json({ error: `Teacher ID "${nextCode}" is already assigned to another teacher.` });
    return;
  }

  if (nextEmail) {
    const dupEmail = db
      .prepare('SELECT id FROM teachers WHERE school_id = ? AND LOWER(email) = LOWER(?) AND id != ?')
      .get(schoolId, nextEmail, id);
    if (dupEmail) {
      res.status(409).json({ error: 'This teacher email ID is already assigned to another teacher.' });
      return;
    }
  }

  const passwordHash = newPassword ? hashPassword(newPassword) : existing.password_hash;

  db.prepare('UPDATE teachers SET teacher_code = ?, email = ?, password_hash = ? WHERE id = ? AND school_id = ?').run(
    nextCode,
    nextEmail,
    passwordHash,
    id,
    schoolId
  );

  const updated = db
    .prepare(`SELECT ${TEACHER_PUBLIC_COLUMNS} FROM teachers WHERE id = ? AND school_id = ?`)
    .get(id, schoolId);
  res.json(updated);
});

app.post('/api/teachers/import', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'No teacher rows supplied' });
    return;
  }

  const now = new Date().toISOString();
  const insertStmt = db.prepare(`
    INSERT INTO teachers (
      school_id, teacher_code, name, phone, email, address, qualification, studied_subject,
      highest_education, experience, designation, joining_date, salary, photo_url,
      password_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?)
    ON CONFLICT(school_id, teacher_code) DO UPDATE SET
      name = excluded.name,
      phone = excluded.phone,
      email = excluded.email,
      address = excluded.address,
      qualification = excluded.qualification,
      studied_subject = excluded.studied_subject,
      highest_education = excluded.highest_education,
      experience = excluded.experience,
      designation = excluded.designation,
      salary = excluded.salary
  `);

  let imported = 0;
  const tx = db.transaction(() => {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] as Record<string, unknown>;
      const pick = (...keys: string[]) => {
        for (const k of keys) {
          const val = r[k];
          if (val !== undefined && val !== null && String(val).trim() !== '') {
            return String(val).trim();
          }
        }
        return '';
      };
      const name = safeStr(pick('name', 'Teacher Name', 'Name', 'নাম', 'টিচারের নাম', 'শিক্ষকের নাম'), 140);
      if (!name) continue;
      const code =
        safeStr(pick('teacher_code', 'Teacher ID', 'ID', 'আইডি'), 40) ||
        `${generateTeacherCode(schoolId)}-${i + 1}`;
      const phone = safeStr(pick('phone', 'Phone', 'Phone Number', 'ফোন', 'ফোন নাম্বার') || 'N/A', 40);
      const email = safeStr(pick('email', 'Email', 'ইমেইল'), 120);
      const address = safeStr(pick('address', 'Address', 'ঠিকানা'), 250);
      const qualification = safeStr(pick('qualification', 'Qualification', 'যোগ্যতা') || 'Graduate', 140);
      const studiedSubject = safeStr(pick('studied_subject', 'Studied Subject', 'Subject', 'পঠিত বিষয়') || 'General', 140);
      const highestEducation = safeStr(pick('highest_education', 'Highest Education', 'সর্বোচ্চ শিক্ষা') || 'Graduate', 140);
      const experience = safeStr(pick('experience', 'Experience', 'অভিজ্ঞতা') || '1 Year', 160);
      const designation = safeStr(pick('designation', 'Designation', 'পদবী') || 'Assistant Teacher', 100);
      const joiningDate = safeStr(pick('joining_date', 'Joining Date', 'যোগদানের তারিখ') || now.slice(0, 10), 30);
      const salary = safeStr(pick('salary', 'Salary', 'বেতন'), 40);

      insertStmt.run(
        schoolId,
        code,
        name,
        phone,
        email,
        address,
        qualification,
        studiedSubject,
        highestEducation,
        experience,
        designation,
        joiningDate,
        salary,
        now
      );
      imported++;
    }
  });
  tx();

  res.json({ imported });
});

// ============================================================
// SUBJECT MANAGER (SCHOOL SCOPED)
// ============================================================

app.get('/api/subjects', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM subjects WHERE school_id = ? ORDER BY sort_order ASC, id ASC')
    .all(req.authUser!.school_id);
  res.json(rows);
});

app.put('/api/subjects/batch', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const items = Array.isArray(req.body?.subjects) ? req.body.subjects : [];
  if (items.length === 0) {
    res.status(400).json({ error: 'Subjects list cannot be empty' });
    return;
  }

  const ownedIds = new Set(
    (db.prepare('SELECT id FROM subjects WHERE school_id = ?').all(schoolId) as Array<{ id: number }>).map(
      (r) => r.id
    )
  );

  const updateOwned = db.prepare(`
    UPDATE subjects
    SET code = ?, name = ?, name_bn = ?, class_scope = ?, full_marks_t1 = ?, full_marks_t2 = ?, full_marks_annual = ?, sort_order = ?
    WHERE id = ? AND school_id = ?
  `);

  const insertNew = db.prepare(`
    INSERT INTO subjects (school_id, code, name, name_bn, class_scope, full_marks_t1, full_marks_t2, full_marks_annual, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    const incomingOwnedIds = items
      .map((item: { id?: number }) => Number(item.id))
      .filter((id: number) => Number.isInteger(id) && id > 0 && ownedIds.has(id));

    if (incomingOwnedIds.length > 0) {
      const placeholders = incomingOwnedIds.map(() => '?').join(',');
      db.prepare(`DELETE FROM subjects WHERE school_id = ? AND id NOT IN (${placeholders})`).run(
        schoolId,
        ...incomingOwnedIds
      );
      db.prepare(
        `UPDATE subjects SET code = '__tmp_' || id || '__' WHERE school_id = ? AND id IN (${placeholders})`
      ).run(schoolId, ...incomingOwnedIds);
    } else {
      db.prepare('DELETE FROM subjects WHERE school_id = ?').run(schoolId);
    }

    const usedCodes = new Set<string>();
    for (let idx = 0; idx < items.length; idx++) {
      const item = items[idx] as Record<string, unknown>;
      const name = safeStr(item.name, 100);
      if (!name) continue;
      let code = safeStr(item.code, 30) || `SUB-${String(idx + 1).padStart(2, '0')}`;
      if (usedCodes.has(code.toLowerCase())) {
        let suffix = 2;
        while (usedCodes.has(`${code}-${suffix}`.toLowerCase())) {
          suffix += 1;
        }
        code = `${code.slice(0, 26)}-${suffix}`;
      }
      usedCodes.add(code.toLowerCase());

      const nameBn = safeStr(item.name_bn, 100) || name;
      const classScope = safeStr(item.class_scope, 250) || 'All Classes';
      const t1 = Math.max(1, Math.min(200, Number(item.full_marks_t1) || 50));
      const t2 = Math.max(1, Math.min(200, Number(item.full_marks_t2) || 50));
      const annual = Math.max(1, Math.min(200, Number(item.full_marks_annual) || 100));
      const id = Number(item.id);

      if (Number.isInteger(id) && id > 0 && ownedIds.has(id)) {
        updateOwned.run(code, name, nameBn, classScope, t1, t2, annual, idx + 1, id, schoolId);
      } else {
        insertNew.run(schoolId, code, name, nameBn, classScope, t1, t2, annual, idx + 1);
      }
    }
  });

  try {
    tx();
    const updated = db
      .prepare('SELECT * FROM subjects WHERE school_id = ? ORDER BY sort_order ASC, id ASC')
      .all(schoolId);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save subjects' });
  }
});

// ============================================================
// FEE PAYMENT & RECEIPTS (SCHOOL SCOPED)
// ============================================================

app.get('/api/fees', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  const query = `
    SELECT f.*, s.name as student_name, s.roll_no, s.class_name, s.student_code, s.father_name, s.phone
    FROM fees f
    JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
  `;
  if (user.role === 'student') {
    const rows = db
      .prepare(`${query} WHERE f.school_id = ? AND f.student_id = ? ORDER BY f.id DESC`)
      .all(schoolId, user.id);
    res.json(rows);
    return;
  }
  const rows = db.prepare(`${query} WHERE f.school_id = ? ORDER BY f.id DESC`).all(schoolId);
  res.json(rows);
});

app.post('/api/fees', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const studentId = Number(req.body?.student_id);
  const feeMonth = safeStr(req.body?.fee_month, 60);
  const tuitionFee = Math.max(0, Number(req.body?.tuition_fee) || 0);
  const admissionFee = Math.max(0, Number(req.body?.admission_fee) || 0);
  const examFee = Math.max(0, Number(req.body?.exam_fee) || 0);
  const bookFee = Math.max(0, Number(req.body?.book_fee) || 0);
  const otherFee = Math.max(0, Number(req.body?.other_fee) || 0);
  const discountAmount = Math.max(0, Number(req.body?.discount_amount) || 0);
  const discountNote = safeStr(req.body?.discount_note, 160);
  const paymentMode = safeStr(req.body?.payment_mode, 40) || 'Cash';
  const paymentDate = safeStr(req.body?.payment_date, 30) || new Date().toISOString().slice(0, 10);
  const transactionRef = safeStr(req.body?.transaction_ref, 80);
  const notes = safeStr(req.body?.notes, 200);

  if (!Number.isInteger(studentId) || studentId <= 0 || !feeMonth) {
    res.status(400).json({ error: 'Student and Fee Month are required.' });
    return;
  }

  const student = db
    .prepare('SELECT id, roll_no, class_name, fee_due FROM students WHERE id = ? AND school_id = ?')
    .get(studentId, schoolId) as { id: number; roll_no: string; class_name: string; fee_due: number } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student not found in this school.' });
    return;
  }

  const grossAmount = tuitionFee + admissionFee + examFee + bookFee + otherFee;
  if (grossAmount <= 0) {
    res.status(400).json({ error: 'Total fee amount must be greater than zero.' });
    return;
  }
  const safeDiscount = Math.min(grossAmount, discountAmount);
  const totalAmount = Math.max(0, grossAmount - safeDiscount);

  const deductDue = Boolean(req.body?.deduct_due);
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM fees WHERE school_id = ?')
    .get(schoolId) as { cnt: number };
  const seq = String(countRow.cnt + 1).padStart(4, '0');
  const classTag = student.class_name.replace(/\s+/g, '').toUpperCase().slice(0, 4);
  const rollTag = student.roll_no.replace(/\s+/g, '').padStart(2, '0');
  const receiptNo = safeStr(req.body?.receipt_no, 60) || `RCP-${classTag}-R${rollTag}-${seq}`;
  const now = new Date().toISOString();

  try {
    let insertedId: number | bigint = 0;
    const tx = db.transaction(() => {
      const result = db
        .prepare(`
          INSERT INTO fees (
            school_id, receipt_no, student_id, fee_month, tuition_fee, admission_fee,
            exam_fee, book_fee, other_fee, discount_amount, discount_note, total_amount, payment_mode,
            payment_date, transaction_ref, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          schoolId,
          receiptNo,
          studentId,
          feeMonth,
          tuitionFee,
          admissionFee,
          examFee,
          bookFee,
          otherFee,
          safeDiscount,
          discountNote,
          totalAmount,
          paymentMode,
          paymentDate,
          transactionRef,
          notes,
          now
        );
      insertedId = result.lastInsertRowid;

      if (deductDue && (student.fee_due || 0) > 0) {
        const nextDue = Math.max(0, (student.fee_due || 0) - grossAmount);
        db.prepare('UPDATE students SET fee_due = ? WHERE id = ? AND school_id = ?').run(
          nextDue,
          studentId,
          schoolId
        );
      }
    });
    tx();

    const created = db
      .prepare(`
        SELECT f.*, s.name as student_name, s.roll_no, s.class_name, s.student_code, s.father_name, s.phone, s.fee_due
        FROM fees f JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
        WHERE f.id = ? AND f.school_id = ?
      `)
      .get(insertedId, schoolId);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save fee receipt' });
  }
});

app.delete('/api/fees/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid receipt ID' });
    return;
  }
  db.prepare('DELETE FROM fees WHERE id = ? AND school_id = ?').run(id, schoolId);
  res.json({ success: true });
});

// ============================================================
// QR / UPI PAYMENT REQUESTS & VERIFICATION (SCHOOL SCOPED)
// ============================================================

app.get('/api/payment-requests', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  if (user.role === 'student') {
    const rows = db
      .prepare(`
        SELECT pr.*, s.name as student_name, s.roll_no, s.class_name, s.student_code
        FROM payment_requests pr
        JOIN students s ON s.id = pr.student_id AND s.school_id = pr.school_id
        WHERE pr.school_id = ? AND pr.student_id = ?
        ORDER BY pr.id DESC
      `)
      .all(schoolId, user.id);
    res.json(rows);
    return;
  }
  if (user.role === 'admin' || user.role === 'teacher') {
    const rows = db
      .prepare(`
        SELECT pr.*, s.name as student_name, s.roll_no, s.class_name, s.student_code, s.fee_due
        FROM payment_requests pr
        JOIN students s ON s.id = pr.student_id AND s.school_id = pr.school_id
        WHERE pr.school_id = ?
        ORDER BY CASE WHEN pr.status = 'pending' THEN 0 ELSE 1 END, pr.id DESC
      `)
      .all(schoolId);
    res.json(rows);
    return;
  }
  res.json([]);
});

app.post('/api/payment-requests', requireAuth, requireRole('student', 'admin'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  const studentId = user.role === 'student' ? user.id : Number(req.body?.student_id);
  const feeMonth = safeStr(req.body?.fee_month, 60);
  const amount = Math.round((Number(req.body?.amount) || 0) * 100) / 100;
  const rawTransactionRef = safeStr(req.body?.transaction_ref, 80);
  const payerNote = safeStr(req.body?.payer_note, 200);

  if (!Number.isInteger(studentId) || studentId <= 0 || !feeMonth || amount <= 0) {
    res.status(400).json({ error: 'Valid fee month and positive amount are required.' });
    return;
  }

  const ownedStudent = db
    .prepare('SELECT id FROM students WHERE id = ? AND school_id = ?')
    .get(studentId, schoolId);
  if (!ownedStudent) {
    res.status(404).json({ error: 'Student not found in this school.' });
    return;
  }

  const now = new Date().toISOString();
  const ymCompact = now.slice(0, 7).replace('-', '');
  const autoReceiptNo = `FEE-${ymCompact}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const finalRef = rawTransactionRef || autoReceiptNo;

  if (rawTransactionRef) {
    const dup = db
      .prepare("SELECT id FROM payment_requests WHERE school_id = ? AND LOWER(transaction_ref) = LOWER(?) AND status != 'rejected'")
      .get(schoolId, rawTransactionRef);
    if (dup) {
      res.status(409).json({ error: 'This Transaction ID / UTR has already been submitted.' });
      return;
    }
  }

  const settingsRow = getSchoolById(schoolId);

  const info = db
    .prepare(`
      INSERT INTO payment_requests (
        school_id, student_id, fee_month, amount, upi_id, transaction_ref, receipt_no, payer_note, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `)
    .run(schoolId, studentId, feeMonth, amount, settingsRow?.upi_id || '', finalRef, autoReceiptNo, payerNote, now);

  const created = db
    .prepare(`
      SELECT pr.*, s.name as student_name, s.roll_no, s.class_name, s.student_code
      FROM payment_requests pr
      JOIN students s ON s.id = pr.student_id AND s.school_id = pr.school_id
      WHERE pr.id = ? AND pr.school_id = ?
    `)
    .get(info.lastInsertRowid, schoolId);
  res.status(201).json(created);
});

app.post('/api/payment-requests/:id/approve', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid payment request ID' });
    return;
  }

  const pr = db
    .prepare('SELECT * FROM payment_requests WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as
    | {
        id: number;
        student_id: number;
        fee_month: string;
        amount: number;
        transaction_ref: string;
        payer_note: string;
        status: string;
      }
    | undefined;

  if (!pr) {
    res.status(404).json({ error: 'Payment request not found' });
    return;
  }
  if (pr.status !== 'pending') {
    res.status(400).json({ error: 'This payment request has already been processed.' });
    return;
  }

  const student = db
    .prepare('SELECT id, roll_no, class_name, fee_due FROM students WHERE id = ? AND school_id = ?')
    .get(pr.student_id, schoolId) as { id: number; roll_no: string; class_name: string; fee_due: number } | undefined;
  if (!student) {
    res.status(404).json({ error: 'Student not found' });
    return;
  }

  const now = new Date().toISOString();
  const paymentDate = now.slice(0, 10);
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM fees WHERE school_id = ?')
    .get(schoolId) as { cnt: number };
  const seq = String(countRow.cnt + 1).padStart(4, '0');
  const classTag = student.class_name.replace(/\s+/g, '').toUpperCase().slice(0, 4);
  const rollTag = student.roll_no.replace(/\s+/g, '').padStart(2, '0');
  const receiptNo = `RCP-${classTag}-R${rollTag}-${seq}`;

  let feeId: number | bigint = 0;
  const tx = db.transaction(() => {
    const feeRes = db
      .prepare(`
        INSERT INTO fees (
          school_id, receipt_no, student_id, fee_month, tuition_fee, admission_fee,
          exam_fee, book_fee, other_fee, total_amount, payment_mode,
          payment_date, transaction_ref, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, ?, 'UPI / QR', ?, ?, ?, ?)
      `)
      .run(
        schoolId,
        receiptNo,
        pr.student_id,
        pr.fee_month,
        pr.amount,
        pr.amount,
        paymentDate,
        pr.transaction_ref,
        pr.payer_note || `QR Payment Verified (UTR: ${pr.transaction_ref})`,
        now
      );
    feeId = feeRes.lastInsertRowid;

    if ((student.fee_due || 0) > 0) {
      const nextDue = Math.max(0, (student.fee_due || 0) - pr.amount);
      db.prepare('UPDATE students SET fee_due = ? WHERE id = ? AND school_id = ?').run(
        nextDue,
        pr.student_id,
        schoolId
      );
    }

    db.prepare(`
      UPDATE payment_requests
      SET status = 'approved', receipt_no = ?, reviewed_by = ?, reviewed_at = ?
      WHERE id = ? AND school_id = ?
    `).run(receiptNo, req.authUser!.name, now, id, schoolId);
  });

  tx();

  const updatedRequest = db
    .prepare(`
      SELECT pr.*, s.name as student_name, s.roll_no, s.class_name, s.student_code, s.fee_due
      FROM payment_requests pr JOIN students s ON s.id = pr.student_id AND s.school_id = pr.school_id
      WHERE pr.id = ? AND pr.school_id = ?
    `)
    .get(id, schoolId);
  const createdReceipt = db
    .prepare(`
      SELECT f.*, s.name as student_name, s.roll_no, s.class_name, s.student_code, s.father_name, s.phone, s.fee_due
      FROM fees f JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
      WHERE f.id = ? AND f.school_id = ?
    `)
    .get(feeId, schoolId);

  res.json({ request: updatedRequest, receipt: createdReceipt });
});

app.post('/api/payment-requests/:id/reject', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid payment request ID' });
    return;
  }
  const pr = db
    .prepare('SELECT id, status, payer_note FROM payment_requests WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as { id: number; status: string; payer_note: string } | undefined;
  if (!pr) {
    res.status(404).json({ error: 'Payment request not found' });
    return;
  }
  if (pr.status !== 'pending') {
    res.status(400).json({ error: 'This payment request has already been processed.' });
    return;
  }
  const reason = safeStr(req.body?.reason, 160);
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE payment_requests
    SET status = 'rejected', payer_note = ?, reviewed_by = ?, reviewed_at = ?
    WHERE id = ? AND school_id = ?
  `).run(reason || pr.payer_note, req.authUser!.name, now, id, schoolId);

  const updated = db
    .prepare(`
      SELECT pr.*, s.name as student_name, s.roll_no, s.class_name, s.student_code, s.fee_due
      FROM payment_requests pr JOIN students s ON s.id = pr.student_id AND s.school_id = pr.school_id
      WHERE pr.id = ? AND pr.school_id = ?
    `)
    .get(id, schoolId);
  res.json(updated);
});

// ============================================================
// MARKS ENTRY & MARKSHEET DATA (SCHOOL SCOPED)
// ============================================================

app.get('/api/marks/student/:studentId', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const studentId = Number(req.params.studentId);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    res.status(400).json({ error: 'Invalid student ID' });
    return;
  }

  const stu = db
    .prepare('SELECT id, fee_due, fee_due_note FROM students WHERE id = ? AND school_id = ?')
    .get(studentId, schoolId) as { id: number; fee_due: number; fee_due_note: string } | undefined;
  if (!stu) {
    res.status(404).json({ error: 'Student not found in this school.' });
    return;
  }

  if (req.authUser!.role === 'student') {
    if (req.authUser!.id !== studentId) {
      res.status(403).json({ error: 'Students can only view their own marksheet' });
      return;
    }
    if ((stu.fee_due ?? 0) > 0) {
      res.status(403).json({
        error: 'আপনার বেতন বকেয়া রয়েছে। বকেয়া পরিশোধ না করা পর্যন্ত রেজাল্ট দেখা যাবে না।',
        feeDuePending: true,
        fee_due: stu.fee_due,
        fee_due_note: stu.fee_due_note || '',
      });
      return;
    }
  }

  const rows = db
    .prepare(`
      SELECT m.*, sub.code as subject_code, sub.name as subject_name, sub.name_bn as subject_name_bn
      FROM marks m
      JOIN subjects sub ON sub.id = m.subject_id AND sub.school_id = m.school_id
      WHERE m.school_id = ? AND m.student_id = ?
      ORDER BY sub.sort_order ASC, sub.id ASC
    `)
    .all(schoolId, studentId);
  res.json(rows);
});

app.post('/api/marks/batch', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const studentId = Number(req.body?.student_id);
  const examTerm = safeStr(req.body?.exam_term, 30);
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

  if (!Number.isInteger(studentId) || studentId <= 0) {
    res.status(400).json({ error: 'Valid student is required' });
    return;
  }
  if (!['first_term', 'second_term', 'annual'].includes(examTerm)) {
    res.status(400).json({ error: 'Exam term must be first_term, second_term, or annual' });
    return;
  }

  const ownedStudent = db
    .prepare('SELECT id FROM students WHERE id = ? AND school_id = ?')
    .get(studentId, schoolId);
  if (!ownedStudent) {
    res.status(404).json({ error: 'Student not found in this school.' });
    return;
  }

  const ownedSubjects = new Set(
    (db.prepare('SELECT id FROM subjects WHERE school_id = ?').all(schoolId) as Array<{ id: number }>).map(
      (r) => r.id
    )
  );

  const defaultMax = examTerm === 'annual' ? 100 : 50;
  const now = new Date().toISOString();
  const updatedBy = req.authUser!.name;

  const upsert = db.prepare(`
    INSERT INTO marks (school_id, student_id, subject_id, exam_term, marks_obtained, max_marks, remarks, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, subject_id, exam_term) DO UPDATE SET
      marks_obtained = excluded.marks_obtained,
      max_marks = excluded.max_marks,
      remarks = excluded.remarks,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `);

  const tx = db.transaction(() => {
    for (const entry of entries) {
      const e = entry as Record<string, unknown>;
      const subjectId = Number(e.subject_id);
      if (!Number.isInteger(subjectId) || subjectId <= 0 || !ownedSubjects.has(subjectId)) continue;
      const maxMarks = Math.max(1, Math.min(200, Number(e.max_marks) || defaultMax));
      const obtained = Math.max(0, Math.min(maxMarks, Number(e.marks_obtained) || 0));
      const remarks = safeStr(e.remarks, 120);
      upsert.run(schoolId, studentId, subjectId, examTerm, obtained, maxMarks, remarks, updatedBy, now);
    }
  });

  tx();
  const updated = db
    .prepare('SELECT * FROM marks WHERE school_id = ? AND student_id = ?')
    .all(schoolId, studentId);
  res.json(updated);
});

app.delete('/api/marks/student/:studentId', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const studentId = Number(req.params.studentId);
  if (!Number.isInteger(studentId) || studentId <= 0) {
    res.status(400).json({ error: 'Invalid student ID.' });
    return;
  }
  const examTerm = safeStr(req.query.examTerm, 20);
  if (examTerm && ['first_term', 'second_term', 'annual'].includes(examTerm)) {
    const info = db
      .prepare('DELETE FROM marks WHERE school_id = ? AND student_id = ? AND exam_term = ?')
      .run(schoolId, studentId, examTerm);
    res.json({ success: true, deleted: info.changes });
    return;
  }
  const info = db
    .prepare('DELETE FROM marks WHERE school_id = ? AND student_id = ?')
    .run(schoolId, studentId);
  res.json({ success: true, deleted: info.changes });
});

// ============================================================
// CLASS ROUTINE (SCHOOL SCOPED)
// ============================================================

app.get('/api/routines', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.query.className, 40);
  if (className && className !== 'All') {
    const rows = db
      .prepare('SELECT * FROM routines WHERE school_id = ? AND class_name = ? ORDER BY day_name, period_no ASC')
      .all(schoolId, className);
    res.json(rows);
    return;
  }
  const rows = db
    .prepare('SELECT * FROM routines WHERE school_id = ? ORDER BY class_name, day_name, period_no ASC')
    .all(schoolId);
  res.json(rows);
});

app.put('/api/routines/batch', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.body?.class_name, 40);
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!className) {
    res.status(400).json({ error: 'Class name is required' });
    return;
  }

  const upsert = db.prepare(`
    INSERT INTO routines (school_id, class_name, day_name, period_no, time_slot, subject_name, teacher_name)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(school_id, class_name, day_name, period_no) DO UPDATE SET
      time_slot = excluded.time_slot,
      subject_name = excluded.subject_name,
      teacher_name = excluded.teacher_name
  `);

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM routines WHERE school_id = ? AND class_name = ?').run(schoolId, className);
    for (const item of items) {
      const r = item as Record<string, unknown>;
      const dayName = safeStr(r.day_name, 30);
      const periodNo = Number(r.period_no);
      const timeSlot = safeStr(r.time_slot, 40);
      const subjectName = safeStr(r.subject_name, 100);
      const teacherName = safeStr(r.teacher_name, 120);
      if (!dayName || !Number.isInteger(periodNo) || periodNo <= 0 || !subjectName) continue;
      upsert.run(schoolId, className, dayName, periodNo, timeSlot, subjectName, teacherName);
    }
  });

  tx();
  const rows = db
    .prepare('SELECT * FROM routines WHERE school_id = ? AND class_name = ? ORDER BY day_name, period_no ASC')
    .all(schoolId, className);
  res.json(rows);
});

app.delete('/api/routines/:className', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(decodeURIComponent(String(req.params.className || '')), 40);
  if (!className) {
    res.status(400).json({ error: 'Class name is required' });
    return;
  }
  const info =
    className === 'All'
      ? db.prepare('DELETE FROM routines WHERE school_id = ?').run(schoolId)
      : db.prepare('DELETE FROM routines WHERE school_id = ? AND class_name = ?').run(schoolId, className);
  res.json({ success: true, deleted: info.changes, className });
});

// ============================================================
// ADMIT CARD & EXAM PROGRAMME SCHEDULE (SCHOOL SCOPED)
// ============================================================

app.get('/api/admit-schedule', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  if (req.authUser!.role === 'student') {
    const stu = db
      .prepare('SELECT fee_due, fee_due_note FROM students WHERE id = ? AND school_id = ?')
      .get(req.authUser!.id, schoolId) as { fee_due: number; fee_due_note: string } | undefined;
    if ((stu?.fee_due ?? 0) > 0) {
      res.status(403).json({
        error: 'আপনার বেতন বকেয়া রয়েছে। বকেয়া পরিশোধ না করা পর্যন্ত অ্যাডমিট কার্ড দেখা যাবে না।',
        feeDuePending: true,
        fee_due: stu!.fee_due,
        fee_due_note: stu!.fee_due_note || '',
      });
      return;
    }
  }
  const className = safeStr(req.query.className, 40) || 'Class 2';
  const examTerm = safeStr(req.query.examTerm, 30) || 'annual';
  const row = db
    .prepare('SELECT * FROM exam_schedules WHERE school_id = ? AND class_name = ? AND exam_term = ?')
    .get(schoolId, className, examTerm) as
    | {
        id: number;
        class_name: string;
        exam_term: string;
        exam_title: string;
        section_name: string;
        room_no: string;
        result_date: string;
        exam_center: string;
        reporting_time: string;
        instructions: string;
        rows_json: string;
      }
    | undefined;

  if (!row) {
    res.json(null);
    return;
  }

  let parsedRows: Array<{ date: string; day: string; time: string; subject: string }> = [];
  try {
    parsedRows = JSON.parse(row.rows_json);
  } catch {
    parsedRows = [];
  }

  res.json({ ...row, rows: parsedRows });
});

app.put('/api/admit-schedule', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.body?.class_name, 40);
  const examTerm = safeStr(req.body?.exam_term, 30);
  const examTitle = safeStr(req.body?.exam_title, 160);
  const sectionName = safeStr(req.body?.section_name, 20) || 'A';
  const roomNo = safeStr(req.body?.room_no, 20) || '01';
  const resultDate = safeStr(req.body?.result_date, 40);
  const examCenter = safeStr(req.body?.exam_center, 160);
  const reportingTime = safeStr(req.body?.reporting_time, 60);
  const instructions = safeStr(req.body?.instructions, 600);
  const rowsInput = Array.isArray(req.body?.rows) ? req.body.rows : [];

  if (!className || !['first_term', 'second_term', 'annual'].includes(examTerm) || !examTitle) {
    res.status(400).json({ error: 'Class, exam term, and exam title are required' });
    return;
  }

  const sanitizedRows = rowsInput.slice(0, 20).map((r: Record<string, unknown>) => ({
    date: safeStr(r?.date, 30),
    day: safeStr(r?.day, 30),
    time: safeStr(r?.time, 40),
    subject: safeStr(r?.subject, 100),
  }));

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO exam_schedules (
      school_id, class_name, exam_term, exam_title, section_name, room_no, result_date,
      exam_center, reporting_time, instructions, rows_json, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(school_id, class_name, exam_term) DO UPDATE SET
      exam_title = excluded.exam_title,
      section_name = excluded.section_name,
      room_no = excluded.room_no,
      result_date = excluded.result_date,
      exam_center = excluded.exam_center,
      reporting_time = excluded.reporting_time,
      instructions = excluded.instructions,
      rows_json = excluded.rows_json,
      updated_at = excluded.updated_at
  `).run(
    schoolId,
    className,
    examTerm,
    examTitle,
    sectionName,
    roomNo,
    resultDate,
    examCenter,
    reportingTime,
    instructions,
    JSON.stringify(sanitizedRows),
    now
  );

  res.json({
    class_name: className,
    exam_term: examTerm,
    exam_title: examTitle,
    section_name: sectionName,
    room_no: roomNo,
    result_date: resultDate,
    exam_center: examCenter,
    reporting_time: reportingTime,
    instructions,
    rows: sanitizedRows,
  });
});

app.delete('/api/admit-schedule', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.query.className, 40);
  const examTerm = safeStr(req.query.examTerm, 20);
  if (className && examTerm && ['first_term', 'second_term', 'annual'].includes(examTerm)) {
    const info = db
      .prepare('DELETE FROM exam_schedules WHERE school_id = ? AND class_name = ? AND exam_term = ?')
      .run(schoolId, className, examTerm);
    res.json({ success: true, deleted: info.changes });
    return;
  }
  if (className) {
    const info = db
      .prepare('DELETE FROM exam_schedules WHERE school_id = ? AND class_name = ?')
      .run(schoolId, className);
    res.json({ success: true, deleted: info.changes });
    return;
  }
  const info = db.prepare('DELETE FROM exam_schedules WHERE school_id = ?').run(schoolId);
  res.json({ success: true, deleted: info.changes });
});

// ============================================================
// ATTENDANCE MANAGEMENT (SCHOOL SCOPED)
// ============================================================

app.get('/api/attendance', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.query.className, 40);
  const attDate = safeStr(req.query.date, 20) || new Date().toISOString().slice(0, 10);

  if (className && className !== 'All') {
    const rows = db
      .prepare('SELECT * FROM attendance WHERE school_id = ? AND class_name = ? AND att_date = ?')
      .all(schoolId, className, attDate);
    res.json(rows);
    return;
  }

  const rows = db
    .prepare('SELECT * FROM attendance WHERE school_id = ? AND att_date = ?')
    .all(schoolId, attDate);
  res.json(rows);
});

app.get('/api/attendance/monthly', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.query.className, 40);
  const month = safeStr(req.query.month, 10) || new Date().toISOString().slice(0, 7);

  const likePattern = `${month}%`;
  const query =
    className && className !== 'All'
      ? `
        SELECT
          s.id as student_id,
          s.student_code,
          s.roll_no,
          s.name,
          s.class_name,
          COALESCE(SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END), 0) as present_days,
          COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) as absent_days,
          COALESCE(SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END), 0) as late_days,
          COUNT(a.id) as total_marked
        FROM students s
        LEFT JOIN attendance a ON a.student_id = s.id AND a.school_id = s.school_id AND a.att_date LIKE ?
        WHERE s.school_id = ? AND s.class_name = ?
        GROUP BY s.id
        ORDER BY CAST(s.roll_no AS INTEGER), s.roll_no, s.name
      `
      : `
        SELECT
          s.id as student_id,
          s.student_code,
          s.roll_no,
          s.name,
          s.class_name,
          COALESCE(SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END), 0) as present_days,
          COALESCE(SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END), 0) as absent_days,
          COALESCE(SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END), 0) as late_days,
          COUNT(a.id) as total_marked
        FROM students s
        LEFT JOIN attendance a ON a.student_id = s.id AND a.school_id = s.school_id AND a.att_date LIKE ?
        WHERE s.school_id = ?
        GROUP BY s.id
        ORDER BY s.class_name, CAST(s.roll_no AS INTEGER), s.roll_no, s.name
      `;

  const rows =
    className && className !== 'All'
      ? db.prepare(query).all(likePattern, schoolId, className)
      : db.prepare(query).all(likePattern, schoolId);

  res.json(rows);
});

app.put('/api/attendance/batch', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.body?.class_name, 40);
  const attDate = safeStr(req.body?.att_date, 20) || new Date().toISOString().slice(0, 10);
  const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];

  if (!className || entries.length === 0) {
    res.status(400).json({ error: 'Class and attendance entries are required.' });
    return;
  }

  const ownedStudents = new Set(
    (db.prepare('SELECT id FROM students WHERE school_id = ?').all(schoolId) as Array<{ id: number }>).map(
      (r) => r.id
    )
  );

  const now = new Date().toISOString();
  const markedBy = req.authUser!.name;
  const upsert = db.prepare(`
    INSERT INTO attendance (school_id, student_id, class_name, att_date, status, note, marked_by, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(student_id, att_date) DO UPDATE SET
      class_name = excluded.class_name,
      status = excluded.status,
      note = excluded.note,
      marked_by = excluded.marked_by,
      updated_at = excluded.updated_at
  `);

  const tx = db.transaction(() => {
    for (const item of entries as Array<Record<string, unknown>>) {
      const studentId = Number(item.student_id);
      if (!Number.isInteger(studentId) || studentId <= 0 || !ownedStudents.has(studentId)) continue;
      const statusRaw = safeStr(item.status, 20);
      const status = ['present', 'absent', 'late'].includes(statusRaw) ? statusRaw : 'present';
      const note = safeStr(item.note, 120);
      upsert.run(schoolId, studentId, className, attDate, status, note, markedBy, now);
    }
  });
  tx();

  const saved = db
    .prepare('SELECT * FROM attendance WHERE school_id = ? AND class_name = ? AND att_date = ?')
    .all(schoolId, className, attDate);
  res.json(saved);
});

app.delete('/api/attendance', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.query.className, 40);
  const attDate = safeStr(req.query.date, 20);
  if (!className || !attDate) {
    res.status(400).json({ error: 'className and date are required.' });
    return;
  }
  const info = db
    .prepare('DELETE FROM attendance WHERE school_id = ? AND class_name = ? AND att_date = ?')
    .run(schoolId, className, attDate);
  res.json({ success: true, deleted: info.changes });
});

// ============================================================
// NOTICE BOARD & CIRCULARS (SCHOOL SCOPED)
// ============================================================

app.get('/api/notices', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const role = req.authUser!.role;
  if (role === 'admin') {
    const rows = db
      .prepare('SELECT * FROM notices WHERE school_id = ? ORDER BY notice_date DESC, id DESC')
      .all(schoolId);
    res.json(rows);
    return;
  }
  const audience = role === 'teacher' ? 'teachers' : 'students';
  const rows = db
    .prepare("SELECT * FROM notices WHERE school_id = ? AND audience IN ('all', ?) ORDER BY notice_date DESC, id DESC")
    .all(schoolId, audience);
  res.json(rows);
});

app.post('/api/notices', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const title = safeStr(req.body?.title, 180);
  const body = safeStr(req.body?.body, 2500);
  const categoryRaw = safeStr(req.body?.category, 20);
  const audienceRaw = safeStr(req.body?.audience, 20);
  const noticeDate = safeStr(req.body?.notice_date, 20) || new Date().toISOString().slice(0, 10);

  if (!title || !body) {
    res.status(400).json({ error: 'Notice title and message body are required.' });
    return;
  }

  const category = ['general', 'exam', 'holiday', 'urgent'].includes(categoryRaw) ? categoryRaw : 'general';
  const audience = ['all', 'teachers', 'students'].includes(audienceRaw) ? audienceRaw : 'all';
  const now = new Date().toISOString();

  const info = db
    .prepare(`
      INSERT INTO notices (school_id, title, body, category, audience, notice_date, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(schoolId, title, body, category, audience, noticeDate, req.authUser!.name, now);

  const created = db
    .prepare('SELECT * FROM notices WHERE id = ? AND school_id = ?')
    .get(info.lastInsertRowid, schoolId);
  res.status(201).json(created);
});

app.delete('/api/notices/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid notice ID' });
    return;
  }
  db.prepare('DELETE FROM notices WHERE id = ? AND school_id = ?').run(id, schoolId);
  res.json({ success: true });
});

// ============================================================
// DATABASE MANAGEMENT (EXPORT / IMPORT SNAPSHOT, SCHOOL SCOPED)
// ============================================================

app.get('/api/database/summary', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const tables = [
    { key: 'schools', label: 'school_settings' },
    { key: 'students', label: 'students' },
    { key: 'teachers', label: 'teachers' },
    { key: 'subjects', label: 'subjects' },
    { key: 'marks', label: 'marks' },
    { key: 'fees', label: 'fees' },
    { key: 'payment_requests', label: 'payment_requests' },
    { key: 'routines', label: 'routines' },
    { key: 'exam_schedules', label: 'exam_schedules' },
    { key: 'attendance', label: 'attendance' },
    { key: 'notices', label: 'notices' },
  ];
  const summary = tables.map(({ key, label }) => {
    const row = db
      .prepare(`SELECT COUNT(*) as count FROM ${key} WHERE school_id = ?`)
      .get(schoolId) as { count: number };
    return { table: label, count: row.count };
  });
  res.json({ tables: summary });
});

app.get('/api/database/export', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const snapshot = {
    exportedAt: new Date().toISOString(),
    school_id: schoolId,
    school_settings: db.prepare('SELECT * FROM schools WHERE school_id = ?').all(schoolId),
    students: db.prepare(`SELECT ${STUDENT_PUBLIC_COLUMNS} FROM students WHERE school_id = ?`).all(schoolId),
    teachers: db.prepare(`SELECT ${TEACHER_PUBLIC_COLUMNS} FROM teachers WHERE school_id = ?`).all(schoolId),
    subjects: db.prepare('SELECT * FROM subjects WHERE school_id = ?').all(schoolId),
    marks: db.prepare('SELECT * FROM marks WHERE school_id = ?').all(schoolId),
    fees: db.prepare('SELECT * FROM fees WHERE school_id = ?').all(schoolId),
    payment_requests: db.prepare('SELECT * FROM payment_requests WHERE school_id = ?').all(schoolId),
    routines: db.prepare('SELECT * FROM routines WHERE school_id = ?').all(schoolId),
    exam_schedules: db.prepare('SELECT * FROM exam_schedules WHERE school_id = ?').all(schoolId),
    attendance: db.prepare('SELECT * FROM attendance WHERE school_id = ?').all(schoolId),
    notices: db.prepare('SELECT * FROM notices WHERE school_id = ?').all(schoolId),
  };
  res.json(snapshot);
});

app.post('/api/database/import', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const snapshot = req.body;
  if (!snapshot || typeof snapshot !== 'object') {
    res.status(400).json({ error: 'Invalid database backup JSON' });
    return;
  }

  try {
    const tx = db.transaction(() => {
      if (Array.isArray(snapshot.school_settings) && snapshot.school_settings.length > 0) {
        const s = snapshot.school_settings[0] as Record<string, unknown>;
        db.prepare(`
          UPDATE schools
          SET school_name = ?, address = ?, phone = ?, email = ?, logo_url = ?, academic_session = ?, principal_name = ?,
              registration_no = ?, headmaster_signature_url = ?, upi_id = ?, upi_payee_name = ?, payment_qr_url = ?, updated_at = ?
          WHERE school_id = ?
        `).run(
          safeStr(s.school_name, 160),
          safeStr(s.address, 250),
          safeStr(s.phone, 60),
          safeStr(s.email, 120),
          safeImageDataOrUrl(s.logo_url),
          safeStr(s.academic_session, 40),
          safeStr(s.principal_name, 120),
          safeStr(s.registration_no, 80),
          safeImageDataOrUrl(s.headmaster_signature_url),
          safeStr(s.upi_id, 120),
          safeStr(s.upi_payee_name, 120),
          safeImageDataOrUrl(s.payment_qr_url),
          new Date().toISOString(),
          schoolId
        );
      }

      if (Array.isArray(snapshot.subjects)) {
        if (snapshot.subjects.length > 500) {
          throw new Error('Too many subjects in backup file (maximum 500).');
        }
        db.prepare('DELETE FROM subjects WHERE school_id = ?').run(schoolId);
        const insSub = db.prepare(`
          INSERT INTO subjects (school_id, code, name, name_bn, class_scope, full_marks_t1, full_marks_t2, full_marks_annual, sort_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        const clampMarks = (v: unknown, fallback: number) =>
          Math.max(1, Math.min(200, Number(v) || fallback));
        for (const sub of snapshot.subjects as Array<Record<string, unknown>>) {
          insSub.run(
            schoolId,
            safeStr(sub.code, 30),
            safeStr(sub.name, 100),
            safeStr(sub.name_bn, 100),
            safeStr(sub.class_scope, 250) || 'All Classes',
            clampMarks(sub.full_marks_t1, 50),
            clampMarks(sub.full_marks_t2, 50),
            clampMarks(sub.full_marks_annual, 100),
            Math.max(0, Math.min(10000, Number(sub.sort_order) || 0))
          );
        }
      }
    });
    tx();
    if (schoolId === DEFAULT_SCHOOL_ID && Array.isArray(snapshot.school_settings) && snapshot.school_settings.length > 0) {
      const importedLogo = safeImageDataOrUrl((snapshot.school_settings[0] as Record<string, unknown>).logo_url);
      if (importedLogo) syncPwaIconsFromLogo(importedLogo);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Restore failed' });
  }
});

// ============================================================
// CLOUD DATABASE EXPORT / RESTORE (FIREBASE FIRESTORE SYNC)
// Strips base64 images & credentials so Firestore documents stay
// compact (<1MB) and safe; preserves local photos/passwords on restore.
// ============================================================

function stripDataImageForCloud(val: unknown): string {
  const s = typeof val === 'string' ? val.trim() : '';
  if (!s || s.startsWith('data:')) return '';
  return s.slice(0, 300);
}

app.get('/api/cloud/export', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const schoolRow = db.prepare('SELECT * FROM schools WHERE school_id = ?').get(schoolId) as
    | Record<string, unknown>
    | undefined;

  const school_settings = schoolRow
    ? [
        {
          school_id: schoolId,
          school_name: String(schoolRow.school_name || ''),
          address: String(schoolRow.address || ''),
          phone: String(schoolRow.phone || ''),
          email: String(schoolRow.email || ''),
          logo_url: stripDataImageForCloud(schoolRow.logo_url),
          academic_session: String(schoolRow.academic_session || ''),
          principal_name: String(schoolRow.principal_name || ''),
          registration_no: String(schoolRow.registration_no || ''),
          headmaster_signature_url: stripDataImageForCloud(schoolRow.headmaster_signature_url),
          upi_id: String(schoolRow.upi_id || ''),
          upi_payee_name: String(schoolRow.upi_payee_name || ''),
          payment_qr_url: stripDataImageForCloud(schoolRow.payment_qr_url),
          admission_fee_amount: Number(schoolRow.admission_fee_amount) || 0,
          admission_fee_note: String(schoolRow.admission_fee_note || ''),
          online_admission_enabled: Number(schoolRow.online_admission_enabled) === 0 ? 0 : 1,
          online_admission_closed_note: String(schoolRow.online_admission_closed_note || ''),
          design_config_json: String(schoolRow.design_config_json || '{}'),
        },
      ]
    : [];

  const students = (
    db
      .prepare(
        `SELECT student_code, roll_no, name, dob, class_name, COALESCE(NULLIF(section, ''), 'A') as section,
                father_name, mother_name, father_occupation, phone, email, aadhaar_no, blood_group,
                address, photo_url, fee_due, fee_due_note, admission_date, created_at
         FROM students WHERE school_id = ? ORDER BY id ASC`
      )
      .all(schoolId) as Array<Record<string, unknown>>
  ).map((s) => ({ ...s, photo_url: stripDataImageForCloud(s.photo_url) }));

  const teachers = (
    db
      .prepare(
        `SELECT teacher_code, name, phone, email, address, qualification, studied_subject,
                highest_education, experience, designation, joining_date, salary, photo_url, created_at
         FROM teachers WHERE school_id = ? ORDER BY id ASC`
      )
      .all(schoolId) as Array<Record<string, unknown>>
  ).map((tr) => ({ ...tr, photo_url: stripDataImageForCloud(tr.photo_url) }));

  const class_sections = db
    .prepare(
      `SELECT cs.class_name, cs.section_name, cs.room_no, cs.updated_at,
              COALESCE(t.teacher_code, '') as class_teacher_code
       FROM class_sections cs
       LEFT JOIN teachers t ON t.id = cs.class_teacher_id AND t.school_id = cs.school_id
       WHERE cs.school_id = ?
       ORDER BY cs.class_name, cs.section_name ASC`
    )
    .all(schoolId);

  const subjects = db
    .prepare(
      `SELECT code, name, name_bn, class_scope, full_marks_t1, full_marks_t2, full_marks_annual, sort_order
       FROM subjects WHERE school_id = ? ORDER BY sort_order, id ASC`
    )
    .all(schoolId);

  const marks = db
    .prepare(
      `SELECT s.student_code, sub.code as subject_code, m.exam_term, m.marks_obtained,
              m.max_marks, m.remarks, m.updated_by, m.updated_at
       FROM marks m
       JOIN students s ON s.id = m.student_id AND s.school_id = m.school_id
       JOIN subjects sub ON sub.id = m.subject_id AND sub.school_id = m.school_id
       WHERE m.school_id = ?`
    )
    .all(schoolId);

  const fees = db
    .prepare(
      `SELECT f.receipt_no, s.student_code, f.fee_month, f.tuition_fee, f.admission_fee,
              f.exam_fee, f.book_fee, f.other_fee, f.total_amount, f.payment_mode,
              f.payment_date, f.transaction_ref, f.notes, f.created_at
       FROM fees f
       JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
       WHERE f.school_id = ?`
    )
    .all(schoolId);

  const payment_requests = db
    .prepare(
      `SELECT s.student_code, pr.fee_month, pr.amount, pr.upi_id, pr.transaction_ref,
              pr.payer_note, pr.status, pr.receipt_no, pr.reviewed_by, pr.reviewed_at, pr.created_at
       FROM payment_requests pr
       JOIN students s ON s.id = pr.student_id AND s.school_id = pr.school_id
       WHERE pr.school_id = ?`
    )
    .all(schoolId);

  const routines = db
    .prepare(
      `SELECT class_name, day_name, period_no, time_slot, subject_name, teacher_name
       FROM routines WHERE school_id = ?`
    )
    .all(schoolId);

  const exam_schedules = db
    .prepare(
      `SELECT class_name, exam_term, exam_title, section_name, room_no, result_date,
              exam_center, reporting_time, instructions, rows_json, updated_at
       FROM exam_schedules WHERE school_id = ?`
    )
    .all(schoolId);

  const attendance = db
    .prepare(
      `SELECT s.student_code, a.class_name, a.att_date, a.status, a.note, a.marked_by, a.updated_at
       FROM attendance a
       JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
       WHERE a.school_id = ?`
    )
    .all(schoolId);

  const teacher_attendance = db
    .prepare(
      `SELECT t.teacher_code, ta.att_date, ta.status, ta.note, ta.marked_by, ta.updated_at
       FROM teacher_attendance ta
       JOIN teachers t ON t.id = ta.teacher_id AND t.school_id = ta.school_id
       WHERE ta.school_id = ?`
    )
    .all(schoolId);

  const homework = db
    .prepare(
      `SELECT class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at
       FROM homework WHERE school_id = ?`
    )
    .all(schoolId);

  const leave_requests = db
    .prepare(
      `SELECT applicant_role, applicant_code, applicant_name, class_name, leave_type,
              from_date, to_date, reason, status, admin_note, reviewed_by, reviewed_at, created_at
       FROM leave_requests WHERE school_id = ?`
    )
    .all(schoolId);

  const accounts_ledger = db
    .prepare(
      `SELECT entry_type, category, title, amount, entry_date, payment_mode, reference_no, notes, created_by, created_at
       FROM accounts_ledger WHERE school_id = ?`
    )
    .all(schoolId);

  const teacher_payroll = db
    .prepare(
      `SELECT t.teacher_code, p.salary_month, p.base_salary, p.bonus, p.deduction, p.net_salary,
              p.status, p.payment_mode, p.payment_date, p.reference_no, p.notes, p.paid_by, p.created_at
       FROM teacher_payroll p
       JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
       WHERE p.school_id = ?`
    )
    .all(schoolId);

  const notices = db
    .prepare(
      `SELECT title, body, category, audience, notice_date, created_by, created_at
       FROM notices WHERE school_id = ?`
    )
    .all(schoolId);

  res.json({
    exportedAt: new Date().toISOString(),
    school_id: schoolId,
    school_name: String(schoolRow?.school_name || ''),
    academic_session: String(schoolRow?.academic_session || ''),
    tables: {
      school_settings,
      students,
      teachers,
      class_sections,
      subjects,
      marks,
      fees,
      payment_requests,
      routines,
      exam_schedules,
      attendance,
      teacher_attendance,
      homework,
      leave_requests,
      accounts_ledger,
      teacher_payroll,
      notices,
    },
  });
});

app.post('/api/cloud/restore', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const tables = req.body?.tables;
  if (!tables || typeof tables !== 'object') {
    res.status(400).json({ error: 'Invalid cloud snapshot payload.' });
    return;
  }

  const now = new Date().toISOString();
  const list = (key: string): Array<Record<string, unknown>> =>
    Array.isArray(tables[key]) ? (tables[key] as Array<Record<string, unknown>>) : [];

  try {
    const restoredCounts: Record<string, number> = {};
    const tx = db.transaction(() => {
      // 1. School settings (preserve local data-URL logo/signature/QR if cloud copy is blank)
      const settingsRows = list('school_settings');
      if (settingsRows.length > 0) {
        const s = settingsRows[0];
        const existingSchool = db.prepare('SELECT * FROM schools WHERE school_id = ?').get(schoolId) as
          | Record<string, unknown>
          | undefined;
        db.prepare(`
          UPDATE schools
          SET school_name = ?, address = ?, phone = ?, email = ?, logo_url = ?, academic_session = ?,
              principal_name = ?, registration_no = ?, headmaster_signature_url = ?, upi_id = ?,
              upi_payee_name = ?, payment_qr_url = ?, admission_fee_amount = ?, admission_fee_note = ?,
              online_admission_enabled = ?, online_admission_closed_note = ?, design_config_json = ?, updated_at = ?
          WHERE school_id = ?
        `).run(
          safeStr(s.school_name, 160),
          safeStr(s.address, 250),
          safeStr(s.phone, 60),
          safeStr(s.email, 120),
          safeStr(s.logo_url, 300) || String(existingSchool?.logo_url || ''),
          safeStr(s.academic_session, 40),
          safeStr(s.principal_name, 120),
          safeStr(s.registration_no, 80),
          safeStr(s.headmaster_signature_url, 300) || String(existingSchool?.headmaster_signature_url || ''),
          safeStr(s.upi_id, 120),
          safeStr(s.upi_payee_name, 120),
          safeStr(s.payment_qr_url, 300) || String(existingSchool?.payment_qr_url || ''),
          Math.max(0, Number(s.admission_fee_amount) || 0),
          safeStr(s.admission_fee_note, 300),
          Number(s.online_admission_enabled) === 0 ? 0 : 1,
          safeStr(s.online_admission_closed_note, 300),
          safeStr(s.design_config_json, 20000) || String(existingSchool?.design_config_json || '{}'),
          now,
          schoolId
        );
        restoredCounts.school_settings = 1;
      }

      // Preserve existing local photos & password hashes by natural code
      const existingStudents = new Map<string, { photo_url: string; password_hash: string }>();
      for (const row of db
        .prepare('SELECT student_code, photo_url, password_hash FROM students WHERE school_id = ?')
        .all(schoolId) as Array<{ student_code: string; photo_url: string; password_hash: string }>) {
        existingStudents.set(row.student_code, row);
      }
      const existingTeachers = new Map<string, { photo_url: string; password_hash: string }>();
      for (const row of db
        .prepare('SELECT teacher_code, photo_url, password_hash FROM teachers WHERE school_id = ?')
        .all(schoolId) as Array<{ teacher_code: string; photo_url: string; password_hash: string }>) {
        existingTeachers.set(row.teacher_code, row);
      }

      // 2. Teachers (upsert by school_id, teacher_code)
      const teacherRows = list('teachers');
      if (teacherRows.length > 0) {
        const upTeacher = db.prepare(`
          INSERT INTO teachers (
            school_id, teacher_code, name, phone, email, address, qualification, studied_subject,
            highest_education, experience, designation, joining_date, salary, photo_url, password_hash, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, teacher_code) DO UPDATE SET
            name = excluded.name,
            phone = excluded.phone,
            email = excluded.email,
            address = excluded.address,
            qualification = excluded.qualification,
            studied_subject = excluded.studied_subject,
            highest_education = excluded.highest_education,
            experience = excluded.experience,
            designation = excluded.designation,
            joining_date = excluded.joining_date,
            salary = excluded.salary,
            photo_url = CASE WHEN excluded.photo_url != '' THEN excluded.photo_url ELSE teachers.photo_url END
        `);
        for (const tr of teacherRows) {
          const code = safeStr(tr.teacher_code, 40);
          if (!code) continue;
          const prev = existingTeachers.get(code);
          upTeacher.run(
            schoolId,
            code,
            safeStr(tr.name, 140),
            safeStr(tr.phone, 40),
            safeStr(tr.email, 120),
            safeStr(tr.address, 300),
            safeStr(tr.qualification, 140),
            safeStr(tr.studied_subject, 140),
            safeStr(tr.highest_education, 140),
            safeStr(tr.experience, 100),
            safeStr(tr.designation, 100) || 'Assistant Teacher',
            safeStr(tr.joining_date, 30),
            safeStr(tr.salary, 40),
            safeStr(tr.photo_url, 300) || prev?.photo_url || '',
            prev?.password_hash || '',
            safeStr(tr.created_at, 40) || now
          );
        }
        restoredCounts.teachers = teacherRows.length;
      }

      // 3. Students (upsert by school_id, student_code)
      const studentRows = list('students');
      if (studentRows.length > 0) {
        const upStu = db.prepare(`
          INSERT INTO students (
            school_id, student_code, roll_no, name, dob, class_name, section, father_name, mother_name,
            father_occupation, phone, email, aadhaar_no, blood_group, address, photo_url,
            password_hash, fee_due, fee_due_note, admission_date, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, student_code) DO UPDATE SET
            roll_no = excluded.roll_no,
            name = excluded.name,
            dob = excluded.dob,
            class_name = excluded.class_name,
            section = excluded.section,
            father_name = excluded.father_name,
            mother_name = excluded.mother_name,
            father_occupation = excluded.father_occupation,
            phone = excluded.phone,
            email = excluded.email,
            aadhaar_no = excluded.aadhaar_no,
            blood_group = excluded.blood_group,
            address = excluded.address,
            fee_due = excluded.fee_due,
            fee_due_note = excluded.fee_due_note,
            admission_date = excluded.admission_date,
            photo_url = CASE WHEN excluded.photo_url != '' THEN excluded.photo_url ELSE students.photo_url END
        `);
        for (const s of studentRows) {
          const code = safeStr(s.student_code, 40);
          if (!code) continue;
          const prev = existingStudents.get(code);
          upStu.run(
            schoolId,
            code,
            safeStr(s.roll_no, 30),
            safeStr(s.name, 140),
            safeStr(s.dob, 30),
            safeStr(s.class_name, 40),
            safeStr(s.section, 10).toUpperCase() || 'A',
            safeStr(s.father_name, 140),
            safeStr(s.mother_name, 140),
            safeStr(s.father_occupation, 120),
            safeStr(s.phone, 40),
            safeStr(s.email, 120),
            safeStr(s.aadhaar_no, 30),
            safeStr(s.blood_group, 15),
            safeStr(s.address, 300),
            safeStr(s.photo_url, 300) || prev?.photo_url || '',
            prev?.password_hash || '',
            Math.max(0, Number(s.fee_due) || 0),
            safeStr(s.fee_due_note, 200),
            safeStr(s.admission_date, 30),
            safeStr(s.created_at, 40) || now
          );
        }
        restoredCounts.students = studentRows.length;
      }

      // 4. Subjects (upsert by school_id, code)
      const subjectRows = list('subjects');
      if (subjectRows.length > 0) {
        const upSub = db.prepare(`
          INSERT INTO subjects (school_id, code, name, name_bn, class_scope, full_marks_t1, full_marks_t2, full_marks_annual, sort_order)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, code) DO UPDATE SET
            name = excluded.name,
            name_bn = excluded.name_bn,
            class_scope = excluded.class_scope,
            full_marks_t1 = excluded.full_marks_t1,
            full_marks_t2 = excluded.full_marks_t2,
            full_marks_annual = excluded.full_marks_annual,
            sort_order = excluded.sort_order
        `);
        for (const sub of subjectRows) {
          const code = safeStr(sub.code, 30);
          if (!code) continue;
          upSub.run(
            schoolId,
            code,
            safeStr(sub.name, 100),
            safeStr(sub.name_bn, 100),
            safeStr(sub.class_scope, 250) || 'All Classes',
            Math.max(1, Math.min(200, Number(sub.full_marks_t1) || 50)),
            Math.max(1, Math.min(200, Number(sub.full_marks_t2) || 50)),
            Math.max(1, Math.min(200, Number(sub.full_marks_annual) || 100)),
            Math.max(0, Math.min(10000, Number(sub.sort_order) || 0))
          );
        }
        restoredCounts.subjects = subjectRows.length;
      }

      // Lookup maps for foreign keys
      const stuIdByCode = new Map<string, number>();
      for (const r of db.prepare('SELECT id, student_code FROM students WHERE school_id = ?').all(schoolId) as Array<{ id: number; student_code: string }>) {
        stuIdByCode.set(r.student_code, r.id);
      }
      const tchIdByCode = new Map<string, number>();
      for (const r of db.prepare('SELECT id, teacher_code FROM teachers WHERE school_id = ?').all(schoolId) as Array<{ id: number; teacher_code: string }>) {
        tchIdByCode.set(r.teacher_code, r.id);
      }
      const subIdByCode = new Map<string, number>();
      for (const r of db.prepare('SELECT id, code FROM subjects WHERE school_id = ?').all(schoolId) as Array<{ id: number; code: string }>) {
        subIdByCode.set(r.code, r.id);
      }

      // 5. Class sections
      const secRows = list('class_sections');
      if (secRows.length > 0) {
        const upSec = db.prepare(`
          INSERT INTO class_sections (school_id, class_name, section_name, class_teacher_id, room_no, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, class_name, section_name) DO UPDATE SET
            class_teacher_id = excluded.class_teacher_id,
            room_no = excluded.room_no,
            updated_at = excluded.updated_at
        `);
        for (const r of secRows) {
          const cls = safeStr(r.class_name, 40);
          if (!cls) continue;
          const tCode = safeStr(r.class_teacher_code, 40);
          upSec.run(
            schoolId,
            cls,
            safeStr(r.section_name, 10).toUpperCase() || 'A',
            tCode ? tchIdByCode.get(tCode) ?? null : null,
            safeStr(r.room_no, 40),
            safeStr(r.updated_at, 40) || now
          );
        }
        restoredCounts.class_sections = secRows.length;
      }

      // 6. Marks
      const markRows = list('marks');
      if (markRows.length > 0) {
        const upMark = db.prepare(`
          INSERT INTO marks (school_id, student_id, subject_id, exam_term, marks_obtained, max_marks, remarks, updated_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(student_id, subject_id, exam_term) DO UPDATE SET
            marks_obtained = excluded.marks_obtained,
            max_marks = excluded.max_marks,
            remarks = excluded.remarks,
            updated_by = excluded.updated_by,
            updated_at = excluded.updated_at
        `);
        let count = 0;
        for (const m of markRows) {
          const sid = stuIdByCode.get(safeStr(m.student_code, 40));
          const subId = subIdByCode.get(safeStr(m.subject_code, 30));
          const term = safeStr(m.exam_term, 20);
          if (!sid || !subId || !['first_term', 'second_term', 'annual'].includes(term)) continue;
          upMark.run(
            schoolId,
            sid,
            subId,
            term,
            Math.max(0, Number(m.marks_obtained) || 0),
            Math.max(1, Number(m.max_marks) || 100),
            safeStr(m.remarks, 200),
            safeStr(m.updated_by, 100),
            safeStr(m.updated_at, 40) || now
          );
          count += 1;
        }
        restoredCounts.marks = count;
      }

      // 7. Fees
      const feeRows = list('fees');
      if (feeRows.length > 0) {
        const upFee = db.prepare(`
          INSERT INTO fees (
            school_id, receipt_no, student_id, fee_month, tuition_fee, admission_fee,
            exam_fee, book_fee, other_fee, total_amount, payment_mode, payment_date,
            transaction_ref, notes, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, receipt_no) DO NOTHING
        `);
        let count = 0;
        for (const f of feeRows) {
          const sid = stuIdByCode.get(safeStr(f.student_code, 40));
          const rNo = safeStr(f.receipt_no, 50);
          if (!sid || !rNo) continue;
          upFee.run(
            schoolId,
            rNo,
            sid,
            safeStr(f.fee_month, 40),
            Math.max(0, Number(f.tuition_fee) || 0),
            Math.max(0, Number(f.admission_fee) || 0),
            Math.max(0, Number(f.exam_fee) || 0),
            Math.max(0, Number(f.book_fee) || 0),
            Math.max(0, Number(f.other_fee) || 0),
            Math.max(0, Number(f.total_amount) || 0),
            safeStr(f.payment_mode, 40) || 'Cash',
            safeStr(f.payment_date, 20),
            safeStr(f.transaction_ref, 80),
            safeStr(f.notes, 300),
            safeStr(f.created_at, 40) || now
          );
          count += 1;
        }
        restoredCounts.fees = count;
      }

      // 8. Attendance
      const attRows = list('attendance');
      if (attRows.length > 0) {
        const upAtt = db.prepare(`
          INSERT INTO attendance (school_id, student_id, class_name, att_date, status, note, marked_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(student_id, att_date) DO UPDATE SET
            status = excluded.status,
            note = excluded.note,
            marked_by = excluded.marked_by,
            updated_at = excluded.updated_at
        `);
        let count = 0;
        for (const a of attRows) {
          const sid = stuIdByCode.get(safeStr(a.student_code, 40));
          const status = safeStr(a.status, 15);
          if (!sid || !['present', 'absent', 'late'].includes(status)) continue;
          upAtt.run(
            schoolId,
            sid,
            safeStr(a.class_name, 40),
            safeStr(a.att_date, 20),
            status,
            safeStr(a.note, 200),
            safeStr(a.marked_by, 100),
            safeStr(a.updated_at, 40) || now
          );
          count += 1;
        }
        restoredCounts.attendance = count;
      }

      // 9. Teacher Attendance
      const taRows = list('teacher_attendance');
      if (taRows.length > 0) {
        const upTa = db.prepare(`
          INSERT INTO teacher_attendance (school_id, teacher_id, att_date, status, note, marked_by, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, teacher_id, att_date) DO UPDATE SET
            status = excluded.status,
            note = excluded.note,
            marked_by = excluded.marked_by,
            updated_at = excluded.updated_at
        `);
        let count = 0;
        for (const a of taRows) {
          const tid = tchIdByCode.get(safeStr(a.teacher_code, 40));
          const status = safeStr(a.status, 15);
          if (!tid || !['present', 'absent', 'late'].includes(status)) continue;
          upTa.run(
            schoolId,
            tid,
            safeStr(a.att_date, 20),
            status,
            safeStr(a.note, 200),
            safeStr(a.marked_by, 100),
            safeStr(a.updated_at, 40) || now
          );
          count += 1;
        }
        restoredCounts.teacher_attendance = count;
      }

      // 10. Payroll
      const payRows = list('teacher_payroll');
      if (payRows.length > 0) {
        const upPay = db.prepare(`
          INSERT INTO teacher_payroll (
            school_id, teacher_id, salary_month, base_salary, bonus, deduction, net_salary,
            status, payment_mode, payment_date, reference_no, notes, ledger_entry_id, paid_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)
          ON CONFLICT(school_id, teacher_id, salary_month) DO UPDATE SET
            base_salary = excluded.base_salary,
            bonus = excluded.bonus,
            deduction = excluded.deduction,
            net_salary = excluded.net_salary,
            status = excluded.status,
            payment_mode = excluded.payment_mode,
            payment_date = excluded.payment_date,
            reference_no = excluded.reference_no,
            notes = excluded.notes,
            paid_by = excluded.paid_by
        `);
        let count = 0;
        for (const p of payRows) {
          const tid = tchIdByCode.get(safeStr(p.teacher_code, 40));
          const month = safeStr(p.salary_month, 10);
          if (!tid || !/^\d{4}-\d{2}$/.test(month)) continue;
          upPay.run(
            schoolId,
            tid,
            month,
            Math.max(0, Number(p.base_salary) || 0),
            Math.max(0, Number(p.bonus) || 0),
            Math.max(0, Number(p.deduction) || 0),
            Math.max(0, Number(p.net_salary) || 0),
            safeStr(p.status, 15) === 'paid' ? 'paid' : 'pending',
            safeStr(p.payment_mode, 40) || 'Cash',
            safeStr(p.payment_date, 20),
            safeStr(p.reference_no, 80),
            safeStr(p.notes, 400),
            safeStr(p.paid_by, 100),
            safeStr(p.created_at, 40) || now
          );
          count += 1;
        }
        restoredCounts.teacher_payroll = count;
      }

      // 11. Routines
      const routineRows = list('routines');
      if (routineRows.length > 0) {
        const upRt = db.prepare(`
          INSERT INTO routines (school_id, class_name, day_name, period_no, time_slot, subject_name, teacher_name)
          VALUES (?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, class_name, day_name, period_no) DO UPDATE SET
            time_slot = excluded.time_slot,
            subject_name = excluded.subject_name,
            teacher_name = excluded.teacher_name
        `);
        for (const r of routineRows) {
          upRt.run(
            schoolId,
            safeStr(r.class_name, 40),
            safeStr(r.day_name, 20),
            Math.max(1, Number(r.period_no) || 1),
            safeStr(r.time_slot, 60),
            safeStr(r.subject_name, 100),
            safeStr(r.teacher_name, 100)
          );
        }
        restoredCounts.routines = routineRows.length;
      }

      // 12. Exam Schedules
      const exRows = list('exam_schedules');
      if (exRows.length > 0) {
        const upEx = db.prepare(`
          INSERT INTO exam_schedules (
            school_id, class_name, exam_term, exam_title, section_name, room_no, result_date,
            exam_center, reporting_time, instructions, rows_json, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(school_id, class_name, exam_term) DO UPDATE SET
            exam_title = excluded.exam_title,
            section_name = excluded.section_name,
            room_no = excluded.room_no,
            result_date = excluded.result_date,
            exam_center = excluded.exam_center,
            reporting_time = excluded.reporting_time,
            instructions = excluded.instructions,
            rows_json = excluded.rows_json,
            updated_at = excluded.updated_at
        `);
        for (const ex of exRows) {
          const term = safeStr(ex.exam_term, 20);
          if (!['first_term', 'second_term', 'annual'].includes(term)) continue;
          upEx.run(
            schoolId,
            safeStr(ex.class_name, 40),
            term,
            safeStr(ex.exam_title, 160),
            safeStr(ex.section_name, 40),
            safeStr(ex.room_no, 40),
            safeStr(ex.result_date, 30),
            safeStr(ex.exam_center, 160),
            safeStr(ex.reporting_time, 60),
            safeStr(ex.instructions, 1000),
            typeof ex.rows_json === 'string' ? ex.rows_json : '[]',
            safeStr(ex.updated_at, 40) || now
          );
        }
        restoredCounts.exam_schedules = exRows.length;
      }

      // 13. Replace-style tables (only if present in cloud snapshot)
      const hwRows = list('homework');
      if (Array.isArray(tables.homework)) {
        db.prepare('DELETE FROM homework WHERE school_id = ?').run(schoolId);
        const ins = db.prepare(`
          INSERT INTO homework (school_id, class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const h of hwRows) {
          ins.run(
            schoolId,
            safeStr(h.class_name, 40),
            safeStr(h.subject_name, 100),
            safeStr(h.title, 200),
            safeStr(h.description, 2000),
            safeStr(h.due_date, 20),
            safeStr(h.assigned_by, 100),
            safeStr(h.created_by_role, 20) || 'admin',
            safeStr(h.created_at, 40) || now
          );
        }
        restoredCounts.homework = hwRows.length;
      }

      const lvRows = list('leave_requests');
      if (Array.isArray(tables.leave_requests)) {
        db.prepare('DELETE FROM leave_requests WHERE school_id = ?').run(schoolId);
        const ins = db.prepare(`
          INSERT INTO leave_requests (
            school_id, applicant_role, applicant_id, applicant_name, applicant_code, class_name,
            leave_type, from_date, to_date, reason, status, admin_note, reviewed_by, reviewed_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const lv of lvRows) {
          const roleVal = safeStr(lv.applicant_role, 20) === 'teacher' ? 'teacher' : 'student';
          const code = safeStr(lv.applicant_code, 40);
          const applicantId =
            roleVal === 'teacher' ? tchIdByCode.get(code) || 0 : stuIdByCode.get(code) || 0;
          const st = safeStr(lv.status, 20);
          ins.run(
            schoolId,
            roleVal,
            applicantId,
            safeStr(lv.applicant_name, 140),
            code,
            safeStr(lv.class_name, 40),
            safeStr(lv.leave_type, 40) || 'Sick',
            safeStr(lv.from_date, 20),
            safeStr(lv.to_date, 20),
            safeStr(lv.reason, 1000),
            ['pending', 'approved', 'rejected'].includes(st) ? st : 'pending',
            safeStr(lv.admin_note, 400),
            safeStr(lv.reviewed_by, 100),
            safeStr(lv.reviewed_at, 40),
            safeStr(lv.created_at, 40) || now
          );
        }
        restoredCounts.leave_requests = lvRows.length;
      }

      const ledgerRows = list('accounts_ledger');
      if (Array.isArray(tables.accounts_ledger)) {
        db.prepare('DELETE FROM accounts_ledger WHERE school_id = ?').run(schoolId);
        const ins = db.prepare(`
          INSERT INTO accounts_ledger (
            school_id, entry_type, category, title, amount, entry_date, payment_mode, reference_no, notes, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const l of ledgerRows) {
          ins.run(
            schoolId,
            safeStr(l.entry_type, 10) === 'expense' ? 'expense' : 'income',
            safeStr(l.category, 80),
            safeStr(l.title, 160),
            Math.max(0, Number(l.amount) || 0),
            safeStr(l.entry_date, 20),
            safeStr(l.payment_mode, 40) || 'Cash',
            safeStr(l.reference_no, 80),
            safeStr(l.notes, 500),
            safeStr(l.created_by, 100),
            safeStr(l.created_at, 40) || now
          );
        }
        restoredCounts.accounts_ledger = ledgerRows.length;
      }

      const noticeRows = list('notices');
      if (Array.isArray(tables.notices)) {
        db.prepare('DELETE FROM notices WHERE school_id = ?').run(schoolId);
        const ins = db.prepare(`
          INSERT INTO notices (school_id, title, body, category, audience, notice_date, created_by, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const n of noticeRows) {
          const cat = safeStr(n.category, 20);
          const aud = safeStr(n.audience, 20);
          ins.run(
            schoolId,
            safeStr(n.title, 200),
            safeStr(n.body, 4000),
            ['general', 'exam', 'holiday', 'urgent'].includes(cat) ? cat : 'general',
            ['all', 'teachers', 'students'].includes(aud) ? aud : 'all',
            safeStr(n.notice_date, 20),
            safeStr(n.created_by, 100),
            safeStr(n.created_at, 40) || now
          );
        }
        restoredCounts.notices = noticeRows.length;
      }
    });

    tx.immediate();
    safeSyncMasterExcel(schoolId);
    res.json({ success: true, restoredCounts });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Cloud restore failed.' });
  }
});

const CLEARABLE_DATA_TARGETS: Record<string, string> = {
  teachers: 'teachers',
  subjects: 'subjects',
  routines: 'routines',
  notices: 'notices',
  exam_schedules: 'exam_schedules',
  students: 'students',
  fees: 'fees',
  marks: 'marks',
  attendance: 'attendance',
  teacher_attendance: 'teacher_attendance',
  homework: 'homework',
  leave_requests: 'leave_requests',
  accounts_ledger: 'accounts_ledger',
  class_sections: 'class_sections',
  teacher_payroll: 'teacher_payroll',
  payment_requests: 'payment_requests',
  online_admissions: 'online_admissions',
};

app.post('/api/admin/clear-data', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rawTargets = Array.isArray(req.body?.targets) ? req.body.targets : [];
  const targets = Array.from(
    new Set(
      rawTargets
        .map((t: unknown) => safeStr(t, 40))
        .filter((t: string) => Object.prototype.hasOwnProperty.call(CLEARABLE_DATA_TARGETS, t))
    )
  ) as string[];

  if (targets.length === 0) {
    res.status(400).json({ error: 'Please select at least one valid data category to delete.' });
    return;
  }

  try {
    const cleared: Record<string, number> = {};
    const tx = db.transaction(() => {
      for (const target of targets) {
        const tableName = CLEARABLE_DATA_TARGETS[target];
        const info = db.prepare(`DELETE FROM ${tableName} WHERE school_id = ?`).run(schoolId);
        cleared[target] = info.changes;
      }
    });
    tx.immediate();

    if (targets.includes('students') || targets.includes('online_admissions')) {
      safeSyncMasterExcel(schoolId);
    }

    res.json({ success: true, cleared });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to clear selected data.' });
  }
});

// ============================================================
// TEACHER / STAFF ATTENDANCE
// ============================================================

app.get('/api/teacher-attendance', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const date = safeStr(req.query.date, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
    return;
  }
  const rows = db
    .prepare(
      `SELECT id, teacher_id, att_date, status, note, marked_by, updated_at
       FROM teacher_attendance
       WHERE school_id = ? AND att_date = ?
       ORDER BY teacher_id ASC`
    )
    .all(schoolId, date);
  res.json(rows);
});

app.get('/api/teacher-attendance/monthly', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const month = safeStr(req.query.month, 10);
  if (!/^\d{4}-\d{2}$/.test(month)) {
    res.status(400).json({ error: 'Valid YYYY-MM month is required.' });
    return;
  }
  const rows = db
    .prepare(
      `SELECT t.id AS teacher_id, t.teacher_code, t.name, t.designation,
              SUM(CASE WHEN a.status = 'present' THEN 1 ELSE 0 END) AS present_days,
              SUM(CASE WHEN a.status = 'absent' THEN 1 ELSE 0 END) AS absent_days,
              SUM(CASE WHEN a.status = 'late' THEN 1 ELSE 0 END) AS late_days,
              COUNT(a.id) AS total_marked
       FROM teachers t
       LEFT JOIN teacher_attendance a
         ON a.teacher_id = t.id AND a.school_id = t.school_id AND substr(a.att_date, 1, 7) = ?
       WHERE t.school_id = ?
       GROUP BY t.id
       ORDER BY t.teacher_code ASC, t.name ASC`
    )
    .all(month, schoolId);
  res.json(rows);
});

app.post('/api/teacher-attendance', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const attDate = safeStr(req.body?.date, 20);
  const records = Array.isArray(req.body?.records) ? req.body.records : [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(attDate)) {
    res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
    return;
  }
  if (records.length === 0) {
    res.status(400).json({ error: 'No attendance records provided.' });
    return;
  }
  const validStatuses = new Set(['present', 'absent', 'late']);
  const now = new Date().toISOString();
  const markedBy = req.authUser!.name || 'Admin';

  try {
    const checkTeacher = db.prepare('SELECT id FROM teachers WHERE id = ? AND school_id = ?');
    const upsert = db.prepare(`
      INSERT INTO teacher_attendance (school_id, teacher_id, att_date, status, note, marked_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(school_id, teacher_id, att_date) DO UPDATE SET
        status = excluded.status,
        note = excluded.note,
        marked_by = excluded.marked_by,
        updated_at = excluded.updated_at
    `);
    let saved = 0;
    const tx = db.transaction(() => {
      for (const rec of records as Array<{ teacher_id?: unknown; status?: unknown; note?: unknown }>) {
        const teacherId = Number(rec?.teacher_id);
        const status = safeStr(rec?.status, 20).toLowerCase();
        if (!Number.isInteger(teacherId) || teacherId <= 0 || !validStatuses.has(status)) continue;
        if (!checkTeacher.get(teacherId, schoolId)) continue;
        upsert.run(schoolId, teacherId, attDate, status, safeStr(rec?.note, 120), markedBy, now);
        saved++;
      }
    });
    tx();
    res.json({ success: true, saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save staff attendance.' });
  }
});

app.delete('/api/teacher-attendance', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const date = safeStr(req.query.date, 20);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    res.status(400).json({ error: 'Valid YYYY-MM-DD date is required.' });
    return;
  }
  const info = db
    .prepare('DELETE FROM teacher_attendance WHERE school_id = ? AND att_date = ?')
    .run(schoolId, date);
  res.json({ success: true, deleted: info.changes });
});

// ============================================================
// STUDENT PROMOTION / CLASS TRANSFER
// ============================================================

app.post('/api/students/promote', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rawIds = Array.isArray(req.body?.student_ids) ? req.body.student_ids : [];
  const targetClass = safeStr(req.body?.target_class, 40);
  const autoRenumber = Boolean(req.body?.auto_renumber);

  const validIds: number[] = Array.from(
    new Set(
      rawIds
        .map((id: unknown) => Number(id))
        .filter((id: number) => Number.isInteger(id) && id > 0)
    )
  );

  if (validIds.length === 0) {
    res.status(400).json({ error: 'Please select at least one student to promote.' });
    return;
  }
  if (!targetClass) {
    res.status(400).json({ error: 'Please select a target class.' });
    return;
  }

  try {
    let startRoll = 1;
    if (autoRenumber && targetClass !== 'Graduated') {
      const existingRows = db
        .prepare('SELECT roll_no FROM students WHERE school_id = ? AND class_name = ?')
        .all(schoolId, targetClass) as Array<{ roll_no: string }>;
      for (const r of existingRows) {
        const parsed = parseInt(String(r.roll_no || '').replace(/\D+/g, ''), 10);
        if (Number.isFinite(parsed) && parsed >= startRoll) {
          startRoll = parsed + 1;
        }
      }
    }

    const selectStmt = db.prepare('SELECT id, roll_no FROM students WHERE id = ? AND school_id = ?');
    const updateWithRoll = db.prepare('UPDATE students SET class_name = ?, roll_no = ? WHERE id = ? AND school_id = ?');
    const updateClassOnly = db.prepare('UPDATE students SET class_name = ? WHERE id = ? AND school_id = ?');

    let promoted = 0;
    const tx = db.transaction(() => {
      for (const id of validIds) {
        const found = selectStmt.get(id, schoolId) as { id: number; roll_no: string } | undefined;
        if (!found) continue;
        if (autoRenumber && targetClass !== 'Graduated') {
          const nextRoll = String(startRoll++).padStart(2, '0');
          updateWithRoll.run(targetClass, nextRoll, id, schoolId);
        } else {
          updateClassOnly.run(targetClass, id, schoolId);
        }
        promoted++;
      }
    });
    tx();

    if (promoted > 0) {
      safeSyncMasterExcel(schoolId);
    }

    res.json({ success: true, promoted, target_class: targetClass });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Promotion failed.' });
  }
});

// ============================================================
// HOMEWORK / ASSIGNMENTS
// ============================================================

app.get('/api/homework', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const user = req.authUser!;
  const requestedClass = safeStr(req.query.className, 40);

  if (user.role === 'student') {
    const stuClass = user.class_name || '';
    const rows = db
      .prepare(
        `SELECT id, class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at
         FROM homework
         WHERE school_id = ? AND class_name = ?
         ORDER BY created_at DESC`
      )
      .all(schoolId, stuClass);
    res.json(rows);
    return;
  }

  if (requestedClass && requestedClass !== 'ALL') {
    const rows = db
      .prepare(
        `SELECT id, class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at
         FROM homework
         WHERE school_id = ? AND class_name = ?
         ORDER BY created_at DESC`
      )
      .all(schoolId, requestedClass);
    res.json(rows);
    return;
  }

  const rows = db
    .prepare(
      `SELECT id, class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at
       FROM homework
       WHERE school_id = ?
       ORDER BY created_at DESC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/homework', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.body?.class_name, 40);
  const subjectName = safeStr(req.body?.subject_name, 100);
  const title = safeStr(req.body?.title, 160);
  const description = safeStr(req.body?.description, 2000);
  const dueDate = safeStr(req.body?.due_date, 20);

  if (!className || !subjectName || !title) {
    res.status(400).json({ error: 'Class, subject, and title are required.' });
    return;
  }
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    res.status(400).json({ error: 'Due date must be YYYY-MM-DD.' });
    return;
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO homework (school_id, class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(schoolId, className, subjectName, title, description, dueDate, req.authUser!.name || req.authUser!.role, req.authUser!.role, now);

  const created = db
    .prepare(
      `SELECT id, class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at
       FROM homework WHERE id = ? AND school_id = ?`
    )
    .get(info.lastInsertRowid, schoolId);
  res.status(201).json(created);
});

app.delete('/api/homework/:id', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid homework ID.' });
    return;
  }
  const info = db.prepare('DELETE FROM homework WHERE id = ? AND school_id = ?').run(id, schoolId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Homework not found.' });
    return;
  }
  res.json({ success: true });
});

// ============================================================
// LEAVE MANAGEMENT
// ============================================================

app.get('/api/leaves', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const user = req.authUser!;
  const statusFilter = safeStr(req.query.status, 20).toLowerCase();
  const validStatus = statusFilter === 'pending' || statusFilter === 'approved' || statusFilter === 'rejected';

  if (user.role === 'admin') {
    const rows = validStatus
      ? db
          .prepare(
            `SELECT * FROM leave_requests WHERE school_id = ? AND status = ? ORDER BY created_at DESC`
          )
          .all(schoolId, statusFilter)
      : db
          .prepare(`SELECT * FROM leave_requests WHERE school_id = ? ORDER BY created_at DESC`)
          .all(schoolId);
    res.json(rows);
    return;
  }

  const rows = db
    .prepare(
      `SELECT * FROM leave_requests
       WHERE school_id = ? AND applicant_role = ? AND applicant_id = ?
       ORDER BY created_at DESC`
    )
    .all(schoolId, user.role, user.id);
  res.json(rows);
});

app.post('/api/leaves', requireAuth, requireRole('student', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const user = req.authUser!;
  const leaveType = safeStr(req.body?.leave_type, 40) || 'Sick';
  const fromDate = safeStr(req.body?.from_date, 20);
  const toDate = safeStr(req.body?.to_date, 20) || fromDate;
  const reason = safeStr(req.body?.reason, 1000);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromDate) || !/^\d{4}-\d{2}-\d{2}$/.test(toDate)) {
    res.status(400).json({ error: 'Valid From and To dates (YYYY-MM-DD) are required.' });
    return;
  }
  if (toDate < fromDate) {
    res.status(400).json({ error: 'To date cannot be earlier than From date.' });
    return;
  }
  if (!reason) {
    res.status(400).json({ error: 'Leave reason is required.' });
    return;
  }

  let applicantName = user.name || '';
  let applicantCode = user.code || '';
  let className = '';
  if (user.role === 'student') {
    const stu = db
      .prepare('SELECT name, student_code, class_name FROM students WHERE id = ? AND school_id = ?')
      .get(user.id, schoolId) as { name: string; student_code: string; class_name: string } | undefined;
    if (!stu) {
      res.status(404).json({ error: 'Student account not found.' });
      return;
    }
    applicantName = stu.name;
    applicantCode = stu.student_code;
    className = stu.class_name;
  } else {
    const tch = db
      .prepare('SELECT name, teacher_code, designation FROM teachers WHERE id = ? AND school_id = ?')
      .get(user.id, schoolId) as { name: string; teacher_code: string; designation: string } | undefined;
    if (!tch) {
      res.status(404).json({ error: 'Teacher account not found.' });
      return;
    }
    applicantName = tch.name;
    applicantCode = tch.teacher_code;
    className = tch.designation || 'Teacher';
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO leave_requests (
         school_id, applicant_role, applicant_id, applicant_name, applicant_code,
         class_name, leave_type, from_date, to_date, reason, status, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    )
    .run(schoolId, user.role, user.id, applicantName, applicantCode, className, leaveType, fromDate, toDate, reason, now);

  const created = db
    .prepare('SELECT * FROM leave_requests WHERE id = ? AND school_id = ?')
    .get(info.lastInsertRowid, schoolId);
  res.status(201).json(created);
});

app.put('/api/leaves/:id/review', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  const status = safeStr(req.body?.status, 20).toLowerCase();
  const adminNote = safeStr(req.body?.admin_note, 300);

  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid leave ID.' });
    return;
  }
  if (status !== 'approved' && status !== 'rejected' && status !== 'pending') {
    res.status(400).json({ error: 'Status must be approved, rejected, or pending.' });
    return;
  }
  const now = new Date().toISOString();
  const info = db
    .prepare(
      `UPDATE leave_requests
       SET status = ?, admin_note = ?, reviewed_by = ?, reviewed_at = ?
       WHERE id = ? AND school_id = ?`
    )
    .run(status, adminNote, req.authUser!.name || 'Admin', now, id, schoolId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Leave request not found.' });
    return;
  }
  const updated = db
    .prepare('SELECT * FROM leave_requests WHERE id = ? AND school_id = ?')
    .get(id, schoolId);
  res.json(updated);
});

app.delete('/api/leaves/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const user = req.authUser!;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid leave ID.' });
    return;
  }

  if (user.role === 'admin') {
    const info = db.prepare('DELETE FROM leave_requests WHERE id = ? AND school_id = ?').run(id, schoolId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Leave request not found.' });
      return;
    }
    res.json({ success: true });
    return;
  }

  const info = db
    .prepare(
      `DELETE FROM leave_requests
       WHERE id = ? AND school_id = ? AND applicant_role = ? AND applicant_id = ? AND status = 'pending'`
    )
    .run(id, schoolId, user.role, user.id);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Pending leave request not found or cannot be deleted.' });
    return;
  }
  res.json({ success: true });
});

// ============================================================
// ACCOUNTS / INCOME & EXPENSE LEDGER
// ============================================================

app.get('/api/accounts', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const month = safeStr(req.query.month, 10);
  const typeFilter = safeStr(req.query.type, 20).toLowerCase();
  const hasMonth = /^\d{4}-\d{2}$/.test(month);
  const hasType = typeFilter === 'income' || typeFilter === 'expense';

  const clauses: string[] = ['school_id = ?'];
  const params: Array<string | number> = [schoolId];
  if (hasMonth) {
    clauses.push('substr(entry_date, 1, 7) = ?');
    params.push(month);
  }
  if (hasType) {
    clauses.push('entry_type = ?');
    params.push(typeFilter);
  }

  const entries = db
    .prepare(
      `SELECT * FROM accounts_ledger WHERE ${clauses.join(' AND ')} ORDER BY entry_date DESC, id DESC`
    )
    .all(...params);

  const ledgerAgg = (
    hasMonth
      ? db
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS other_income,
               COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
             FROM accounts_ledger
             WHERE school_id = ? AND substr(entry_date, 1, 7) = ?`
          )
          .get(schoolId, month)
      : db
          .prepare(
            `SELECT
               COALESCE(SUM(CASE WHEN entry_type = 'income' THEN amount ELSE 0 END), 0) AS other_income,
               COALESCE(SUM(CASE WHEN entry_type = 'expense' THEN amount ELSE 0 END), 0) AS total_expense
             FROM accounts_ledger
             WHERE school_id = ?`
          )
          .get(schoolId)
  ) as { other_income: number; total_expense: number };

  const feeAgg = (
    hasMonth
      ? db
          .prepare(
            `SELECT COALESCE(SUM(total_amount), 0) AS fee_income, COUNT(*) AS receipt_count
             FROM fees
             WHERE school_id = ? AND substr(payment_date, 1, 7) = ?`
          )
          .get(schoolId, month)
      : db
          .prepare(
            `SELECT COALESCE(SUM(total_amount), 0) AS fee_income, COUNT(*) AS receipt_count
             FROM fees
             WHERE school_id = ?`
          )
          .get(schoolId)
  ) as { fee_income: number; receipt_count: number };

  const feeIncome = Number(feeAgg.fee_income) || 0;
  const otherIncome = Number(ledgerAgg.other_income) || 0;
  const totalExpense = Number(ledgerAgg.total_expense) || 0;
  const totalIncome = feeIncome + otherIncome;

  res.json({
    entries,
    summary: {
      feeIncome,
      otherIncome,
      totalIncome,
      totalExpense,
      netBalance: totalIncome - totalExpense,
      feeReceiptCount: Number(feeAgg.receipt_count) || 0,
      month: hasMonth ? month : 'ALL',
    },
  });
});

app.post('/api/accounts', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const entryType = safeStr(req.body?.entry_type, 20).toLowerCase();
  const category = safeStr(req.body?.category, 80);
  const title = safeStr(req.body?.title, 160);
  const amount = Number(req.body?.amount);
  const entryDate = safeStr(req.body?.entry_date, 20);
  const paymentMode = safeStr(req.body?.payment_mode, 40) || 'Cash';
  const referenceNo = safeStr(req.body?.reference_no, 80);
  const notes = safeStr(req.body?.notes, 500);

  if (entryType !== 'income' && entryType !== 'expense') {
    res.status(400).json({ error: 'Entry type must be income or expense.' });
    return;
  }
  if (!category || !title) {
    res.status(400).json({ error: 'Category and title are required.' });
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100_000_000) {
    res.status(400).json({ error: 'Amount must be a positive number.' });
    return;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entryDate)) {
    res.status(400).json({ error: 'Entry date must be YYYY-MM-DD.' });
    return;
  }

  const now = new Date().toISOString();
  const info = db
    .prepare(
      `INSERT INTO accounts_ledger (
         school_id, entry_type, category, title, amount, entry_date, payment_mode, reference_no, notes, created_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(schoolId, entryType, category, title, Math.round(amount * 100) / 100, entryDate, paymentMode, referenceNo, notes, req.authUser!.name || 'Admin', now);

  const created = db
    .prepare('SELECT * FROM accounts_ledger WHERE id = ? AND school_id = ?')
    .get(info.lastInsertRowid, schoolId);
  res.status(201).json(created);
});

app.delete('/api/accounts/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid ledger entry ID.' });
    return;
  }
  const info = db.prepare('DELETE FROM accounts_ledger WHERE id = ? AND school_id = ?').run(id, schoolId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Ledger entry not found.' });
    return;
  }
  res.json({ success: true });
});

// ============================================================
// CLASS SECTIONS & CLASS TEACHER ASSIGNMENT
// ============================================================

app.get('/api/class-sections', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = db
    .prepare(
      `SELECT cs.id, cs.class_name, cs.section_name, cs.class_teacher_id, cs.room_no, cs.updated_at,
              t.name as class_teacher_name, t.teacher_code as class_teacher_code,
              (SELECT COUNT(*) FROM students s
               WHERE s.school_id = cs.school_id
                 AND s.class_name = cs.class_name
                 AND COALESCE(NULLIF(s.section, ''), 'A') = cs.section_name) as student_count
       FROM class_sections cs
       LEFT JOIN teachers t ON t.id = cs.class_teacher_id AND t.school_id = cs.school_id
       WHERE cs.school_id = ?
       ORDER BY cs.class_name, cs.section_name ASC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/class-sections', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.body?.class_name, 40);
  const sectionName = safeStr(req.body?.section_name, 10).toUpperCase() || 'A';
  const roomNo = safeStr(req.body?.room_no, 40);
  const rawTeacherId = req.body?.class_teacher_id;
  const classTeacherId =
    rawTeacherId !== null && rawTeacherId !== undefined && rawTeacherId !== '' && Number.isInteger(Number(rawTeacherId)) && Number(rawTeacherId) > 0
      ? Number(rawTeacherId)
      : null;

  if (!className) {
    res.status(400).json({ error: 'Class name is required.' });
    return;
  }

  if (classTeacherId !== null) {
    const teacher = db
      .prepare('SELECT id FROM teachers WHERE id = ? AND school_id = ?')
      .get(classTeacherId, schoolId);
    if (!teacher) {
      res.status(404).json({ error: 'Selected class teacher not found in this school.' });
      return;
    }
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO class_sections (school_id, class_name, section_name, class_teacher_id, room_no, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, class_name, section_name) DO UPDATE SET
       class_teacher_id = excluded.class_teacher_id,
       room_no = excluded.room_no,
       updated_at = excluded.updated_at`
  ).run(schoolId, className, sectionName, classTeacherId, roomNo, now);

  const saved = db
    .prepare(
      `SELECT cs.id, cs.class_name, cs.section_name, cs.class_teacher_id, cs.room_no, cs.updated_at,
              t.name as class_teacher_name, t.teacher_code as class_teacher_code,
              (SELECT COUNT(*) FROM students s
               WHERE s.school_id = cs.school_id
                 AND s.class_name = cs.class_name
                 AND COALESCE(NULLIF(s.section, ''), 'A') = cs.section_name) as student_count
       FROM class_sections cs
       LEFT JOIN teachers t ON t.id = cs.class_teacher_id AND t.school_id = cs.school_id
       WHERE cs.school_id = ? AND cs.class_name = ? AND cs.section_name = ?`
    )
    .get(schoolId, className, sectionName);
  safeSyncMasterExcel(schoolId);
  res.json(saved);
});

app.delete('/api/class-sections/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid section ID.' });
    return;
  }
  const info = db.prepare('DELETE FROM class_sections WHERE id = ? AND school_id = ?').run(id, schoolId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Section not found.' });
    return;
  }
  safeSyncMasterExcel(schoolId);
  res.json({ success: true });
});

// ============================================================
// STAFF SALARY & PAYROLL (AUTO-SYNC WITH ACCOUNTS LEDGER)
// ============================================================

app.get('/api/payroll', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  const month = safeStr(req.query.month, 10);
  const hasMonth = /^\d{4}-\d{2}$/.test(month);

  if (user.role === 'teacher') {
    const rows = hasMonth
      ? db
          .prepare(
            `SELECT p.*, t.teacher_code, t.name as teacher_name, t.designation, t.phone as teacher_phone
             FROM teacher_payroll p
             JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
             WHERE p.school_id = ? AND p.teacher_id = ? AND p.salary_month = ?
             ORDER BY p.salary_month DESC, p.id DESC`
          )
          .all(schoolId, user.id, month)
      : db
          .prepare(
            `SELECT p.*, t.teacher_code, t.name as teacher_name, t.designation, t.phone as teacher_phone
             FROM teacher_payroll p
             JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
             WHERE p.school_id = ? AND p.teacher_id = ?
             ORDER BY p.salary_month DESC, p.id DESC`
          )
          .all(schoolId, user.id);
    res.json(rows);
    return;
  }

  const rows = hasMonth
    ? db
        .prepare(
          `SELECT p.*, t.teacher_code, t.name as teacher_name, t.designation, t.phone as teacher_phone
           FROM teacher_payroll p
           JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
           WHERE p.school_id = ? AND p.salary_month = ?
           ORDER BY t.name ASC`
        )
        .all(schoolId, month)
    : db
        .prepare(
          `SELECT p.*, t.teacher_code, t.name as teacher_name, t.designation, t.phone as teacher_phone
           FROM teacher_payroll p
           JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
           WHERE p.school_id = ?
           ORDER BY p.salary_month DESC, t.name ASC`
        )
        .all(schoolId);
  res.json(rows);
});

app.post('/api/payroll', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const teacherId = Number(req.body?.teacher_id);
  const salaryMonth = safeStr(req.body?.salary_month, 10);
  const baseSalary = Math.max(0, Number(req.body?.base_salary) || 0);
  const bonus = Math.max(0, Number(req.body?.bonus) || 0);
  const deduction = Math.max(0, Number(req.body?.deduction) || 0);
  const netSalary = Math.max(0, Math.round((baseSalary + bonus - deduction) * 100) / 100);
  const status = safeStr(req.body?.status, 15).toLowerCase() === 'paid' ? 'paid' : 'pending';
  const paymentMode = safeStr(req.body?.payment_mode, 40) || 'Cash';
  const paymentDate =
    /^\d{4}-\d{2}-\d{2}$/.test(safeStr(req.body?.payment_date, 20))
      ? safeStr(req.body?.payment_date, 20)
      : new Date().toISOString().slice(0, 10);
  const referenceNo = safeStr(req.body?.reference_no, 80);
  const notes = safeStr(req.body?.notes, 400);

  if (!Number.isInteger(teacherId) || teacherId <= 0) {
    res.status(400).json({ error: 'Valid staff member is required.' });
    return;
  }
  if (!/^\d{4}-\d{2}$/.test(salaryMonth)) {
    res.status(400).json({ error: 'Salary month must be YYYY-MM.' });
    return;
  }

  const teacher = db
    .prepare('SELECT id, name, teacher_code FROM teachers WHERE id = ? AND school_id = ?')
    .get(teacherId, schoolId) as { id: number; name: string; teacher_code: string } | undefined;
  if (!teacher) {
    res.status(404).json({ error: 'Staff member not found.' });
    return;
  }

  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    const existing = db
      .prepare('SELECT id, ledger_entry_id FROM teacher_payroll WHERE school_id = ? AND teacher_id = ? AND salary_month = ?')
      .get(schoolId, teacherId, salaryMonth) as { id: number; ledger_entry_id: number | null } | undefined;

    let ledgerEntryId: number | null = existing?.ledger_entry_id || null;
    const title = `Salary: ${teacher.name} (${salaryMonth})`;

    if (status === 'paid' && netSalary > 0) {
      if (ledgerEntryId) {
        const updatedLedger = db
          .prepare(
            `UPDATE accounts_ledger
             SET category = 'Staff Salary', title = ?, amount = ?, entry_date = ?, payment_mode = ?, reference_no = ?, notes = ?
             WHERE id = ? AND school_id = ?`
          )
          .run(title, netSalary, paymentDate, paymentMode, referenceNo, notes || `Payroll ${teacher.teacher_code}`, ledgerEntryId, schoolId);
        if (updatedLedger.changes === 0) {
          ledgerEntryId = null;
        }
      }
      if (!ledgerEntryId) {
        const ledgerInsert = db
          .prepare(
            `INSERT INTO accounts_ledger (
               school_id, entry_type, category, title, amount, entry_date, payment_mode, reference_no, notes, created_by, created_at
             ) VALUES (?, 'expense', 'Staff Salary', ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            schoolId,
            title,
            netSalary,
            paymentDate,
            paymentMode,
            referenceNo,
            notes || `Payroll ${teacher.teacher_code}`,
            req.authUser!.name || 'Admin',
            now
          );
        ledgerEntryId = Number(ledgerInsert.lastInsertRowid);
      }
    } else if (ledgerEntryId) {
      db.prepare('DELETE FROM accounts_ledger WHERE id = ? AND school_id = ?').run(ledgerEntryId, schoolId);
      ledgerEntryId = null;
    }

    db.prepare(
      `INSERT INTO teacher_payroll (
         school_id, teacher_id, salary_month, base_salary, bonus, deduction, net_salary,
         status, payment_mode, payment_date, reference_no, notes, ledger_entry_id, paid_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id, teacher_id, salary_month) DO UPDATE SET
         base_salary = excluded.base_salary,
         bonus = excluded.bonus,
         deduction = excluded.deduction,
         net_salary = excluded.net_salary,
         status = excluded.status,
         payment_mode = excluded.payment_mode,
         payment_date = excluded.payment_date,
         reference_no = excluded.reference_no,
         notes = excluded.notes,
         ledger_entry_id = excluded.ledger_entry_id,
         paid_by = excluded.paid_by`
    ).run(
      schoolId,
      teacherId,
      salaryMonth,
      baseSalary,
      bonus,
      deduction,
      netSalary,
      status,
      paymentMode,
      status === 'paid' ? paymentDate : '',
      referenceNo,
      notes,
      ledgerEntryId,
      status === 'paid' ? req.authUser!.name || 'Admin' : '',
      now
    );

    return db
      .prepare(
        `SELECT p.*, t.teacher_code, t.name as teacher_name, t.designation, t.phone as teacher_phone
         FROM teacher_payroll p
         JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
         WHERE p.school_id = ? AND p.teacher_id = ? AND p.salary_month = ?`
      )
      .get(schoolId, teacherId, salaryMonth);
  });

  const saved = tx.immediate();
  safeSyncMasterExcel(schoolId);
  res.json(saved);
});

app.delete('/api/payroll/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid payroll record ID.' });
    return;
  }
  const existing = db
    .prepare('SELECT id, ledger_entry_id FROM teacher_payroll WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as { id: number; ledger_entry_id: number | null } | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Payroll record not found.' });
    return;
  }
  const tx = db.transaction(() => {
    if (existing.ledger_entry_id) {
      db.prepare('DELETE FROM accounts_ledger WHERE id = ? AND school_id = ?').run(existing.ledger_entry_id, schoolId);
    }
    db.prepare('DELETE FROM teacher_payroll WHERE id = ? AND school_id = ?').run(id, schoolId);
  });
  tx.immediate();
  safeSyncMasterExcel(schoolId);
  res.json({ success: true });
});

// ============================================================
// STUDENT PERSONAL ATTENDANCE SUMMARY
// ============================================================

app.get('/api/attendance/my-summary', requireAuth, requireRole('student'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;

  const totals = db
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present_days,
         SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absent_days,
         SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) as late_days,
         COUNT(*) as total_marked
       FROM attendance
       WHERE school_id = ? AND student_id = ?`
    )
    .get(schoolId, user.id) as {
    present_days: number | null;
    absent_days: number | null;
    late_days: number | null;
    total_marked: number | null;
  };

  const monthly = db
    .prepare(
      `SELECT
         substr(att_date, 1, 7) as month,
         SUM(CASE WHEN status = 'present' THEN 1 ELSE 0 END) as present_days,
         SUM(CASE WHEN status = 'absent' THEN 1 ELSE 0 END) as absent_days,
         SUM(CASE WHEN status = 'late' THEN 1 ELSE 0 END) as late_days,
         COUNT(*) as total_marked
       FROM attendance
       WHERE school_id = ? AND student_id = ?
       GROUP BY substr(att_date, 1, 7)
       ORDER BY month DESC
       LIMIT 12`
    )
    .all(schoolId, user.id);

  const recent = db
    .prepare(
      `SELECT att_date, status, note, marked_by
       FROM attendance
       WHERE school_id = ? AND student_id = ?
       ORDER BY att_date DESC
       LIMIT 60`
    )
    .all(schoolId, user.id);

  const totalPresent = Number(totals.present_days) || 0;
  const totalAbsent = Number(totals.absent_days) || 0;
  const totalLate = Number(totals.late_days) || 0;
  const totalMarked = Number(totals.total_marked) || 0;
  const percentage = totalMarked > 0 ? Math.round(((totalPresent + totalLate) / totalMarked) * 1000) / 10 : 0;

  res.json({
    totalPresent,
    totalAbsent,
    totalLate,
    totalMarked,
    percentage,
    monthly,
    recent,
  });
});

// ============================================================
// WHATSAPP / SMS ALERTS CENTER DATA
// ============================================================

app.get('/api/alerts/data', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rawDate = safeStr(req.query.date, 12);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : new Date().toISOString().slice(0, 10);

  const absentStudents = db
    .prepare(
      `SELECT s.id, s.student_code, s.roll_no, s.name, s.class_name, s.section,
              s.father_name, s.phone, a.note
       FROM attendance a
       JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
       WHERE a.school_id = ? AND a.att_date = ? AND a.status = 'absent'
       ORDER BY s.class_name, CAST(s.roll_no AS INTEGER), s.name`
    )
    .all(schoolId, date);

  const dueStudents = db
    .prepare(
      `SELECT id, student_code, roll_no, name, class_name, section, father_name, phone, fee_due, fee_due_note
       FROM students
       WHERE school_id = ? AND fee_due > 0
       ORDER BY fee_due DESC, class_name, CAST(roll_no AS INTEGER)`
    )
    .all(schoolId);

  const recentNotices = db
    .prepare(
      `SELECT id, title, body, category, audience, notice_date, created_by, created_at
       FROM notices
       WHERE school_id = ?
       ORDER BY notice_date DESC, id DESC
       LIMIT 20`
    )
    .all(schoolId);

  const allStudentsWithPhone = db
    .prepare(
      `SELECT id, name, class_name, section, roll_no, phone
       FROM students
       WHERE school_id = ? AND TRIM(phone) != ''
       ORDER BY class_name, CAST(roll_no AS INTEGER), name`
    )
    .all(schoolId);

  res.json({
    date,
    absentStudents,
    dueStudents,
    recentNotices,
    allStudentsWithPhone,
  });
});

// ============================================================
// HOLIDAY CALENDAR
// ============================================================

app.get('/api/holidays', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const year = safeStr(req.query.year, 4);
  const month = safeStr(req.query.month, 7);
  if (/^\d{4}-\d{2}$/.test(month)) {
    const rows = db
      .prepare(
        `SELECT * FROM holidays
         WHERE school_id = ?
           AND (SUBSTR(holiday_date, 1, 7) = ? OR (end_date != '' AND SUBSTR(holiday_date, 1, 7) <= ? AND SUBSTR(end_date, 1, 7) >= ?))
         ORDER BY holiday_date ASC, id ASC`
      )
      .all(schoolId, month, month, month);
    res.json(rows);
    return;
  }
  if (/^\d{4}$/.test(year)) {
    const rows = db
      .prepare(
        `SELECT * FROM holidays
         WHERE school_id = ? AND SUBSTR(holiday_date, 1, 4) = ?
         ORDER BY holiday_date ASC, id ASC`
      )
      .all(schoolId, year);
    res.json(rows);
    return;
  }
  const rows = db
    .prepare('SELECT * FROM holidays WHERE school_id = ? ORDER BY holiday_date ASC, id ASC')
    .all(schoolId);
  res.json(rows);
});

app.get('/api/holidays/check', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rawDate = safeStr(req.query.date, 12);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    res.json({ isHoliday: false, holidays: [] });
    return;
  }
  const holidays = db
    .prepare(
      `SELECT * FROM holidays
       WHERE school_id = ?
         AND (holiday_date = ? OR (end_date != '' AND holiday_date <= ? AND end_date >= ?))
       ORDER BY holiday_date ASC`
    )
    .all(schoolId, rawDate, rawDate, rawDate);
  res.json({ isHoliday: holidays.length > 0, holidays });
});

app.post('/api/holidays', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const holidayDate = safeStr(req.body?.holiday_date, 12);
  const rawEndDate = safeStr(req.body?.end_date, 12);
  const title = safeStr(req.body?.title, 160);
  const allowedTypes = new Set(['holiday', 'festival', 'exam_break', 'vacation', 'event']);
  const rawType = safeStr(req.body?.holiday_type, 24);
  const holidayType = allowedTypes.has(rawType) ? rawType : 'holiday';
  const description = safeStr(req.body?.description, 400);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(holidayDate) || !title) {
    res.status(400).json({ error: 'Valid date and title are required.' });
    return;
  }
  const endDate = rawEndDate && /^\d{4}-\d{2}-\d{2}$/.test(rawEndDate) && rawEndDate >= holidayDate
    ? rawEndDate
    : '';
  const now = new Date().toISOString();
  try {
    const info = db
      .prepare(
        `INSERT INTO holidays (school_id, holiday_date, end_date, title, holiday_type, description, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(user.school_id, holidayDate, endDate, title, holidayType, description, user.name, now);
    const created = db
      .prepare('SELECT * FROM holidays WHERE id = ? AND school_id = ?')
      .get(info.lastInsertRowid, user.school_id);
    res.status(201).json(created);
  } catch {
    res.status(409).json({ error: 'This holiday already exists on that date.' });
  }
});

app.delete('/api/holidays/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid holiday ID.' });
    return;
  }
  db.prepare('DELETE FROM holidays WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

// ============================================================
// EXAM ROUTINE OVERVIEW & SEAT PLAN ROOMS
// ============================================================

app.get('/api/exam-schedules/all', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const term = safeStr(req.query.exam_term, 20);
  const allowedTerms = new Set(['first_term', 'second_term', 'annual']);
  const rows = allowedTerms.has(term)
    ? db
        .prepare('SELECT * FROM exam_schedules WHERE school_id = ? AND exam_term = ? ORDER BY class_name ASC')
        .all(schoolId, term)
    : db
        .prepare('SELECT * FROM exam_schedules WHERE school_id = ? ORDER BY exam_term ASC, class_name ASC')
        .all(schoolId);
  const formatted = (rows as Array<Record<string, unknown>>).map((r) => {
    let parsedRows: unknown[] = [];
    try {
      const raw = JSON.parse(String(r.rows_json || '[]'));
      if (Array.isArray(raw)) parsedRows = raw;
    } catch {
      parsedRows = [];
    }
    return {
      class_name: r.class_name,
      exam_term: r.exam_term,
      exam_title: r.exam_title || '',
      section_name: r.section_name || '',
      room_no: r.room_no || '',
      result_date: r.result_date || '',
      exam_center: r.exam_center || '',
      reporting_time: r.reporting_time || '',
      instructions: r.instructions || '',
      rows: parsedRows,
    };
  });
  res.json(formatted);
});

app.get('/api/exam-rooms', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const term = safeStr(req.query.exam_term, 20);
  const allowedTerms = new Set(['first_term', 'second_term', 'annual']);
  const rows = allowedTerms.has(term)
    ? db
        .prepare('SELECT * FROM exam_rooms WHERE school_id = ? AND exam_term = ? ORDER BY room_no ASC')
        .all(schoolId, term)
    : db
        .prepare('SELECT * FROM exam_rooms WHERE school_id = ? ORDER BY exam_term ASC, room_no ASC')
        .all(schoolId);
  res.json(rows);
});

app.post('/api/exam-rooms', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const allowedTerms = new Set(['first_term', 'second_term', 'annual']);
  const rawTerm = safeStr(req.body?.exam_term, 20);
  const examTerm = allowedTerms.has(rawTerm) ? rawTerm : 'first_term';
  const roomNo = safeStr(req.body?.room_no, 30);
  const roomName = safeStr(req.body?.room_name, 100);
  const capacity = Math.min(200, Math.max(1, Math.floor(Number(req.body?.capacity) || 30)));
  const classesCsv = safeStr(req.body?.classes_csv, 400);
  const invigilatorName = safeStr(req.body?.invigilator_name, 120);
  const notes = safeStr(req.body?.notes, 240);

  if (!roomNo) {
    res.status(400).json({ error: 'Room number is required.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO exam_rooms (school_id, exam_term, room_no, room_name, capacity, classes_csv, invigilator_name, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, exam_term, room_no) DO UPDATE SET
       room_name = excluded.room_name,
       capacity = excluded.capacity,
       classes_csv = excluded.classes_csv,
       invigilator_name = excluded.invigilator_name,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(schoolId, examTerm, roomNo, roomName, capacity, classesCsv, invigilatorName, notes, now);

  const saved = db
    .prepare('SELECT * FROM exam_rooms WHERE school_id = ? AND exam_term = ? AND room_no = ?')
    .get(schoolId, examTerm, roomNo);
  res.status(201).json(saved);
});

app.delete('/api/exam-rooms/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  db.prepare('DELETE FROM exam_rooms WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

// ============================================================
// AUDIT LOGS / ACTIVITY HISTORY (ADMIN ONLY)
// ============================================================

app.get('/api/audit-logs', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const moduleFilter = safeStr(req.query.module, 40);
  const actionFilter = safeStr(req.query.action, 20).toUpperCase();
  const q = safeStr(req.query.q, 80).toLowerCase();
  const maxRows = Math.min(500, Math.max(10, Number(req.query.limit) || 200));

  const conditions: string[] = ['school_id = ?'];
  const params: unknown[] = [schoolId];

  if (moduleFilter && moduleFilter !== 'all') {
    conditions.push('module = ?');
    params.push(moduleFilter);
  }
  if (actionFilter && actionFilter !== 'ALL') {
    conditions.push('action = ?');
    params.push(actionFilter);
  }
  if (q) {
    conditions.push('(LOWER(actor_name) LIKE ? OR LOWER(target_label) LIKE ? OR LOWER(details) LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  params.push(maxRows);

  const rows = db
    .prepare(`SELECT * FROM audit_logs WHERE ${conditions.join(' AND ')} ORDER BY id DESC LIMIT ?`)
    .all(...params);
  res.json(rows);
});

// ============================================================
// FEE DUE REPORT & CLASS FEE STRUCTURES
// ============================================================

app.get('/api/fees/due-report', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const classStudents = db
    .prepare(
      `SELECT class_name,
              COUNT(*) as total_students,
              SUM(CASE WHEN fee_due > 0 THEN 1 ELSE 0 END) as due_students,
              COALESCE(SUM(fee_due), 0) as total_due
       FROM students
       WHERE school_id = ?
       GROUP BY class_name
       ORDER BY class_name ASC`
    )
    .all(schoolId) as Array<{ class_name: string; total_students: number; due_students: number; total_due: number }>;

  const feeByClass = db
    .prepare(
      `SELECT s.class_name,
              COALESCE(SUM(f.total_amount), 0) as total_collected,
              COALESCE(SUM(f.discount_amount), 0) as total_discount
       FROM fees f
       JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
       WHERE f.school_id = ?
       GROUP BY s.class_name`
    )
    .all(schoolId) as Array<{ class_name: string; total_collected: number; total_discount: number }>;

  const feeMap = new Map(feeByClass.map((r) => [r.class_name, r]));
  const classSummary = classStudents.map((c) => {
    const f = feeMap.get(c.class_name);
    return {
      class_name: c.class_name,
      total_students: Number(c.total_students || 0),
      due_students: Number(c.due_students || 0),
      total_due: Number(c.total_due || 0),
      total_collected: Number(f?.total_collected || 0),
      total_discount: Number(f?.total_discount || 0),
    };
  });

  const dueStudents = db
    .prepare(
      `SELECT id, student_code, roll_no, name, class_name, section, father_name, phone, fee_due, fee_due_note
       FROM students
       WHERE school_id = ? AND fee_due > 0
       ORDER BY class_name ASC, CAST(roll_no AS INTEGER) ASC, name ASC`
    )
    .all(schoolId);

  const totals = classSummary.reduce(
    (acc, r) => ({
      totalStudents: acc.totalStudents + r.total_students,
      totalDueStudents: acc.totalDueStudents + r.due_students,
      totalDueAmount: acc.totalDueAmount + r.total_due,
      totalCollected: acc.totalCollected + r.total_collected,
      totalDiscount: acc.totalDiscount + r.total_discount,
    }),
    { totalStudents: 0, totalDueStudents: 0, totalDueAmount: 0, totalCollected: 0, totalDiscount: 0 }
  );

  res.json({ classSummary, dueStudents, totals });
});

app.get('/api/fee-structures', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = db
    .prepare('SELECT * FROM class_fee_structures WHERE school_id = ? ORDER BY class_name ASC')
    .all(schoolId);
  res.json(rows);
});

app.put('/api/fee-structures', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const className = safeStr(req.body?.class_name, 50);
  if (!className) {
    res.status(400).json({ error: 'Class name is required.' });
    return;
  }
  const monthlyTuition = Math.max(0, Number(req.body?.monthly_tuition) || 0);
  const admissionFee = Math.max(0, Number(req.body?.admission_fee) || 0);
  const examFee = Math.max(0, Number(req.body?.exam_fee) || 0);
  const annualCharge = Math.max(0, Number(req.body?.annual_charge) || 0);
  const notes = safeStr(req.body?.notes, 200);
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO class_fee_structures (school_id, class_name, monthly_tuition, admission_fee, exam_fee, annual_charge, notes, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, class_name) DO UPDATE SET
       monthly_tuition = excluded.monthly_tuition,
       admission_fee = excluded.admission_fee,
       exam_fee = excluded.exam_fee,
       annual_charge = excluded.annual_charge,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(schoolId, className, monthlyTuition, admissionFee, examFee, annualCharge, notes, now);

  const saved = db
    .prepare('SELECT * FROM class_fee_structures WHERE school_id = ? AND class_name = ?')
    .get(schoolId, className);
  res.json(saved);
});

// ============================================================
// CLOUD BACKUP SCHEDULE & LAST BACKUP TIMESTAMP
// ============================================================

app.put('/api/cloud/schedule', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const allowedFreq = new Set(['manual', '30s', '15m', 'daily', 'weekly']);
  const current = getSchoolById(schoolId);
  const rawFreq = req.body?.cloud_backup_frequency;
  const freq = typeof rawFreq === 'string' && allowedFreq.has(rawFreq)
    ? rawFreq
    : (current?.cloud_backup_frequency || 'manual');
  const rawLast = req.body?.last_cloud_backup_at;
  const lastAt = typeof rawLast === 'string' && rawLast.trim()
    ? rawLast.trim().slice(0, 40)
    : (current?.last_cloud_backup_at || '');
  const autoBackup = req.body?.auto_cloud_backup !== undefined
    ? (req.body.auto_cloud_backup ? 1 : 0)
    : (current?.auto_cloud_backup ? 1 : 0);
  const now = new Date().toISOString();

  db.prepare(
    'UPDATE schools SET cloud_backup_frequency = ?, last_cloud_backup_at = ?, auto_cloud_backup = ?, updated_at = ? WHERE school_id = ?'
  ).run(freq, lastAt, autoBackup, now, schoolId);

  res.json({
    cloud_backup_frequency: freq,
    last_cloud_backup_at: lastAt,
    auto_cloud_backup: autoBackup,
  });
});

// ============================================================
// LIBRARY MANAGEMENT
// ============================================================

app.get('/api/library/books', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = db
    .prepare('SELECT * FROM library_books WHERE school_id = ? ORDER BY title ASC, id DESC')
    .all(schoolId);
  res.json(rows);
});

app.post('/api/library/books', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const bookCode = safeStr(req.body?.book_code, 40).toUpperCase();
  const title = safeStr(req.body?.title, 180);
  const author = safeStr(req.body?.author, 140);
  const category = safeStr(req.body?.category, 80) || 'General';
  const isbn = safeStr(req.body?.isbn, 40);
  const shelfNo = safeStr(req.body?.shelf_no, 40);
  const totalCopies = Math.min(5000, Math.max(1, Math.floor(Number(req.body?.total_copies) || 1)));
  const notes = safeStr(req.body?.notes, 240);

  if (!bookCode || !title) {
    res.status(400).json({ error: 'Book code and title are required.' });
    return;
  }

  const now = new Date().toISOString();
  try {
    const info = db
      .prepare(
        `INSERT INTO library_books (
          school_id, book_code, title, author, category, isbn, shelf_no, total_copies, available_copies, notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(schoolId, bookCode, title, author, category, isbn, shelfNo, totalCopies, totalCopies, notes, now);
    const created = db
      .prepare('SELECT * FROM library_books WHERE id = ? AND school_id = ?')
      .get(info.lastInsertRowid, schoolId);
    res.status(201).json(created);
  } catch {
    res.status(409).json({ error: 'A book with this code already exists.' });
  }
});

app.delete('/api/library/books/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid book ID.' });
    return;
  }
  db.prepare('DELETE FROM library_books WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

app.get('/api/library/issues', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  if (user.role === 'student') {
    const rows = db
      .prepare(
        `SELECT i.*, b.title as book_title, b.book_code
         FROM library_issues i
         JOIN library_books b ON b.id = i.book_id AND b.school_id = i.school_id
         WHERE i.school_id = ? AND i.borrower_role = 'student' AND i.borrower_id = ?
         ORDER BY i.status ASC, i.due_date ASC, i.id DESC`
      )
      .all(schoolId, user.id);
    res.json(rows);
    return;
  }
  const rows = db
    .prepare(
      `SELECT i.*, b.title as book_title, b.book_code
       FROM library_issues i
       JOIN library_books b ON b.id = i.book_id AND b.school_id = i.school_id
       WHERE i.school_id = ?
       ORDER BY i.status ASC, i.due_date ASC, i.id DESC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/library/issues', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  const bookId = Number(req.body?.book_id);
  const borrowerRole = req.body?.borrower_role === 'teacher' ? 'teacher' : 'student';
  const borrowerId = Number(req.body?.borrower_id);
  const issueDate = safeStr(req.body?.issue_date, 12) || new Date().toISOString().slice(0, 10);
  const dueDate = safeStr(req.body?.due_date, 12);
  const notes = safeStr(req.body?.notes, 240);

  if (!Number.isInteger(bookId) || bookId <= 0 || !Number.isInteger(borrowerId) || borrowerId <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    res.status(400).json({ error: 'Book, borrower, and valid due date are required.' });
    return;
  }

  const book = db
    .prepare('SELECT id, available_copies FROM library_books WHERE id = ? AND school_id = ?')
    .get(bookId, schoolId) as { id: number; available_copies: number } | undefined;
  if (!book) {
    res.status(404).json({ error: 'Book not found.' });
    return;
  }
  if (book.available_copies <= 0) {
    res.status(400).json({ error: 'No copies currently available.' });
    return;
  }

  const borrower = borrowerRole === 'teacher'
    ? (db.prepare('SELECT name, teacher_code as code FROM teachers WHERE id = ? AND school_id = ?').get(borrowerId, schoolId) as { name: string; code: string } | undefined)
    : (db.prepare('SELECT name, student_code as code FROM students WHERE id = ? AND school_id = ?').get(borrowerId, schoolId) as { name: string; code: string } | undefined);
  if (!borrower) {
    res.status(404).json({ error: 'Borrower not found in this school.' });
    return;
  }

  const now = new Date().toISOString();
  let insertedId: number | bigint = 0;
  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO library_issues (
          school_id, book_id, borrower_role, borrower_id, borrower_name, borrower_code,
          issue_date, due_date, status, notes, issued_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?)`
      )
      .run(schoolId, bookId, borrowerRole, borrowerId, borrower.name, borrower.code, issueDate, dueDate, notes, user.name, now);
    insertedId = info.lastInsertRowid;
    db.prepare('UPDATE library_books SET available_copies = MAX(0, available_copies - 1) WHERE id = ? AND school_id = ?')
      .run(bookId, schoolId);
  });
  tx();

  const created = db
    .prepare(
      `SELECT i.*, b.title as book_title, b.book_code
       FROM library_issues i
       JOIN library_books b ON b.id = i.book_id AND b.school_id = i.school_id
       WHERE i.id = ? AND i.school_id = ?`
    )
    .get(insertedId, schoolId);
  res.status(201).json(created);
});

app.put('/api/library/issues/:id/return', requireAuth, requireRole('admin', 'teacher'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const id = Number(req.params.id);
  const fineAmount = Math.max(0, Number(req.body?.fine_amount) || 0);
  const returnDate = safeStr(req.body?.return_date, 12) || new Date().toISOString().slice(0, 10);

  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid issue ID.' });
    return;
  }

  const issue = db
    .prepare('SELECT id, book_id, status FROM library_issues WHERE id = ? AND school_id = ?')
    .get(id, schoolId) as { id: number; book_id: number; status: string } | undefined;
  if (!issue) {
    res.status(404).json({ error: 'Issue record not found.' });
    return;
  }
  if (issue.status === 'returned') {
    res.status(400).json({ error: 'Book already returned.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE library_issues
       SET status = 'returned', return_date = ?, fine_amount = ?
       WHERE id = ? AND school_id = ?`
    ).run(returnDate, fineAmount, id, schoolId);
    db.prepare(
      `UPDATE library_books
       SET available_copies = MIN(total_copies, available_copies + 1)
       WHERE id = ? AND school_id = ?`
    ).run(issue.book_id, schoolId);
  });
  tx();

  res.json({ success: true });
});

// ============================================================
// TRANSPORT & BUS ROUTES
// ============================================================

app.get('/api/transport/routes', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM transport_allocations a WHERE a.route_id = r.id AND a.school_id = r.school_id) as student_count
       FROM transport_routes r
       WHERE r.school_id = ?
       ORDER BY r.route_name ASC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/transport/routes', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const routeName = safeStr(req.body?.route_name, 120);
  const vehicleNo = safeStr(req.body?.vehicle_no, 50);
  const driverName = safeStr(req.body?.driver_name, 120);
  const driverPhone = safeStr(req.body?.driver_phone, 30);
  const monthlyFare = Math.max(0, Number(req.body?.monthly_fare) || 0);
  const stops = safeStr(req.body?.stops, 400);
  const departureTime = safeStr(req.body?.departure_time, 40);
  const notes = safeStr(req.body?.notes, 240);

  if (!routeName) {
    res.status(400).json({ error: 'Route name is required.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO transport_routes (
      school_id, route_name, vehicle_no, driver_name, driver_phone, monthly_fare, stops, departure_time, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, route_name) DO UPDATE SET
       vehicle_no = excluded.vehicle_no,
       driver_name = excluded.driver_name,
       driver_phone = excluded.driver_phone,
       monthly_fare = excluded.monthly_fare,
       stops = excluded.stops,
       departure_time = excluded.departure_time,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(schoolId, routeName, vehicleNo, driverName, driverPhone, monthlyFare, stops, departureTime, notes, now);

  const saved = db
    .prepare('SELECT * FROM transport_routes WHERE school_id = ? AND route_name = ?')
    .get(schoolId, routeName);
  res.status(201).json(saved);
});

app.delete('/api/transport/routes/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid route ID.' });
    return;
  }
  db.prepare('DELETE FROM transport_routes WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

app.get('/api/transport/allocations', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  if (user.role === 'student') {
    const rows = db
      .prepare(
        `SELECT a.*, r.route_name, r.vehicle_no, s.name as student_name, s.student_code, s.roll_no, s.class_name, s.phone
         FROM transport_allocations a
         JOIN transport_routes r ON r.id = a.route_id AND r.school_id = a.school_id
         JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
         WHERE a.school_id = ? AND a.student_id = ?`
      )
      .all(schoolId, user.id);
    res.json(rows);
    return;
  }
  const rows = db
    .prepare(
      `SELECT a.*, r.route_name, r.vehicle_no, s.name as student_name, s.student_code, s.roll_no, s.class_name, s.phone
       FROM transport_allocations a
       JOIN transport_routes r ON r.id = a.route_id AND r.school_id = a.school_id
       JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
       WHERE a.school_id = ?
       ORDER BY r.route_name ASC, s.class_name ASC, CAST(s.roll_no AS INTEGER) ASC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/transport/allocations', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const routeId = Number(req.body?.route_id);
  const studentId = Number(req.body?.student_id);
  const pickupStop = safeStr(req.body?.pickup_stop, 120);
  const monthlyFare = Math.max(0, Number(req.body?.monthly_fare) || 0);
  const notes = safeStr(req.body?.notes, 200);

  if (!Number.isInteger(routeId) || routeId <= 0 || !Number.isInteger(studentId) || studentId <= 0) {
    res.status(400).json({ error: 'Route and student are required.' });
    return;
  }

  const routeExists = db.prepare('SELECT id, monthly_fare FROM transport_routes WHERE id = ? AND school_id = ?').get(routeId, schoolId) as { id: number; monthly_fare: number } | undefined;
  const stuExists = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(studentId, schoolId);
  if (!routeExists || !stuExists) {
    res.status(404).json({ error: 'Route or student not found.' });
    return;
  }

  const fareToUse = monthlyFare > 0 ? monthlyFare : Number(routeExists.monthly_fare || 0);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO transport_allocations (school_id, route_id, student_id, pickup_stop, monthly_fare, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, student_id) DO UPDATE SET
       route_id = excluded.route_id,
       pickup_stop = excluded.pickup_stop,
       monthly_fare = excluded.monthly_fare,
       notes = excluded.notes`
  ).run(schoolId, routeId, studentId, pickupStop, fareToUse, notes, now);

  res.status(201).json({ success: true });
});

app.delete('/api/transport/allocations/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid allocation ID.' });
    return;
  }
  db.prepare('DELETE FROM transport_allocations WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

// ============================================================
// HOSTEL MANAGEMENT
// ============================================================

app.get('/api/hostel/rooms', requireAuth, (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const rows = db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM hostel_allocations a WHERE a.room_id = r.id AND a.school_id = r.school_id) as occupied_count
       FROM hostel_rooms r
       WHERE r.school_id = ?
       ORDER BY r.hostel_name ASC, r.room_no ASC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/hostel/rooms', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const hostelName = safeStr(req.body?.hostel_name, 120);
  const roomNo = safeStr(req.body?.room_no, 30);
  const allowedTypes = new Set(['Boys', 'Girls', 'Staff']);
  const rawType = safeStr(req.body?.room_type, 20);
  const roomType = allowedTypes.has(rawType) ? rawType : 'Boys';
  const capacity = Math.min(50, Math.max(1, Math.floor(Number(req.body?.capacity) || 4)));
  const monthlyFee = Math.max(0, Number(req.body?.monthly_fee) || 0);
  const wardenName = safeStr(req.body?.warden_name, 120);
  const notes = safeStr(req.body?.notes, 240);

  if (!hostelName || !roomNo) {
    res.status(400).json({ error: 'Hostel name and room number are required.' });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO hostel_rooms (
      school_id, hostel_name, room_no, room_type, capacity, monthly_fee, warden_name, notes, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, hostel_name, room_no) DO UPDATE SET
       room_type = excluded.room_type,
       capacity = excluded.capacity,
       monthly_fee = excluded.monthly_fee,
       warden_name = excluded.warden_name,
       notes = excluded.notes,
       updated_at = excluded.updated_at`
  ).run(schoolId, hostelName, roomNo, roomType, capacity, monthlyFee, wardenName, notes, now);

  const saved = db
    .prepare('SELECT * FROM hostel_rooms WHERE school_id = ? AND hostel_name = ? AND room_no = ?')
    .get(schoolId, hostelName, roomNo);
  res.status(201).json(saved);
});

app.delete('/api/hostel/rooms/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid room ID.' });
    return;
  }
  db.prepare('DELETE FROM hostel_rooms WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

app.get('/api/hostel/allocations', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const schoolId = user.school_id;
  if (user.role === 'student') {
    const rows = db
      .prepare(
        `SELECT a.*, r.hostel_name, r.room_no, r.room_type, s.name as student_name, s.student_code, s.roll_no, s.class_name, s.phone
         FROM hostel_allocations a
         JOIN hostel_rooms r ON r.id = a.room_id AND r.school_id = a.school_id
         JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
         WHERE a.school_id = ? AND a.student_id = ?`
      )
      .all(schoolId, user.id);
    res.json(rows);
    return;
  }
  const rows = db
    .prepare(
      `SELECT a.*, r.hostel_name, r.room_no, r.room_type, s.name as student_name, s.student_code, s.roll_no, s.class_name, s.phone
       FROM hostel_allocations a
       JOIN hostel_rooms r ON r.id = a.room_id AND r.school_id = a.school_id
       JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
       WHERE a.school_id = ?
       ORDER BY r.hostel_name ASC, r.room_no ASC, a.bed_no ASC`
    )
    .all(schoolId);
  res.json(rows);
});

app.post('/api/hostel/allocations', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const schoolId = req.authUser!.school_id;
  const roomId = Number(req.body?.room_id);
  const studentId = Number(req.body?.student_id);
  const bedNo = safeStr(req.body?.bed_no, 20);
  const joinDate = safeStr(req.body?.join_date, 12) || new Date().toISOString().slice(0, 10);
  const monthlyFee = Math.max(0, Number(req.body?.monthly_fee) || 0);
  const notes = safeStr(req.body?.notes, 200);

  if (!Number.isInteger(roomId) || roomId <= 0 || !Number.isInteger(studentId) || studentId <= 0) {
    res.status(400).json({ error: 'Hostel room and student are required.' });
    return;
  }

  const room = db
    .prepare(
      `SELECT r.id, r.capacity, r.monthly_fee,
              (SELECT COUNT(*) FROM hostel_allocations a WHERE a.room_id = r.id AND a.school_id = r.school_id AND a.student_id != ?) as other_count
       FROM hostel_rooms r WHERE r.id = ? AND r.school_id = ?`
    )
    .get(studentId, roomId, schoolId) as { id: number; capacity: number; monthly_fee: number; other_count: number } | undefined;
  const stuExists = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(studentId, schoolId);
  if (!room || !stuExists) {
    res.status(404).json({ error: 'Room or student not found.' });
    return;
  }
  if (room.other_count >= room.capacity) {
    res.status(400).json({ error: 'This room is already full.' });
    return;
  }

  const feeToUse = monthlyFee > 0 ? monthlyFee : Number(room.monthly_fee || 0);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO hostel_allocations (school_id, room_id, student_id, bed_no, join_date, monthly_fee, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(school_id, student_id) DO UPDATE SET
       room_id = excluded.room_id,
       bed_no = excluded.bed_no,
       join_date = excluded.join_date,
       monthly_fee = excluded.monthly_fee,
       notes = excluded.notes`
  ).run(schoolId, roomId, studentId, bedNo, joinDate, feeToUse, notes, now);

  res.status(201).json({ success: true });
});

app.delete('/api/hostel/allocations/:id', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid allocation ID.' });
    return;
  }
  db.prepare('DELETE FROM hostel_allocations WHERE id = ? AND school_id = ?').run(id, req.authUser!.school_id);
  res.json({ success: true });
});

app.all('/healthz', (req, res) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (req.method === 'HEAD') {
    res.status(200).end();
    return;
  }
  res.status(200).json({ ok: true, ts: Date.now() });
});

// ============================================================
// VITE / STATIC SERVING
// ============================================================

async function startServer(): Promise<void> {
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && Boolean(process.env.K_SERVICE));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`import "/@vite/env";
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document
      .querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`)
      .forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
const dataMap = new Map();
export function createHotContext(ownerPath) {
  if (!dataMap.has(ownerPath)) {
    dataMap.set(ownerPath, {});
  }
  return {
    get data() {
      return dataMap.get(ownerPath);
    },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}
export class ErrorOverlay {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const srcAssetsDir = path.resolve(process.cwd(), 'src/assets');
    app.use('/src/assets', express.static(srcAssetsDir));
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  await initSupabasePostgres();

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Multi-Tenant School Management Server running on http://localhost:${PORT}`);
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 0;

  let shuttingDown = false;
  const handleShutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}; flushing database before shutdown...`);
    try {
      await flushSupabaseBeforeExit();
    } catch {
      // ignore flush errors during shutdown
    }
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on('SIGTERM', () => {
    void handleShutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void handleShutdown('SIGINT');
  });
}

startServer();
