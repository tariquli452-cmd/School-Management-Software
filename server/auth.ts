import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import {
  DEFAULT_SCHOOL_ID,
  db,
  getOrCreateSystemSecret,
  getSchoolById,
  isSchoolSubscriptionActive,
  normalizeSchoolId,
} from './db.ts';

export type UserRole = 'super_admin' | 'admin' | 'teacher' | 'student';

export const SESSION_COOKIE_NAME = 'erp_session';
export const SUPER_ADMIN_SCHOOL_ID = 'PLATFORM';
export const STAFF_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
export const APPLICANT_TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

export interface AuthSessionUser {
  role: UserRole;
  id: number;
  school_id: string;
  code: string;
  name: string;
  class_name?: string;
}

let cachedSecret: string | null = null;

function getSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length > 0) {
    return process.env.SESSION_SECRET.trim();
  }
  if (!cachedSecret) {
    cachedSecret = getOrCreateSystemSecret();
  }
  return cachedSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) {
    return false;
  }
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  const originalBuf = Buffer.from(originalHex, 'hex');
  if (derivedBuf.length !== originalBuf.length) return false;
  return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function computePasswordFingerprint(value: string): string {
  return crypto.createHash('sha256').update(value || 'unset').digest('hex').slice(0, 16);
}

export function getEnvSuperAdminPasscode(): string {
  const raw = process.env.SUPER_ADMIN_PASSWORD || process.env.SUPER_ADMIN_PASSCODE || '';
  return raw.trim();
}

export function getEnvSuperAdminUsername(): string {
  return (process.env.SUPER_ADMIN_USERNAME || '').trim();
}

export function getUserPasswordVersion(user: Pick<AuthSessionUser, 'role' | 'id' | 'school_id'>): string | null {
  if (user.role === 'super_admin') {
    const envPass = getEnvSuperAdminPasscode();
    const envUser = getEnvSuperAdminUsername().toLowerCase();
    const row = db
      .prepare('SELECT password_hash FROM super_admin_credentials WHERE id = 1')
      .get() as { password_hash: string } | undefined;
    if (!envPass && !row) return null;
    return computePasswordFingerprint(`super|${envUser}|${envPass}|${row?.password_hash || ''}`);
  }
  if (user.role === 'admin') {
    const schoolId = normalizeSchoolId(user.school_id);
    if (!schoolId) return null;
    const envPass =
      schoolId === DEFAULT_SCHOOL_ID && process.env.ADMIN_PASSCODE
        ? process.env.ADMIN_PASSCODE.trim()
        : '';
    const adminRow = db
      .prepare('SELECT password_hash FROM admin_credentials WHERE id = ? AND school_id = ?')
      .get(user.id, schoolId) as { password_hash: string } | undefined;
    if (!envPass && !adminRow) return null;
    return computePasswordFingerprint(`${schoolId}|${envPass}|${adminRow?.password_hash || ''}`);
  }
  if (user.role === 'teacher') {
    const schoolId = normalizeSchoolId(user.school_id);
    if (!schoolId) return null;
    const row = db
      .prepare('SELECT password_hash FROM teachers WHERE id = ? AND school_id = ?')
      .get(user.id, schoolId) as { password_hash: string } | undefined;
    if (!row || !row.password_hash) return null;
    return computePasswordFingerprint(`${schoolId}|${row.password_hash}`);
  }
  if (user.role === 'student') {
    const schoolId = normalizeSchoolId(user.school_id);
    if (!schoolId) return null;
    const row = db
      .prepare('SELECT password_hash FROM students WHERE id = ? AND school_id = ?')
      .get(user.id, schoolId) as { password_hash: string } | undefined;
    if (!row || !row.password_hash) return null;
    return computePasswordFingerprint(`${schoolId}|${row.password_hash}`);
  }
  return null;
}

export function signToken(user: AuthSessionUser): string {
  const pwdv = getUserPasswordVersion(user) || 'none';
  const payloadObj = {
    ...user,
    pwdv,
    exp: Date.now() + STAFF_TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyToken(token: string): AuthSessionUser | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(payloadB64)
      .digest('base64url');
    if (!timingSafeEqualStr(sig, expectedSig)) return null;
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as AuthSessionUser & {
      exp?: number;
      scope?: string;
      pwdv?: string;
    };
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    if (decoded.scope === 'public_applicant') return null;
    if (!['super_admin', 'admin', 'teacher', 'student'].includes(decoded.role)) return null;
    if (!Number.isInteger(decoded.id) || decoded.id <= 0) return null;

    const schoolId =
      decoded.role === 'super_admin'
        ? SUPER_ADMIN_SCHOOL_ID
        : normalizeSchoolId(decoded.school_id || DEFAULT_SCHOOL_ID);
    if (!schoolId) return null;

    // Instant revocation check: verify account still exists and password has not changed
    const currentPwdv = getUserPasswordVersion({ role: decoded.role, id: decoded.id, school_id: schoolId });
    if (!currentPwdv || !decoded.pwdv || !timingSafeEqualStr(decoded.pwdv, currentPwdv)) {
      return null;
    }

    return {
      role: decoded.role,
      id: decoded.id,
      school_id: schoolId,
      code: decoded.code,
      name: decoded.name,
      class_name: decoded.class_name,
    };
  } catch {
    return null;
  }
}

