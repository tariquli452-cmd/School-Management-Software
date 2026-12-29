import type { Express, Request } from 'express';
import {
  SUPER_ADMIN_SCHOOL_ID,
  hashPassword,
  requireAuth,
  requireRole,
  setSessionCookie,
  signToken,
  timingSafeEqualStr,
  verifyPassword,
} from './auth.ts';
import {
  db,
  generateNextSchoolId,
  getSchoolById,
  isSchoolSubscriptionActive,
  normalizeSchoolId,
} from './db.ts';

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

function getEnvSuperAdminPasscode(): string {
  return process.env.SUPER_ADMIN_PASSCODE ? process.env.SUPER_ADMIN_PASSCODE.trim() : '';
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

  app.get('/api/super-admin/status', (_req, res) => {
    const envPass = getEnvSuperAdminPasscode();
    const row = db
      .prepare('SELECT id, username, email, display_name FROM super_admin_credentials WHERE id = 1')
      .get() as { id: number; username: string; email: string; display_name: string } | undefined;
    res.json({
      configured: Boolean(envPass || row),
      usesEnvPasscode: Boolean(envPass),
    });
  });

  app.post('/api/super-admin/bootstrap', (req, res) => {
    const ip = getClientIp(req);
    if (!checkPublicRateLimit(`super_bootstrap:${ip}`, 10, 15 * 60 * 1000)) {
      res.status(429).json({ error: 'Too many setup attempts. Please wait a few minutes.' });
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
    const usernameMatch = row
      ? row.username.toLowerCase() === normalizedId
      : normalizedId === 'superadmin';
    const emailMatch = Boolean(row?.email) && row!.email.toLowerCase() === normalizedId;
    const idOk = usernameMatch || emailMatch;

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
      code: emailMatch ? normalizedId : row?.username || 'superadmin',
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

  app.post('/api/super-admin/schools', requireAuth, requireRole('super_admin'), (req, res) => {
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
            expiry_date, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '', '', '', '', '', 0, '', 1, '', ?, ?, ?, ?, ?, ?)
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

      const created = getSchoolById(rawSchoolId);
      res.status(201).json({
        school: created,
        admin: { username: adminUsername, email: adminEmail, display_name: adminDisplayName },
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create school.' });
    }
  });

  app.put('/api/super-admin/schools/:schoolId', requireAuth, requireRole('super_admin'), (req, res) => {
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
          principal_name = ?, logo_url = ?, subscription_status = ?, subscription_plan = ?, expiry_date = ?, updated_at = ?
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
      expiryDate,
      now,
      existing.school_id
    );

    res.json(getSchoolById(existing.school_id));
  });

  app.patch('/api/super-admin/schools/:schoolId/status', requireAuth, requireRole('super_admin'), (req, res) => {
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

    res.json(getSchoolById(existing.school_id));
  });

  app.post(
    '/api/super-admin/schools/:schoolId/extend',
    requireAuth,
    requireRole('super_admin'),
    (req, res) => {
      const schoolId = normalizeSchoolId(req.params.schoolId);
      const existing = getSchoolById(schoolId);
      if (!existing) {
        res.status(404).json({ error: 'School not found.' });
        return;
      }

      const rawAction = safeStr(req.body?.action, 30);
      const rawDays = Number(req.body?.days);
      const days = Number.isFinite(rawDays)
        ? Math.min(3650, Math.max(1, Math.round(rawDays)))
        : rawAction === 'extend_trial'
        ? 15
        : 365;

      const today = new Date().toISOString().slice(0, 10);
      const existingExpiry =
        existing.expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(existing.expiry_date)
          ? existing.expiry_date
          : '';
      const baseDate = existingExpiry && existingExpiry >= today ? existingExpiry : today;
      const nextExpiryDate = new Date(
        new Date(`${baseDate}T00:00:00Z`).getTime() + days * 24 * 60 * 60 * 1000
      )
        .toISOString()
        .slice(0, 10);

      const nextPlan: 'paid' | 'trial' =
        rawAction === 'extend_trial' ? 'trial' : 'paid';

      db.prepare(
        `UPDATE schools
         SET subscription_status = 'Active', subscription_plan = ?, expiry_date = ?, updated_at = ?
         WHERE school_id = ?`
      ).run(nextPlan, nextExpiryDate, new Date().toISOString(), existing.school_id);

      res.json(getSchoolById(existing.school_id));
    }
  );

  app.post(
    '/api/super-admin/schools/:schoolId/reset-admin-password',
    requireAuth,
    requireRole('super_admin'),
    (req, res) => {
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

      res.json({ success: true, school_id: existing.school_id });
    }
  );
}
