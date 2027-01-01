import crypto from 'node:crypto';
import type { Express, Request } from 'express';
import {
  SUPER_ADMIN_SCHOOL_ID,
  getEnvSuperAdminPasscode,
  getEnvSuperAdminUsername,
  hashPassword,
  requireAuth,
  requireRole,
  setSessionCookie,
  signToken,
  timingSafeEqualStr,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  db,
  generateNextSchoolId,
  getSchoolById,
  isSchoolSubscriptionActive,
  normalizeSchoolId,
} from './db.ts';
import {
  getSupabaseDatabaseStatus,
  isSupabaseBootstrapBlocked,
  syncChangedTablesToSupabase,
} from './supabasePostgres.ts';

function safeStr(val: unknown, maxLen = 500): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function safeLogoUrl(val: unknown): string {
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
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed.slice(0, 500);
  }
  return '';
}

export interface OwnerContactInfo {
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
  note: string;
}

function readOwnerContact(): OwnerContactInfo {
  try {
    const row = db
      .prepare("SELECT value FROM system_config WHERE key = 'owner_contact'")
      .get() as { value?: string } | undefined;
    if (!row?.value) {
      return { name: '', phone: '', whatsapp: '', email: '', note: '' };
    }
    const parsed = JSON.parse(row.value) as Partial<OwnerContactInfo>;
    return {
      name: safeStr(parsed.name, 100),
      phone: safeStr(parsed.phone, 40),
      whatsapp: safeStr(parsed.whatsapp, 40),
      email: safeStr(parsed.email, 120),
      note: safeStr(parsed.note, 300),
    };
  } catch {
    return { name: '', phone: '', whatsapp: '', email: '', note: '' };
  }
}

export interface SubscriptionBillingConfig {
  currency: 'INR' | 'BDT';
  monthly_fee: number;
  half_yearly_fee: number;
  yearly_fee: number;
  upi_id: string;
  upi_payee_name: string;
  qr_image_url: string;
  payment_note: string;
}

const VALID_BILLING_CYCLES = new Set(['monthly', 'half_yearly', 'yearly']);
const CYCLE_DAYS: Record<'monthly' | 'half_yearly' | 'yearly', number> = {
  monthly: 30,
  half_yearly: 180,
  yearly: 365,
};
const CYCLE_LABELS: Record<'monthly' | 'half_yearly' | 'yearly', string> = {
  monthly: 'Monthly Plan (30 Days)',
  half_yearly: 'Half-Yearly Plan (180 Days)',
  yearly: 'Yearly Plan (365 Days)',
};

function normalizeBillingCycle(raw: unknown): 'monthly' | 'half_yearly' | 'yearly' {
  return typeof raw === 'string' && VALID_BILLING_CYCLES.has(raw)
    ? (raw as 'monthly' | 'half_yearly' | 'yearly')
    : 'yearly';
}

function sanitizeMoney(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(10_000_000, Math.round(n * 100) / 100);
}

function readSubscriptionBilling(): SubscriptionBillingConfig {
  try {
    const row = db
      .prepare("SELECT value FROM system_config WHERE key = 'subscription_billing'")
      .get() as { value?: string } | undefined;
    if (!row?.value) {
      return {
        currency: 'INR',
        monthly_fee: 0,
        half_yearly_fee: 0,
        yearly_fee: 0,
        upi_id: '',
        upi_payee_name: '',
        qr_image_url: '',
        payment_note: '',
      };
    }
    const parsed = JSON.parse(row.value) as Partial<SubscriptionBillingConfig>;
    return {
      currency: parsed.currency === 'BDT' ? 'BDT' : 'INR',
      monthly_fee: sanitizeMoney(parsed.monthly_fee),
      half_yearly_fee: sanitizeMoney(parsed.half_yearly_fee),
      yearly_fee: sanitizeMoney(parsed.yearly_fee),
      upi_id: safeStr(parsed.upi_id, 120),
      upi_payee_name: safeStr(parsed.upi_payee_name, 120),
      qr_image_url: safeLogoUrl(parsed.qr_image_url),
      payment_note: safeStr(parsed.payment_note, 400),
    };
  } catch {
    return {
      currency: 'INR',
      monthly_fee: 0,
      half_yearly_fee: 0,
      yearly_fee: 0,
      upi_id: '',
      upi_payee_name: '',
      qr_image_url: '',
      payment_note: '',
    };
  }
}