export function isRequestSecure(req: Request): boolean {
  const protoHeader = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return req.secure || protoHeader === 'https';
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isRequestSecure(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(STAFF_TOKEN_TTL_MS / 1000)}`,
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ]
    .filter(Boolean)
    .join('; ');
  res.setHeader('Set-Cookie', attrs);
}

export function clearSessionCookie(req: Request, res: Response): void {
  const secure = isRequestSecure(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    secure ? 'Secure' : '',
    secure ? 'SameSite=None' : 'SameSite=Lax',
    secure ? 'Partitioned' : '',
  ]
    .filter(Boolean)
    .join('; ');
  res.setHeader('Set-Cookie', attrs);
}

function readCookieValue(req: Request, name: string): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  const pairs = raw.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const k = pair.slice(0, idx).trim();
    if (k === name) {
      try {
        return decodeURIComponent(pair.slice(idx + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
  const origin = req.headers.origin;
  if (!origin) return false;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return false;
  try {
    return new URL(origin).host.toLowerCase() === host.toLowerCase();
  } catch {
    return false;
  }
}

export interface ApplicantSessionUser {
  id: number;
  school_id: string;
  name: string;
  phone: string;
  email: string;
}

export function signApplicantToken(applicant: ApplicantSessionUser): string {
  const payloadObj = {
    ...applicant,
    scope: 'public_applicant',
    exp: Date.now() + APPLICANT_TOKEN_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

export function verifyApplicantToken(token: string): ApplicantSessionUser | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [payloadB64, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', getSigningSecret())
      .update(payloadB64)
      .digest('base64url');
    if (!timingSafeEqualStr(sig, expectedSig)) return null;
    const decoded = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as ApplicantSessionUser & {
      exp?: number;
      scope?: string;
    };
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    if (decoded.scope !== 'public_applicant' || !Number.isInteger(decoded.id) || decoded.id <= 0) {
      return null;
    }
    const schoolId = normalizeSchoolId(decoded.school_id || DEFAULT_SCHOOL_ID);
    if (!schoolId) return null;
    return {
      id: decoded.id,
      school_id: schoolId,
      name: decoded.name,
      phone: decoded.phone,
      email: decoded.email || '',
    };
  } catch {
    return null;
  }
}

export interface ApplicantAuthenticatedRequest extends Request {
  applicantUser?: ApplicantSessionUser;
}

export function requireApplicantAuth(
  req: ApplicantAuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Please sign in to your applicant account first.' });
    return;
  }
  const token = header.slice(7).trim();
  const applicant = verifyApplicantToken(token);
  if (!applicant) {
    res.status(401).json({ error: 'Applicant session expired or invalid. Please sign in again.' });
    return;
  }
  const school = getSchoolById(applicant.school_id);
  const sub = isSchoolSubscriptionActive(school);
  if (!sub.active) {
    res.status(403).json({ error: sub.reason, subscriptionInactive: true });
    return;
  }
  req.applicantUser = applicant;
  next();
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthSessionUser;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  let token: string | null = null;
  let usedCookie = false;

  if (header && header.startsWith('Bearer ')) {
    token = header.slice(7).trim();
  } else {
    token = readCookieValue(req, SESSION_COOKIE_NAME);
    usedCookie = Boolean(token);
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  // CSRF check for cookie-authenticated mutations
  const method = req.method.toUpperCase();
  if (usedCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
    if (!isSameOriginOrCustomHeader(req)) {
      res.status(403).json({ error: 'Cross-site request blocked' });
      return;
    }
  }

  const user = verifyToken(token);
  if (!user) {
    res.status(401).json({ error: 'Session expired or invalid' });
    return;
  }

  // Enforce school subscription check on every protected tenant request
  if (user.role !== 'super_admin') {
    const school = getSchoolById(user.school_id);
    const sub = isSchoolSubscriptionActive(school);
    if (!sub.active) {
      res.status(403).json({ error: sub.reason, subscriptionInactive: true });
      return;
    }
  }

  req.authUser = user;
  next();
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.authUser.role)) {
      res.status(403).json({ error: 'Permission denied for this role' });
      return;
    }
    next();
  };
}