export function registerSuperAdminRoutes(
  app: Express,
  helpers: {
    checkPublicRateLimit: (key: string, maxRequests?: number, windowMs?: number) => boolean;
    clearRateLimitKey: (key: string) => void;
    getClientIp: (req: Request) => string;
  }
): void {
  const { checkPublicRateLimit, clearRateLimitKey, getClientIp } = helpers;

  app.get('/api/public/owner-contact', (_req, res) => {
    res.json(readOwnerContact());
  });

  app.get('/api/super-admin/database-status', requireAuth, requireRole('super_admin'), (_req, res) => {
    res.json(getSupabaseDatabaseStatus());
  });

  app.put('/api/super-admin/owner-contact', requireAuth, requireRole('super_admin'), (req, res) => {
    const name = safeStr(req.body?.name, 100);
    const phone = safeStr(req.body?.phone, 40);
    const whatsapp = safeStr(req.body?.whatsapp, 40);
    const email = safeStr(req.body?.email, 120).toLowerCase();
    const note = safeStr(req.body?.note, 300);

    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid contact email address.' });
      return;
    }
    if (phone && phone.replace(/\D/g, '').length < 6) {
      res.status(400).json({ error: 'Please enter a valid mobile number.' });
      return;
    }
    if (whatsapp && whatsapp.replace(/\D/g, '').length < 6) {
      res.status(400).json({ error: 'Please enter a valid WhatsApp number.' });
      return;
    }

    const nextContact: OwnerContactInfo = { name, phone, whatsapp, email, note };
    db.prepare(
      "INSERT INTO system_config (key, value) VALUES ('owner_contact', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(JSON.stringify(nextContact));

    res.json(nextContact);
  });

  app.get('/api/public/subscription-billing', (_req, res) => {
    res.json(readSubscriptionBilling());
  });

  app.put('/api/super-admin/subscription-billing', requireAuth, requireRole('super_admin'), (req, res) => {
    const currency: 'INR' | 'BDT' = req.body?.currency === 'BDT' ? 'BDT' : 'INR';
    const monthly_fee = sanitizeMoney(req.body?.monthly_fee);
    const half_yearly_fee = sanitizeMoney(req.body?.half_yearly_fee);
    const yearly_fee = sanitizeMoney(req.body?.yearly_fee);
    const upi_id = safeStr(req.body?.upi_id, 120);
    const upi_payee_name = safeStr(req.body?.upi_payee_name, 120);
    const qr_image_url =
      req.body?.qr_image_url === '' ? '' : safeLogoUrl(req.body?.qr_image_url);
    const payment_note = safeStr(req.body?.payment_note, 400);

    if (upi_id && !/^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(upi_id)) {
      res.status(400).json({ error: 'Please enter a valid UPI ID (e.g. name@upi).' });
      return;
    }

    const nextConfig: SubscriptionBillingConfig = {
      currency,
      monthly_fee,
      half_yearly_fee,
      yearly_fee,
      upi_id,
      upi_payee_name,
      qr_image_url,
      payment_note,
    };

    db.prepare(
      "INSERT INTO system_config (key, value) VALUES ('subscription_billing', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(JSON.stringify(nextConfig));

    res.json(nextConfig);
  });

  app.get('/api/subscription/my-payments', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.authUser!.school_id;
    const school = getSchoolById(schoolId);
    const billing = readSubscriptionBilling();
    const payments = db
      .prepare('SELECT * FROM subscription_payment_requests WHERE school_id = ? ORDER BY id DESC LIMIT 30')
      .all(schoolId);

    res.json({
      school_id: schoolId,
      school_name: school?.school_name || '',
      subscription_plan: school?.subscription_plan === 'trial' ? 'trial' : 'paid',
      subscription_fee: Number(school?.subscription_fee) || 0,
      billing_cycle: normalizeBillingCycle(school?.billing_cycle),
      expiry_date: school?.expiry_date || '',
      billing,
      payments,
    });
  });

  app.post('/api/subscription/payments', requireAuth, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.authUser!.school_id;
    const school = getSchoolById(schoolId);
    if (!school) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const billing = readSubscriptionBilling();
    const billingCycle = normalizeBillingCycle(req.body?.billing_cycle);
    const schoolCustomFee = sanitizeMoney(school.subscription_fee);
    const globalPlanFee =
      billingCycle === 'monthly'
        ? billing.monthly_fee
        : billingCycle === 'half_yearly'
        ? billing.half_yearly_fee
        : billing.yearly_fee;

    const requestedAmount = sanitizeMoney(req.body?.amount);
    const expectedAmount =
      schoolCustomFee > 0 && billingCycle === normalizeBillingCycle(school.billing_cycle)
        ? schoolCustomFee
        : globalPlanFee > 0
        ? globalPlanFee
        : requestedAmount;
    const finalAmount = expectedAmount > 0 ? expectedAmount : requestedAmount;

    const rawMonth = safeStr(req.body?.payment_month, 40);
    const now = new Date().toISOString();
    const ymCompact = now.slice(0, 7).replace('-', '');
    let paymentMonth = '';
    if (/^\d{4}-\d{2}$/.test(rawMonth)) {
      const [y, m] = rawMonth.split('-').map(Number);
      paymentMonth = new Date(Date.UTC(y, Math.max(0, m - 1), 1)).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
    } else if (rawMonth) {
      paymentMonth = rawMonth;
    } else {
      paymentMonth = new Date(now).toLocaleDateString('en-US', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }

    const rawRef = safeStr(req.body?.transaction_ref, 80);
    const payerNote = safeStr(req.body?.payer_note, 250);

    if (finalAmount <= 0) {
      res.status(400).json({ error: 'Please enter a valid payment amount greater than 0.' });
      return;
    }

    const receiptNo = `SUB-${ymCompact}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const finalRef = rawRef || receiptNo;

    if (rawRef) {
      const dup = db
        .prepare(
          "SELECT id FROM subscription_payment_requests WHERE school_id = ? AND LOWER(transaction_ref) = LOWER(?) AND status IN ('pending', 'approved') LIMIT 1"
        )
        .get(schoolId, rawRef);
      if (dup) {
        res.status(409).json({ error: 'This transaction reference has already been submitted.' });
        return;
      }
    }

    const daysRequested = CYCLE_DAYS[billingCycle];
    const planLabel = CYCLE_LABELS[billingCycle];
    const info = db
      .prepare(
        `INSERT INTO subscription_payment_requests (
          school_id, school_name, plan_label, billing_cycle, days_requested, amount,
          payment_month, receipt_no, transaction_ref, payer_note, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      )
      .run(
        schoolId,
        school.school_name || schoolId,
        planLabel,
        billingCycle,
        daysRequested,
        finalAmount,
        paymentMonth,
        receiptNo,
        finalRef,
        payerNote,
        now
      );

    const created = db
      .prepare('SELECT * FROM subscription_payment_requests WHERE id = ?')
      .get(info.lastInsertRowid);
    res.status(201).json(created);
  });

  app.get('/api/super-admin/subscription-payments', requireAuth, requireRole('super_admin'), (_req, res) => {
    const payments = db
      .prepare(
        `SELECT * FROM subscription_payment_requests
         ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END ASC, id DESC
         LIMIT 200`
      )
      .all() as Array<{ status: string; amount: number }>;

    let pendingCount = 0;
    let approvedTotal = 0;
    for (const p of payments) {
      if (p.status === 'pending') pendingCount += 1;
      if (p.status === 'approved') approvedTotal += Number(p.amount) || 0;
    }

    res.json({
      payments,
      pendingCount,
      approvedTotal,
      billing: readSubscriptionBilling(),
    });
  });

  app.post(
    '/api/super-admin/subscription-payments/:id/review',
    requireAuth,
    requireRole('super_admin'),
    async (req: AuthenticatedRequest, res) => {
      const paymentId = Number(req.params.id);
      if (!Number.isInteger(paymentId) || paymentId <= 0) {
        res.status(400).json({ error: 'Invalid payment request ID.' });
        return;
      }

      const action = safeStr(req.body?.action, 20);
      if (action !== 'approve' && action !== 'reject') {
        res.status(400).json({ error: 'Action must be approve or reject.' });
        return;
      }
      const adminNote = safeStr(req.body?.admin_note, 250);
      const reviewer = req.authUser?.code || 'superadmin';
      const now = new Date().toISOString();

      try {
        const result = db.transaction(() => {
          const payment = db
            .prepare('SELECT * FROM subscription_payment_requests WHERE id = ?')
            .get(paymentId) as
            | {
                id: number;
                school_id: string;
                days_requested: number;
                status: string;
                billing_cycle: string;
                amount: number;
              }
            | undefined;

          if (!payment) {
            return { error: 'Payment request not found.', status: 404 as const };
          }
          if (payment.status !== 'pending') {
            return { error: `This payment request is already ${payment.status}.`, status: 409 as const };
          }

          if (action === 'reject') {
            db.prepare(
              `UPDATE subscription_payment_requests
               SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = ?
               WHERE id = ? AND status = 'pending'`
            ).run(adminNote, reviewer, now, paymentId);
            return {
              status: 200 as const,
              payment: db.prepare('SELECT * FROM subscription_payment_requests WHERE id = ?').get(paymentId),
            };
          }

          const school = getSchoolById(payment.school_id);
          if (!school) {
            return { error: 'School not found.', status: 404 as const };
          }

          const rawDays = Number(req.body?.days);
          const days = Number.isFinite(rawDays) && rawDays > 0
            ? Math.min(3650, Math.max(1, Math.round(rawDays)))
            : Math.min(3650, Math.max(1, Math.round(Number(payment.days_requested) || 365)));

          const today = now.slice(0, 10);
          const existingExpiry =
            school.expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(school.expiry_date)
              ? school.expiry_date
              : '';
          const baseDate = existingExpiry && existingExpiry >= today ? existingExpiry : today;
          const nextExpiryDate = new Date(
            new Date(`${baseDate}T00:00:00Z`).getTime() + days * 24 * 60 * 60 * 1000
          )
            .toISOString()
            .slice(0, 10);

          db.prepare(
            `UPDATE schools
             SET subscription_status = 'Active', subscription_plan = 'paid',
                 billing_cycle = ?, expiry_date = ?, updated_at = ?
             WHERE school_id = ?`
          ).run(normalizeBillingCycle(payment.billing_cycle), nextExpiryDate, now, school.school_id);

          db.prepare(
            `UPDATE subscription_payment_requests
             SET status = 'approved', admin_note = ?, reviewed_by = ?, reviewed_at = ?
             WHERE id = ? AND status = 'pending'`
          ).run(adminNote, reviewer, now, paymentId);

          return {
            status: 200 as const,
            payment: db.prepare('SELECT * FROM subscription_payment_requests WHERE id = ?').get(paymentId),
            school_expiry_date: nextExpiryDate,
          };
        })();

        if ('error' in result) {
          res.status(result.status).json({ error: result.error });
          return;
        }
        await syncChangedTablesToSupabase();
        res.json(result);
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to process payment.' });
      }
    }
  );

  app.get('/api/super-admin/status', (_req, res) => {
    const envPass = getEnvSuperAdminPasscode();
    const envUserSet = Boolean(getEnvSuperAdminUsername());
    if (isSupabaseBootstrapBlocked()) {
      res.json({
        configured: true,
        usesEnvPasscode: Boolean(envPass),
        envUsernameSet: envUserSet,
        hasDbAccount: false,
        syncBlocked: true,
      });
      return;
    }
    const row = db
      .prepare('SELECT id, username, email, display_name FROM super_admin_credentials WHERE id = 1')
      .get() as { id: number; username: string; email: string; display_name: string } | undefined;
    res.json({
      configured: Boolean(envPass || row),
      usesEnvPasscode: Boolean(envPass),
      envUsernameSet: envUserSet,
      hasDbAccount: Boolean(row),
    });
  });

  app.post('/api/super-admin/bootstrap', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkPublicRateLimit(`super_bootstrap:${ip}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
      return;
    }

    if (isSupabaseBootstrapBlocked()) {
      res.status(503).json({ error: 'Database is temporarily unavailable. Please try again shortly.' });
      return;
    }

    if (getEnvSuperAdminPasscode()) {
      res.status(409).json({ error: 'Super Admin passcode is managed via server environment configuration.' });
      return;
    }

    const existing = db.prepare('SELECT id FROM super_admin_credentials WHERE id = 1').get();
    if (existing) {
      res.status(409).json({ error: 'Super Admin account is already configured.' });
      return;
    }

    const username = safeStr(req.body?.username, 60) || 'superadmin';
    const email = safeStr(req.body?.email, 120).toLowerCase();
    const displayName = safeStr(req.body?.displayName, 100) || 'Platform Super Admin';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Super Admin password must be at least 8 characters.' });
      return;
    }

    const now = new Date().toISOString();
    const hash = hashPassword(password);
    db.prepare(`
      INSERT INTO super_admin_credentials (id, username, email, display_name, password_hash, created_at)
      VALUES (1, ?, ?, ?, ?, ?)
    `).run(username, email, displayName, hash, now);

    await syncChangedTablesToSupabase();

    const user = {
      role: 'super_admin' as const,
      id: 1,
      school_id: SUPER_ADMIN_SCHOOL_ID,
      code: email || username,
      name: displayName,
    };
    const token = signToken(user);
    setSessionCookie(req, res, token);
    res.status(201).json({ token, user });
  });

  app.post('/api/super-admin/login', (req, res) => {
    const ip = getClientIp(req);
    const identifier = safeStr(req.body?.identifier, 120);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!checkPublicRateLimit(`super_login_ip:${ip}`, 30, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes.' });
      return;
    }
    if (!identifier || !password) {
      res.status(400).json({ error: 'Username/Email and password are required.' });
      return;
    }

    const userRateKey = `super_login_user:${ip}:${identifier.toLowerCase()}`;
    if (!checkPublicRateLimit(userRateKey, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many failed attempts. Please wait 15 minutes.' });
      return;
    }

    const envPass = getEnvSuperAdminPasscode();
    const envUserRaw = getEnvSuperAdminUsername();
    const envUserLower = envUserRaw.toLowerCase();
    const row = db
      .prepare('SELECT id, username, email, display_name, password_hash FROM super_admin_credentials WHERE id = 1')
      .get() as
      | { id: number; username: string; email: string; display_name: string; password_hash: string }
      | undefined;

    if (!envPass && !row) {
      res.status(400).json({ error: 'Super Admin account has not been set up yet.' });
      return;
    }

    const normalizedId = identifier.toLowerCase();
    const defaultEnvUser = envUserLower || 'superadmin';
    const envUserMatch = Boolean(envPass) && normalizedId === defaultEnvUser;
    const dbUsernameMatch = Boolean(row) && row!.username.toLowerCase() === normalizedId;
    const emailMatch = Boolean(row?.email) && row!.email.toLowerCase() === normalizedId;
    const idOk = row ? dbUsernameMatch || emailMatch || envUserMatch : normalizedId === defaultEnvUser;

    const envOk = Boolean(envPass) && timingSafeEqualStr(password, envPass);
    const dbOk = Boolean(row?.password_hash) && verifyPassword(password, row!.password_hash);
    if (!idOk || (!envOk && !dbOk)) {
      res.status(401).json({ error: 'Invalid Super Admin credentials.' });
      return;
    }

    clearRateLimitKey(userRateKey);
    const user = {
      role: 'super_admin' as const,
      id: 1,
      school_id: SUPER_ADMIN_SCHOOL_ID,
      code: emailMatch ? normalizedId : row?.username || envUserRaw || 'superadmin',
      name: row?.display_name || 'Platform Super Admin',
    };
    const token = signToken(user);
    setSessionCookie(req, res, token);
    res.json({ token, user });
  });

  app.get('/api/super-admin/overview', requireAuth, requireRole('super_admin'), (_req, res) => {
    const schools = db
      .prepare('SELECT school_id, school_name, subscription_status, subscription_plan, expiry_date FROM schools')
      .all() as Array<{
      school_id: string;
      school_name: string;
      subscription_status: 'Active' | 'Inactive';
      subscription_plan?: 'paid' | 'trial';
      expiry_date: string;
    }>;

    let activeSchools = 0;
    let trialSchools = 0;
    let inactiveSchools = 0;
    let expiredSchools = 0;
    const today = new Date().toISOString().slice(0, 10);
    for (const s of schools) {
      if (s.subscription_status !== 'Active') {
        inactiveSchools += 1;
      } else if (s.expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(s.expiry_date) && s.expiry_date < today) {
        expiredSchools += 1;
      } else if (s.subscription_plan === 'trial') {
        trialSchools += 1;
        activeSchools += 1;
      } else {
        activeSchools += 1;
      }
    }

    const totalStudents = (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c;
    const totalTeachers = (db.prepare('SELECT COUNT(*) as c FROM teachers').get() as { c: number }).c;
    const totalFees = (db.prepare('SELECT COALESCE(SUM(total_amount), 0) as t FROM fees').get() as { t: number }).t;

    res.json({
      totalSchools: schools.length,
      activeSchools,
      trialSchools,
      inactiveSchools,
      expiredSchools,
      totalStudents,
      totalTeachers,
      totalFees,
      nextSchoolId: generateNextSchoolId(),
    });
  });

  app.get('/api/super-admin/schools', requireAuth, requireRole('super_admin'), (_req, res) => {
    const schools = db.prepare('SELECT * FROM schools ORDER BY id ASC').all() as Array<Record<string, unknown>>;
    const studentCounts = new Map<string, number>();
    for (const r of db.prepare('SELECT school_id, COUNT(*) as c FROM students GROUP BY school_id').all() as Array<{
      school_id: string;
      c: number;
    }>) {
      studentCounts.set(r.school_id, r.c);
    }
    const teacherCounts = new Map<string, number>();
    for (const r of db.prepare('SELECT school_id, COUNT(*) as c FROM teachers GROUP BY school_id').all() as Array<{
      school_id: string;
      c: number;
    }>) {
      teacherCounts.set(r.school_id, r.c);
    }
    const feeTotals = new Map<string, number>();
    for (const r of db
      .prepare('SELECT school_id, COALESCE(SUM(total_amount), 0) as t FROM fees GROUP BY school_id')
      .all() as Array<{ school_id: string; t: number }>) {
      feeTotals.set(r.school_id, r.t);
    }
    const adminsBySchool = new Map<string, Array<{ id: number; username: string; email: string; display_name: string }>>();
    for (const a of db
      .prepare('SELECT id, school_id, username, email, display_name FROM admin_credentials ORDER BY id ASC')
      .all() as Array<{ id: number; school_id: string; username: string; email: string; display_name: string }>) {
      const list = adminsBySchool.get(a.school_id) || [];
      list.push({ id: a.id, username: a.username, email: a.email, display_name: a.display_name });
      adminsBySchool.set(a.school_id, list);
    }

    const todayMs = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
    const enriched = schools.map((s) => {
      const sid = String(s.school_id || '');
      const plan: 'paid' | 'trial' = s.subscription_plan === 'trial' ? 'trial' : 'paid';
      const expiry = String(s.expiry_date || '');
      const sub = isSchoolSubscriptionActive({
        school_name: String(s.school_name || ''),
        subscription_status: s.subscription_status === 'Inactive' ? 'Inactive' : 'Active',
        subscription_plan: plan,
        expiry_date: expiry,
      });
      let daysRemaining: number | null = null;
      if (expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
        const expMs = new Date(`${expiry}T00:00:00Z`).getTime();
        daysRemaining = Math.ceil((expMs - todayMs) / (24 * 60 * 60 * 1000));
      }
      return {
        ...s,
        subscription_plan: plan,
        days_remaining: daysRemaining,
        is_effectively_active: sub.active,
        students_count: studentCounts.get(sid) || 0,
        teachers_count: teacherCounts.get(sid) || 0,
        fees_total: feeTotals.get(sid) || 0,
        admins: adminsBySchool.get(sid) || [],
      };
    });

    res.json({
      schools: enriched,
      nextSchoolId: generateNextSchoolId(),
    });
  });

  app.post('/api/super-admin/schools', requireAuth, requireRole('super_admin'), async (req, res) => {
    const rawSchoolId = normalizeSchoolId(req.body?.school_id) || generateNextSchoolId();
    const schoolName = safeStr(req.body?.school_name, 160);
    const address = safeStr(req.body?.address, 250);
    const phone = safeStr(req.body?.phone, 60);
    const email = safeStr(req.body?.email, 120).toLowerCase();
    const academicSession = safeStr(req.body?.academic_session, 40);
    const principalName = safeStr(req.body?.principal_name, 120);
    const logoUrl = safeLogoUrl(req.body?.logo_url);
    const subscriptionStatus: 'Active' | 'Inactive' =
      req.body?.subscription_status === 'Inactive' ? 'Inactive' : 'Active';
    const subscriptionPlan: 'paid' | 'trial' =
      req.body?.subscription_plan === 'trial' ? 'trial' : 'paid';
    const subscriptionFee = sanitizeMoney(req.body?.subscription_fee);
    const billingCycle = normalizeBillingCycle(req.body?.billing_cycle);
    const defaultTrialExpiry = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const expiryDate =
      safeStr(req.body?.expiry_date, 20) || (subscriptionPlan === 'trial' ? defaultTrialExpiry : '');

    const adminDisplayName = safeStr(req.body?.admin_name, 120) || principalName || 'School Admin';
    const adminUsername = safeStr(req.body?.admin_username, 60) || 'admin';
    const adminEmail = safeStr(req.body?.admin_email, 120).toLowerCase();
    const adminPassword = typeof req.body?.admin_password === 'string' ? req.body.admin_password.trim() : '';

    if (!schoolName) {
      res.status(400).json({ error: 'School name is required.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid school email address.' });
      return;
    }
    if (adminEmail && !isValidEmail(adminEmail)) {
      res.status(400).json({ error: 'Please enter a valid admin email address.' });
      return;
    }
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      res.status(400).json({ error: 'Expiry date must be in YYYY-MM-DD format.' });
      return;
    }
    if (adminPassword.length < 6) {
      res.status(400).json({ error: 'First admin password must be at least 6 characters.' });
      return;
    }

    const exists = getSchoolById(rawSchoolId);
    if (exists) {
      res.status(409).json({ error: `School ID "${rawSchoolId}" already exists.` });
      return;
    }

    const now = new Date().toISOString();
    const passwordHash = hashPassword(adminPassword);

    try {
      const tx = db.transaction(() => {
        db.prepare(`
          INSERT INTO schools (
            school_id, school_name, address, phone, email, logo_url, academic_session,
            principal_name, registration_no, headmaster_signature_url, upi_id, upi_payee_name,
            payment_qr_url, admission_fee_amount, admission_fee_note, online_admission_enabled,
            online_admission_closed_note, subscription_status, subscription_plan, trial_started_at,
            subscription_fee, billing_cycle, expiry_date, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', '', 0, '', 1, '', ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          rawSchoolId,
          schoolName,
          address,
          phone,
          email,
          logoUrl,
          academicSession,
          principalName,
          subscriptionStatus,
          subscriptionPlan,
          subscriptionPlan === 'trial' ? now.slice(0, 10) : '',
          subscriptionFee,
          billingCycle,
          expiryDate,
          now,
          now
        );

        db.prepare(`
          INSERT INTO admin_credentials (school_id, username, email, display_name, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(rawSchoolId, adminUsername, adminEmail, adminDisplayName, passwordHash, now);

        if (adminEmail) {
          db.prepare(`
            INSERT OR IGNORE INTO admin_emails (school_id, email, label, created_at)
            VALUES (?, ?, 'Primary Admin', ?)
          `).run(rawSchoolId, adminEmail, now);
        }
      });
      tx.immediate();

      await syncChangedTablesToSupabase();
      const created = getSchoolById(rawSchoolId);
      res.status(201).json({
        school: created,
        admin: { username: adminUsername, email: adminEmail, display_name: adminDisplayName },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create school.' });
    }
  });

  app.put('/api/super-admin/schools/:schoolId', requireAuth, requireRole('super_admin'), async (req, res) => {
    const schoolId = normalizeSchoolId(req.params.schoolId);
    const existing = getSchoolById(schoolId);
    if (!existing) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const schoolName =
      req.body?.school_name !== undefined ? safeStr(req.body.school_name, 160) : existing.school_name;
    const address = req.body?.address !== undefined ? safeStr(req.body.address, 250) : existing.address;
    const phone = req.body?.phone !== undefined ? safeStr(req.body.phone, 60) : existing.phone;
    const email =
      req.body?.email !== undefined ? safeStr(req.body.email, 120).toLowerCase() : existing.email;
    const academicSession =
      req.body?.academic_session !== undefined
        ? safeStr(req.body.academic_session, 40)
        : existing.academic_session;
    const principalName =
      req.body?.principal_name !== undefined
        ? safeStr(req.body.principal_name, 120)
        : existing.principal_name;
    const logoUrl =
      req.body?.logo_url !== undefined
        ? req.body.logo_url === ''
          ? ''
          : safeLogoUrl(req.body.logo_url)
        : existing.logo_url;
    const subscriptionStatus: 'Active' | 'Inactive' =
      req.body?.subscription_status === 'Inactive'
        ? 'Inactive'
        : req.body?.subscription_status === 'Active'
        ? 'Active'
        : existing.subscription_status;
    const subscriptionPlan: 'paid' | 'trial' =
      req.body?.subscription_plan === 'trial'
        ? 'trial'
        : req.body?.subscription_plan === 'paid'
        ? 'paid'
        : existing.subscription_plan === 'trial'
        ? 'trial'
        : 'paid';
    const subscriptionFee =
      req.body?.subscription_fee !== undefined
        ? sanitizeMoney(req.body.subscription_fee)
        : sanitizeMoney(existing.subscription_fee);
    const billingCycle =
      req.body?.billing_cycle !== undefined
        ? normalizeBillingCycle(req.body.billing_cycle)
        : normalizeBillingCycle(existing.billing_cycle);
    const expiryDate =
      req.body?.expiry_date !== undefined ? safeStr(req.body.expiry_date, 20) : existing.expiry_date;

    if (!schoolName) {
      res.status(400).json({ error: 'School name is required.' });
      return;
    }
    if (email && !isValidEmail(email)) {
      res.status(400).json({ error: 'Please enter a valid school email address.' });
      return;
    }
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      res.status(400).json({ error: 'Expiry date must be in YYYY-MM-DD format.' });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(`
      UPDATE schools
      SET school_name = ?, address = ?, phone = ?, email = ?, academic_session = ?,
          principal_name = ?, logo_url = ?, subscription_status = ?, subscription_plan = ?,
          subscription_fee = ?, billing_cycle = ?, expiry_date = ?, updated_at = ?
      WHERE school_id = ?
    `).run(
      schoolName,
      address,
      phone,
      email,
      academicSession,
      principalName,
      logoUrl,
      subscriptionStatus,
      subscriptionPlan,
      subscriptionFee,
      billingCycle,
      expiryDate,
      now,
      existing.school_id
    );

    await syncChangedTablesToSupabase();
    res.json(getSchoolById(existing.school_id));
  });

  app.patch('/api/super-admin/schools/:schoolId/status', requireAuth, requireRole('super_admin'), async (req, res) => {
    const schoolId = normalizeSchoolId(req.params.schoolId);
    const existing = getSchoolById(schoolId);
    if (!existing) {
      res.status(404).json({ error: 'School not found.' });
      return;
    }

    const nextStatus: 'Active' | 'Inactive' =
      req.body?.subscription_status === 'Inactive' ? 'Inactive' : 'Active';
    const expiryDate =
      req.body?.expiry_date !== undefined ? safeStr(req.body.expiry_date, 20) : existing.expiry_date;
    if (expiryDate && !/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) {
      res.status(400).json({ error: 'Expiry date must be in YYYY-MM-DD format.' });
      return;
    }

    db.prepare(
      'UPDATE schools SET subscription_status = ?, expiry_date = ?, updated_at = ? WHERE school_id = ?'
    ).run(nextStatus, expiryDate, new Date().toISOString(), existing.school_id);

    await syncChangedTablesToSupabase();
    res.json(getSchoolById(existing.school_id));
  });

  app.post(
    '/api/super-admin/schools/:schoolId/extend',
    requireAuth,
    requireRole('super_admin'),
    async (req, res) => {
      const schoolId = normalizeSchoolId(req.params.schoolId);
      const existing = getSchoolById(schoolId);
      if (!existing) {
        res.status(404).json({ error: 'School not found.' });
        return;
      }

      const rawAction = safeStr(req.body?.action, 30);
      const allowedActions = new Set([
        'approve_paid',
        'extend_trial',
        'extend_days',
        'reduce_days',
        'set_expiry',
      ]);
      if (rawAction && !allowedActions.has(rawAction)) {
        res.status(400).json({ error: 'Invalid validity adjustment action.' });
        return;
      }

      const isValidCalendarDate = (dateStr: string): boolean => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
        const parsed = new Date(`${dateStr}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === dateStr;
      };

      const today = new Date().toISOString().slice(0, 10);
      const existingExpiry =
        existing.expiry_date && isValidCalendarDate(existing.expiry_date)
          ? existing.expiry_date
          : '';

      let nextExpiryDate = '';
      let nextPlan: 'paid' | 'trial' = existing.subscription_plan === 'trial' ? 'trial' : 'paid';
      let nextStatus: 'Active' | 'Inactive' = existing.subscription_status;

      if (rawAction === 'set_expiry') {
        const targetDate = safeStr(req.body?.expiry_date, 20);
        if (!isValidCalendarDate(targetDate)) {
          res.status(400).json({ error: 'Expiry date must be a valid YYYY-MM-DD date.' });
          return;
        }
        nextExpiryDate = targetDate;
      } else if (rawAction === 'reduce_days') {
        const rawDays = Number(req.body?.days);
        const days = Number.isFinite(rawDays)
          ? Math.min(3650, Math.max(1, Math.round(rawDays)))
          : 15;
        const baseDate = existingExpiry || today;
        nextExpiryDate = new Date(
          new Date(`${baseDate}T00:00:00Z`).getTime() - days * 24 * 60 * 60 * 1000
        )
          .toISOString()
          .slice(0, 10);
      } else {
        const rawDays = Number(req.body?.days);
        const days = Number.isFinite(rawDays)
          ? Math.min(3650, Math.max(1, Math.round(rawDays)))
          : rawAction === 'extend_trial'
          ? 15
          : 365;
        const baseDate = existingExpiry && existingExpiry >= today ? existingExpiry : today;
        nextExpiryDate = new Date(
          new Date(`${baseDate}T00:00:00Z`).getTime() + days * 24 * 60 * 60 * 1000
        )
          .toISOString()
          .slice(0, 10);
        nextStatus = 'Active';
        if (rawAction === 'approve_paid') {
          nextPlan = 'paid';
        } else if (rawAction === 'extend_trial') {
          nextPlan = 'trial';
        }
      }

      db.prepare(
        `UPDATE schools
         SET subscription_status = ?, subscription_plan = ?, expiry_date = ?, updated_at = ?
         WHERE school_id = ?`
      ).run(nextStatus, nextPlan, nextExpiryDate, new Date().toISOString(), existing.school_id);

      await syncChangedTablesToSupabase();
      res.json(getSchoolById(existing.school_id));
    }
  );

  app.post(
    '/api/super-admin/schools/:schoolId/reset-admin-password',
    requireAuth,
    requireRole('super_admin'),
    async (req, res) => {
      const schoolId = normalizeSchoolId(req.params.schoolId);
      const existing = getSchoolById(schoolId);
      if (!existing) {
        res.status(404).json({ error: 'School not found.' });
        return;
      }

      const newPassword = typeof req.body?.new_password === 'string' ? req.body.new_password.trim() : '';
      const nextUsername = safeStr(req.body?.username, 60);
      const nextEmail = safeStr(req.body?.email, 120).toLowerCase();

      if (newPassword.length < 6) {
        res.status(400).json({ error: 'New admin password must be at least 6 characters.' });
        return;
      }
      if (nextEmail && !isValidEmail(nextEmail)) {
        res.status(400).json({ error: 'Please enter a valid admin email address.' });
        return;
      }

      const hash = hashPassword(newPassword);
      const adminRow = db
        .prepare('SELECT id, username, email, display_name FROM admin_credentials WHERE school_id = ? ORDER BY id ASC LIMIT 1')
        .get(existing.school_id) as
        | { id: number; username: string; email: string; display_name: string }
        | undefined;

      const now = new Date().toISOString();
      if (adminRow) {
        db.prepare(
          'UPDATE admin_credentials SET username = ?, email = ?, password_hash = ? WHERE id = ? AND school_id = ?'
        ).run(
          nextUsername || adminRow.username,
          req.body?.email !== undefined ? nextEmail : adminRow.email,
          hash,
          adminRow.id,
          existing.school_id
        );
      } else {
        db.prepare(`
          INSERT INTO admin_credentials (school_id, username, email, display_name, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(existing.school_id, nextUsername || 'admin', nextEmail, 'School Admin', hash, now);
      }

      await syncChangedTablesToSupabase();
      res.json({ success: true, school_id: existing.school_id });
    }
  );
}
