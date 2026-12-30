import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function resolveWritableDbPath(): string {
  const localDir = path.resolve(process.cwd(), 'data');
  const localDb = path.join(localDir, 'school.db');

  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    fs.accessSync(localDir, fs.constants.W_OK);
    if (fs.existsSync(localDb)) {
      fs.accessSync(localDb, fs.constants.W_OK);
    }
    const walFile = `${localDb}-wal`;
    const shmFile = `${localDb}-shm`;
    if (fs.existsSync(walFile)) fs.accessSync(walFile, fs.constants.W_OK);
    if (fs.existsSync(shmFile)) fs.accessSync(shmFile, fs.constants.W_OK);
    return localDb;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'school-management-data');
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
    const tmpDb = path.join(tmpDir, 'school.db');
    if (!fs.existsSync(tmpDb) && fs.existsSync(localDb)) {
      try {
        fs.copyFileSync(localDb, tmpDb);
      } catch {
        // Fresh database will be initialized in tmpDir
      }
    }
    return tmpDb;
  }
}

export const DB_PATH = resolveWritableDbPath();
export const db = new Database(DB_PATH);

try {
  db.pragma('wal_checkpoint(TRUNCATE)');
  db.pragma('journal_mode = DELETE');
} catch {
  // Fallback to default journal mode if unsupported
}
db.pragma('foreign_keys = ON');

export const DEFAULT_SCHOOL_ID = 'SCH-001';

export const CLASS_LIST = [
  'Nursery',
  'LKG',
  'UKG',
  'Class 1',
  'Class 2',
  'Class 3',
  'Class 4',
  'Class 5',
  'Class 6',
  'Class 7',
  'Class 8',
  'Class 9',
  'Class 10',
  'Class 11',
  'Class 12',
] as const;

export const DEFAULT_LOGO_PATH = '';

export interface SchoolRecord {
  id: number;
  school_id: string;
  school_name: string;
  address: string;
  phone: string;
  email: string;
  logo_url: string;
  academic_session: string;
  principal_name: string;
  registration_no: string;
  headmaster_signature_url: string;
  upi_id: string;
  upi_payee_name: string;
  payment_qr_url: string;
  admission_fee_amount: number;
  admission_fee_note: string;
  online_admission_enabled: number;
  online_admission_closed_note: string;
  subscription_status: 'Active' | 'Inactive';
  subscription_plan?: 'paid' | 'trial';
  trial_started_at?: string;
  subscription_fee?: number;
  billing_cycle?: 'monthly' | 'half_yearly' | 'yearly';
  expiry_date: string;
  design_config_json?: string;
  cloud_backup_frequency?: string;
  last_cloud_backup_at?: string;
  auto_cloud_backup?: number;
  created_at: string;
  updated_at: string;
}

export function normalizeSchoolId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
}

function tableColumns(tableName: string): string[] {
  return (db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<{ name: string }>).map(
    (c) => c.name
  );
}

function getTableSql(tableName: string): string {
  const row = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName) as { sql?: string } | undefined;
  return row?.sql || '';
}

function tableExists(tableName: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(tableName);
  return Boolean(row);
}

export function getSchoolById(schoolId: string): SchoolRecord | undefined {
  const cleaned = normalizeSchoolId(schoolId);
  if (!cleaned) return undefined;
  return db
    .prepare('SELECT * FROM schools WHERE UPPER(school_id) = ?')
    .get(cleaned) as SchoolRecord | undefined;
}

export function getDefaultSchool(): SchoolRecord | undefined {
  const byDefault = db
    .prepare('SELECT * FROM schools WHERE school_id = ?')
    .get(DEFAULT_SCHOOL_ID) as SchoolRecord | undefined;
  if (byDefault) return byDefault;
  return db.prepare('SELECT * FROM schools ORDER BY id ASC LIMIT 1').get() as SchoolRecord | undefined;
}

export function isSchoolSubscriptionActive(
  school:
    | Pick<SchoolRecord, 'subscription_status' | 'expiry_date' | 'school_name' | 'subscription_plan'>
    | undefined
    | null
): { active: boolean; reason: string } {
  if (!school) {
    return { active: false, reason: 'School account not found. Please contact the platform administrator.' };
  }
  if (school.subscription_status !== 'Active') {
    return {
      active: false,
      reason: `এই স্কুলের (${school.school_name || 'School'}) সাবস্ক্রিপশন বর্তমানে বন্ধ (Inactive) রয়েছে। পুনরায় চালু করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।`,
    };
  }
  const expiry = (school.expiry_date || '').trim();
  if (expiry && /^\d{4}-\d{2}-\d{2}$/.test(expiry)) {
    const today = new Date().toISOString().slice(0, 10);
    if (expiry < today) {
      if (school.subscription_plan === 'trial') {
        return {
          active: false,
          reason: `এই স্কুলের ১৫ দিনের ফ্রি ট্রায়ালের মেয়াদ (${expiry}) শেষ হয়ে গেছে। পূর্ণ অ্যাক্সেস চালু করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।`,
        };
      }
      return {
        active: false,
        reason: `এই স্কুলের সাবস্ক্রিপশনের মেয়াদ (${expiry}) শেষ হয়ে গেছে। রিনিউ করতে সুপার অ্যাডমিনের সাথে যোগাযোগ করুন।`,
      };
    }
  }
  return { active: true, reason: '' };
}

export function generateNextSchoolId(): string {
  const rows = db.prepare('SELECT school_id FROM schools').all() as Array<{ school_id: string }>;
  let maxNum = 0;
  for (const r of rows) {
    const m = String(r.school_id || '').match(/(\d+)\s*$/);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `SCH-${String(maxNum + 1).padStart(3, '0')}`;
}

export function initDatabase(): void {
  // Base tables (fresh installs get full multi-tenant schema immediately)
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS super_admin_credentials (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      username TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS schools (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT UNIQUE NOT NULL,
      school_name TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      logo_url TEXT NOT NULL DEFAULT '',
      academic_session TEXT NOT NULL DEFAULT '',
      principal_name TEXT NOT NULL DEFAULT '',
      registration_no TEXT NOT NULL DEFAULT '',
      headmaster_signature_url TEXT NOT NULL DEFAULT '',
      upi_id TEXT NOT NULL DEFAULT '',
      upi_payee_name TEXT NOT NULL DEFAULT '',
      payment_qr_url TEXT NOT NULL DEFAULT '',
      admission_fee_amount REAL NOT NULL DEFAULT 0,
      admission_fee_note TEXT NOT NULL DEFAULT '',
      online_admission_enabled INTEGER NOT NULL DEFAULT 1,
      online_admission_closed_note TEXT NOT NULL DEFAULT '',
      subscription_status TEXT NOT NULL DEFAULT 'Active' CHECK(subscription_status IN ('Active', 'Inactive')),
      subscription_plan TEXT NOT NULL DEFAULT 'paid' CHECK(subscription_plan IN ('paid', 'trial')),
      trial_started_at TEXT NOT NULL DEFAULT '',
      subscription_fee REAL NOT NULL DEFAULT 0,
      billing_cycle TEXT NOT NULL DEFAULT 'yearly',
      expiry_date TEXT NOT NULL DEFAULT '',
      design_config_json TEXT NOT NULL DEFAULT '{}',
      cloud_backup_frequency TEXT NOT NULL DEFAULT 'manual',
      last_cloud_backup_at TEXT NOT NULL DEFAULT '',
      auto_cloud_backup INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS subscription_payment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL,
      school_name TEXT NOT NULL DEFAULT '',
      plan_label TEXT NOT NULL DEFAULT 'Yearly Plan',
      billing_cycle TEXT NOT NULL DEFAULT 'yearly',
      days_requested INTEGER NOT NULL DEFAULT 365,
      amount REAL NOT NULL,
      payment_month TEXT NOT NULL DEFAULT '',
      receipt_no TEXT NOT NULL DEFAULT '',
      transaction_ref TEXT NOT NULL,
      payer_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      admin_note TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sub_pay_school ON subscription_payment_requests(school_id);
    CREATE INDEX IF NOT EXISTS idx_sub_pay_status ON subscription_payment_requests(status);

    CREATE TABLE IF NOT EXISTS school_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      school_name TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      logo_url TEXT NOT NULL,
      academic_session TEXT NOT NULL,
      principal_name TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_credentials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      username TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(school_id, username)
    );

    CREATE TABLE IF NOT EXISTS admin_emails (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      email TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, email)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      student_code TEXT NOT NULL,
      roll_no TEXT NOT NULL,
      name TEXT NOT NULL,
      dob TEXT NOT NULL,
      class_name TEXT NOT NULL,
      father_name TEXT NOT NULL,
      mother_name TEXT NOT NULL DEFAULT '',
      father_occupation TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      aadhaar_no TEXT NOT NULL DEFAULT '',
      blood_group TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL,
      photo_url TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      fee_due REAL NOT NULL DEFAULT 0,
      fee_due_note TEXT NOT NULL DEFAULT '',
      admission_date TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(school_id, student_code)
    );

    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      teacher_code TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      qualification TEXT NOT NULL,
      studied_subject TEXT NOT NULL,
      highest_education TEXT NOT NULL,
      experience TEXT NOT NULL,
      designation TEXT NOT NULL DEFAULT 'Assistant Teacher',
      joining_date TEXT NOT NULL,
      salary TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, teacher_code)
    );

    CREATE TABLE IF NOT EXISTS subjects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      name_bn TEXT NOT NULL DEFAULT '',
      class_scope TEXT NOT NULL DEFAULT 'All Classes',
      full_marks_t1 INTEGER NOT NULL DEFAULT 50,
      full_marks_t2 INTEGER NOT NULL DEFAULT 50,
      full_marks_annual INTEGER NOT NULL DEFAULT 100,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(school_id, code)
    );

    CREATE TABLE IF NOT EXISTS marks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
      exam_term TEXT NOT NULL CHECK(exam_term IN ('first_term', 'second_term', 'annual')),
      marks_obtained REAL NOT NULL,
      max_marks REAL NOT NULL,
      remarks TEXT NOT NULL DEFAULT '',
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, subject_id, exam_term)
    );

    CREATE TABLE IF NOT EXISTS fees (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      receipt_no TEXT NOT NULL,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      fee_month TEXT NOT NULL,
      tuition_fee REAL NOT NULL DEFAULT 0,
      admission_fee REAL NOT NULL DEFAULT 0,
      exam_fee REAL NOT NULL DEFAULT 0,
      book_fee REAL NOT NULL DEFAULT 0,
      other_fee REAL NOT NULL DEFAULT 0,
      discount_amount REAL NOT NULL DEFAULT 0,
      discount_note TEXT NOT NULL DEFAULT '',
      total_amount REAL NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      payment_date TEXT NOT NULL,
      transaction_ref TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, receipt_no)
    );

    CREATE TABLE IF NOT EXISTS routines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      class_name TEXT NOT NULL,
      day_name TEXT NOT NULL,
      period_no INTEGER NOT NULL,
      time_slot TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      teacher_name TEXT NOT NULL,
      UNIQUE(school_id, class_name, day_name, period_no)
    );

    CREATE TABLE IF NOT EXISTS exam_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      class_name TEXT NOT NULL,
      exam_term TEXT NOT NULL CHECK(exam_term IN ('first_term', 'second_term', 'annual')),
      exam_title TEXT NOT NULL,
      section_name TEXT NOT NULL DEFAULT 'A',
      room_no TEXT NOT NULL DEFAULT '01',
      result_date TEXT NOT NULL DEFAULT '',
      exam_center TEXT NOT NULL DEFAULT '',
      reporting_time TEXT NOT NULL DEFAULT '',
      instructions TEXT NOT NULL DEFAULT '',
      rows_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, class_name, exam_term)
    );

    CREATE TABLE IF NOT EXISTS attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      class_name TEXT NOT NULL,
      att_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('present', 'absent', 'late')),
      note TEXT NOT NULL DEFAULT '',
      marked_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(student_id, att_date)
    );

    CREATE TABLE IF NOT EXISTS notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general' CHECK(category IN ('general', 'exam', 'holiday', 'urgent')),
      audience TEXT NOT NULL DEFAULT 'all' CHECK(audience IN ('all', 'teachers', 'students')),
      notice_date TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS payment_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      fee_month TEXT NOT NULL,
      amount REAL NOT NULL,
      upi_id TEXT NOT NULL DEFAULT '',
      transaction_ref TEXT NOT NULL,
      payer_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      receipt_no TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS online_admissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      application_no TEXT NOT NULL,
      applicant_id INTEGER NOT NULL DEFAULT 0,
      admission_serial INTEGER NOT NULL DEFAULT 0,
      assigned_roll_no TEXT NOT NULL DEFAULT '',
      name TEXT NOT NULL,
      dob TEXT NOT NULL,
      class_name TEXT NOT NULL,
      father_name TEXT NOT NULL,
      mother_name TEXT NOT NULL DEFAULT '',
      father_occupation TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      aadhaar_no TEXT NOT NULL DEFAULT '',
      blood_group TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL,
      previous_school TEXT NOT NULL DEFAULT '',
      photo_url TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      student_code TEXT NOT NULL DEFAULT '',
      payment_amount REAL NOT NULL DEFAULT 0,
      payment_mode TEXT NOT NULL DEFAULT '',
      payment_month TEXT NOT NULL DEFAULT '',
      transaction_ref TEXT NOT NULL DEFAULT '',
      payment_status TEXT NOT NULL DEFAULT 'free',
      payer_note TEXT NOT NULL DEFAULT '',
      payment_proof_url TEXT NOT NULL DEFAULT '',
      admin_note TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, application_no)
    );

    CREATE TABLE IF NOT EXISTS public_applicants (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teacher_attendance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      att_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('present', 'absent', 'late')),
      note TEXT NOT NULL DEFAULT '',
      marked_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, teacher_id, att_date)
    );

    CREATE TABLE IF NOT EXISTS homework (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      class_name TEXT NOT NULL,
      subject_name TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      due_date TEXT NOT NULL DEFAULT '',
      assigned_by TEXT NOT NULL DEFAULT '',
      created_by_role TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS leave_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      applicant_role TEXT NOT NULL CHECK(applicant_role IN ('student', 'teacher')),
      applicant_id INTEGER NOT NULL,
      applicant_name TEXT NOT NULL,
      applicant_code TEXT NOT NULL DEFAULT '',
      class_name TEXT NOT NULL DEFAULT '',
      leave_type TEXT NOT NULL DEFAULT 'Sick',
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      admin_note TEXT NOT NULL DEFAULT '',
      reviewed_by TEXT NOT NULL DEFAULT '',
      reviewed_at TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS accounts_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      entry_type TEXT NOT NULL CHECK(entry_type IN ('income', 'expense')),
      category TEXT NOT NULL,
      title TEXT NOT NULL,
      amount REAL NOT NULL,
      entry_date TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS class_sections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      class_name TEXT NOT NULL,
      section_name TEXT NOT NULL DEFAULT 'A',
      class_teacher_id INTEGER REFERENCES teachers(id) ON DELETE SET NULL,
      room_no TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, class_name, section_name)
    );

    CREATE TABLE IF NOT EXISTS teacher_payroll (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      teacher_id INTEGER NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
      salary_month TEXT NOT NULL,
      base_salary REAL NOT NULL DEFAULT 0,
      bonus REAL NOT NULL DEFAULT 0,
      deduction REAL NOT NULL DEFAULT 0,
      net_salary REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('paid', 'pending')),
      payment_mode TEXT NOT NULL DEFAULT 'Cash',
      payment_date TEXT NOT NULL DEFAULT '',
      reference_no TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      ledger_entry_id INTEGER,
      paid_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, teacher_id, salary_month)
    );

    CREATE TABLE IF NOT EXISTS holidays (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      holiday_date TEXT NOT NULL,
      end_date TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      holiday_type TEXT NOT NULL DEFAULT 'holiday',
      description TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, holiday_date, title)
    );

    CREATE TABLE IF NOT EXISTS exam_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      exam_term TEXT NOT NULL DEFAULT 'first_term',
      room_no TEXT NOT NULL,
      room_name TEXT NOT NULL DEFAULT '',
      capacity INTEGER NOT NULL DEFAULT 30,
      classes_csv TEXT NOT NULL DEFAULT '',
      invigilator_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, exam_term, room_no)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      actor_role TEXT NOT NULL DEFAULT '',
      actor_code TEXT NOT NULL DEFAULT '',
      actor_name TEXT NOT NULL DEFAULT '',
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      target_label TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS class_fee_structures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      class_name TEXT NOT NULL,
      monthly_tuition REAL NOT NULL DEFAULT 0,
      admission_fee REAL NOT NULL DEFAULT 0,
      exam_fee REAL NOT NULL DEFAULT 0,
      annual_charge REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, class_name)
    );

    CREATE TABLE IF NOT EXISTS library_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      book_code TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'General',
      isbn TEXT NOT NULL DEFAULT '',
      shelf_no TEXT NOT NULL DEFAULT '',
      total_copies INTEGER NOT NULL DEFAULT 1,
      available_copies INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, book_code)
    );

    CREATE TABLE IF NOT EXISTS library_issues (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      book_id INTEGER NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
      borrower_role TEXT NOT NULL DEFAULT 'student' CHECK(borrower_role IN ('student', 'teacher')),
      borrower_id INTEGER NOT NULL,
      borrower_name TEXT NOT NULL DEFAULT '',
      borrower_code TEXT NOT NULL DEFAULT '',
      issue_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      return_date TEXT NOT NULL DEFAULT '',
      fine_amount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'issued' CHECK(status IN ('issued', 'returned')),
      notes TEXT NOT NULL DEFAULT '',
      issued_by TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transport_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      route_name TEXT NOT NULL,
      vehicle_no TEXT NOT NULL DEFAULT '',
      driver_name TEXT NOT NULL DEFAULT '',
      driver_phone TEXT NOT NULL DEFAULT '',
      monthly_fare REAL NOT NULL DEFAULT 0,
      stops TEXT NOT NULL DEFAULT '',
      departure_time TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, route_name)
    );

    CREATE TABLE IF NOT EXISTS transport_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      route_id INTEGER NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      pickup_stop TEXT NOT NULL DEFAULT '',
      monthly_fare REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, student_id)
    );

    CREATE TABLE IF NOT EXISTS hostel_rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      hostel_name TEXT NOT NULL,
      room_no TEXT NOT NULL,
      room_type TEXT NOT NULL DEFAULT 'Boys',
      capacity INTEGER NOT NULL DEFAULT 4,
      monthly_fee REAL NOT NULL DEFAULT 0,
      warden_name TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      UNIQUE(school_id, hostel_name, room_no)
    );

    CREATE TABLE IF NOT EXISTS hostel_allocations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      school_id TEXT NOT NULL DEFAULT 'SCH-001',
      room_id INTEGER NOT NULL REFERENCES hostel_rooms(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      bed_no TEXT NOT NULL DEFAULT '',
      join_date TEXT NOT NULL DEFAULT '',
      monthly_fee REAL NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      UNIQUE(school_id, student_id)
    );
  `);

  // Safe column additions for older single-school databases before table rebuild
  const legacySettingsCols = tableColumns('school_settings');
  const addLegacySettingCol = (name: string, def: string) => {
    if (!legacySettingsCols.includes(name)) {
      db.exec(`ALTER TABLE school_settings ADD COLUMN ${name} ${def}`);
    }
  };
  addLegacySettingCol('school_id', "TEXT NOT NULL DEFAULT 'SCH-001'");
  addLegacySettingCol('upi_id', "TEXT NOT NULL DEFAULT ''");
  addLegacySettingCol('upi_payee_name', "TEXT NOT NULL DEFAULT ''");
  addLegacySettingCol('payment_qr_url', "TEXT NOT NULL DEFAULT ''");
  addLegacySettingCol('registration_no', "TEXT NOT NULL DEFAULT ''");
  addLegacySettingCol('headmaster_signature_url', "TEXT NOT NULL DEFAULT ''");
  addLegacySettingCol('admission_fee_amount', 'REAL NOT NULL DEFAULT 0');
  addLegacySettingCol('admission_fee_note', "TEXT NOT NULL DEFAULT ''");
  addLegacySettingCol('online_admission_enabled', 'INTEGER NOT NULL DEFAULT 1');
  addLegacySettingCol('online_admission_closed_note', "TEXT NOT NULL DEFAULT ''");

  // Ensure schools table supports per-school document design templates & backup schedule
  if (!tableColumns('schools').includes('design_config_json')) {
    db.exec("ALTER TABLE schools ADD COLUMN design_config_json TEXT NOT NULL DEFAULT '{}'");
  }
  if (!tableColumns('schools').includes('cloud_backup_frequency')) {
    db.exec("ALTER TABLE schools ADD COLUMN cloud_backup_frequency TEXT NOT NULL DEFAULT 'manual'");
  }
  if (!tableColumns('schools').includes('last_cloud_backup_at')) {
    db.exec("ALTER TABLE schools ADD COLUMN last_cloud_backup_at TEXT NOT NULL DEFAULT ''");
  }
  if (!tableColumns('schools').includes('auto_cloud_backup')) {
    db.exec('ALTER TABLE schools ADD COLUMN auto_cloud_backup INTEGER NOT NULL DEFAULT 0');
  }
  if (!tableColumns('schools').includes('subscription_plan')) {
    db.exec("ALTER TABLE schools ADD COLUMN subscription_plan TEXT NOT NULL DEFAULT 'paid'");
  }
  if (!tableColumns('schools').includes('trial_started_at')) {
    db.exec("ALTER TABLE schools ADD COLUMN trial_started_at TEXT NOT NULL DEFAULT ''");
  }
  if (!tableColumns('schools').includes('subscription_fee')) {
    db.exec('ALTER TABLE schools ADD COLUMN subscription_fee REAL NOT NULL DEFAULT 0');
  }
  if (!tableColumns('schools').includes('billing_cycle')) {
    db.exec("ALTER TABLE schools ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'yearly'");
  }
  if (!tableColumns('subscription_payment_requests').includes('payment_month')) {
    db.exec("ALTER TABLE subscription_payment_requests ADD COLUMN payment_month TEXT NOT NULL DEFAULT ''");
  }
  if (!tableColumns('subscription_payment_requests').includes('receipt_no')) {
    db.exec("ALTER TABLE subscription_payment_requests ADD COLUMN receipt_no TEXT NOT NULL DEFAULT ''");
  }

  const now = new Date().toISOString();

  // Seed default school SCH-001 from existing school_settings (preserving all real data!)
  const schoolsCount = (db.prepare('SELECT COUNT(*) as c FROM schools').get() as { c: number }).c;
  if (schoolsCount === 0) {
    const legacy = db.prepare('SELECT * FROM school_settings WHERE id = 1').get() as
      | Partial<SchoolRecord>
      | undefined;
    const defaultExpiry = `${new Date().getFullYear() + 1}-12-31`;
    db.prepare(`
      INSERT INTO schools (
        school_id, school_name, address, phone, email, logo_url, academic_session,
        principal_name, registration_no, headmaster_signature_url, upi_id, upi_payee_name,
        payment_qr_url, admission_fee_amount, admission_fee_note, online_admission_enabled,
        online_admission_closed_note, subscription_status, expiry_date, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?)
    `).run(
      DEFAULT_SCHOOL_ID,
      legacy?.school_name || '',
      legacy?.address || '',
      legacy?.phone || '',
      legacy?.email || '',
      legacy?.logo_url || '',
      legacy?.academic_session || '',
      legacy?.principal_name || '',
      legacy?.registration_no || '',
      legacy?.headmaster_signature_url || '',
      legacy?.upi_id || '',
      legacy?.upi_payee_name || '',
      legacy?.payment_qr_url || '',
      Number(legacy?.admission_fee_amount) || 0,
      legacy?.admission_fee_note || '',
      legacy?.online_admission_enabled === 0 ? 0 : 1,
      legacy?.online_admission_closed_note || '',
      defaultExpiry,
      now,
      legacy?.updated_at || now
    );
  }

  // Ensure legacy school_settings row id=1 exists
  const existingLegacySettings = db.prepare('SELECT id FROM school_settings WHERE id = 1').get();
  if (!existingLegacySettings) {
    db.prepare(`
      INSERT INTO school_settings (
        id, school_id, school_name, address, phone, email, logo_url, academic_session, principal_name, updated_at
      ) VALUES (1, ?, '', '', '', '', '', '', '', ?)
    `).run(DEFAULT_SCHOOL_ID, now);
  }

  // Multi-tenant migrations for legacy tables (preserving ALL existing rows & IDs)
  const needsRebuild =
    !tableColumns('admin_credentials').includes('school_id') ||
    getTableSql('admin_credentials').includes('CHECK (id = 1)') ||
    !tableColumns('admin_emails').includes('school_id') ||
    !tableColumns('students').includes('school_id') ||
    !getTableSql('students').includes('UNIQUE(school_id, student_code)') ||
    !tableColumns('teachers').includes('school_id') ||
    !getTableSql('teachers').includes('UNIQUE(school_id, teacher_code)') ||
    !tableColumns('subjects').includes('school_id') ||
    !getTableSql('subjects').includes('UNIQUE(school_id, code)') ||
    !tableColumns('fees').includes('school_id') ||
    !getTableSql('fees').includes('UNIQUE(school_id, receipt_no)') ||
    !tableColumns('routines').includes('school_id') ||
    !getTableSql('routines').includes('UNIQUE(school_id, class_name, day_name, period_no)') ||
    !tableColumns('exam_schedules').includes('school_id') ||
    !getTableSql('exam_schedules').includes('UNIQUE(school_id, class_name, exam_term)') ||
    !tableColumns('online_admissions').includes('school_id') ||
    !getTableSql('online_admissions').includes('UNIQUE(school_id, application_no)');

  if (needsRebuild) {
    db.pragma('foreign_keys = OFF');
    const migrateTx = db.transaction(() => {
      // 1. admin_credentials (multi-school, remove CHECK (id = 1))
      if (!tableColumns('admin_credentials').includes('school_id') || getTableSql('admin_credentials').includes('CHECK (id = 1)')) {
        const cols = tableColumns('admin_credentials');
        const schoolExpr = cols.includes('school_id') ? 'school_id' : `'${DEFAULT_SCHOOL_ID}'`;
        const emailExpr = cols.includes('email') ? 'email' : `''`;
        db.exec(`
          CREATE TABLE admin_credentials_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            username TEXT NOT NULL,
            email TEXT NOT NULL DEFAULT '',
            display_name TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(school_id, username)
          );
          INSERT INTO admin_credentials_mt (id, school_id, username, email, display_name, password_hash, created_at)
          SELECT id, COALESCE(NULLIF(${schoolExpr}, ''), '${DEFAULT_SCHOOL_ID}'), username, ${emailExpr}, display_name, password_hash, created_at
          FROM admin_credentials;
          DROP TABLE admin_credentials;
          ALTER TABLE admin_credentials_mt RENAME TO admin_credentials;
        `);
      }

      // 2. admin_emails
      if (!tableColumns('admin_emails').includes('school_id') || !getTableSql('admin_emails').includes('UNIQUE(school_id, email)')) {
        const cols = tableColumns('admin_emails');
        const schoolExpr = cols.includes('school_id') ? 'school_id' : `'${DEFAULT_SCHOOL_ID}'`;
        db.exec(`
          CREATE TABLE admin_emails_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            email TEXT NOT NULL,
            label TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE(school_id, email)
          );
          INSERT INTO admin_emails_mt (id, school_id, email, label, created_at)
          SELECT id, COALESCE(NULLIF(${schoolExpr}, ''), '${DEFAULT_SCHOOL_ID}'), email, label, created_at
          FROM admin_emails;
          DROP TABLE admin_emails;
          ALTER TABLE admin_emails_mt RENAME TO admin_emails;
        `);
      }

      // 3. students
      if (!tableColumns('students').includes('school_id') || !getTableSql('students').includes('UNIQUE(school_id, student_code)')) {
        const cols = tableColumns('students');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE students_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            student_code TEXT NOT NULL,
            roll_no TEXT NOT NULL,
            name TEXT NOT NULL,
            dob TEXT NOT NULL,
            class_name TEXT NOT NULL,
            father_name TEXT NOT NULL,
            mother_name TEXT NOT NULL DEFAULT '',
            father_occupation TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL,
            email TEXT NOT NULL DEFAULT '',
            aadhaar_no TEXT NOT NULL DEFAULT '',
            blood_group TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL,
            photo_url TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL DEFAULT '',
            fee_due REAL NOT NULL DEFAULT 0,
            fee_due_note TEXT NOT NULL DEFAULT '',
            admission_date TEXT NOT NULL,
            created_at TEXT NOT NULL,
            UNIQUE(school_id, student_code)
          );
          INSERT INTO students_mt (
            id, school_id, student_code, roll_no, name, dob, class_name, father_name, mother_name,
            father_occupation, phone, email, aadhaar_no, blood_group, address, photo_url,
            password_hash, fee_due, fee_due_note, admission_date, created_at
          )
          SELECT
            id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
            student_code, roll_no, name, dob, class_name, father_name, ${col('mother_name', `''`)},
            ${col('father_occupation', `''`)}, phone, ${col('email', `''`)}, ${col('aadhaar_no', `''`)},
            ${col('blood_group', `''`)}, address, ${col('photo_url', `''`)}, ${col('password_hash', `''`)},
            ${col('fee_due', '0')}, ${col('fee_due_note', `''`)}, admission_date, created_at
          FROM students;
          DROP TABLE students;
          ALTER TABLE students_mt RENAME TO students;
        `);
      }

      // 4. teachers
      if (!tableColumns('teachers').includes('school_id') || !getTableSql('teachers').includes('UNIQUE(school_id, teacher_code)')) {
        const cols = tableColumns('teachers');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE teachers_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            teacher_code TEXT NOT NULL,
            name TEXT NOT NULL,
            phone TEXT NOT NULL,
            email TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL DEFAULT '',
            qualification TEXT NOT NULL,
            studied_subject TEXT NOT NULL,
            highest_education TEXT NOT NULL,
            experience TEXT NOT NULL,
            designation TEXT NOT NULL DEFAULT 'Assistant Teacher',
            joining_date TEXT NOT NULL,
            salary TEXT NOT NULL DEFAULT '',
            photo_url TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE(school_id, teacher_code)
          );
          INSERT INTO teachers_mt (
            id, school_id, teacher_code, name, phone, email, address, qualification, studied_subject,
            highest_education, experience, designation, joining_date, salary, photo_url, password_hash, created_at
          )
          SELECT
            id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
            teacher_code, name, phone, ${col('email', `''`)}, ${col('address', `''`)},
            qualification, studied_subject, highest_education, experience,
            ${col('designation', `'Assistant Teacher'`)}, joining_date, ${col('salary', `''`)},
            ${col('photo_url', `''`)}, ${col('password_hash', `''`)}, created_at
          FROM teachers;
          DROP TABLE teachers;
          ALTER TABLE teachers_mt RENAME TO teachers;
        `);
      }

      // 5. subjects
      if (!tableColumns('subjects').includes('school_id') || !getTableSql('subjects').includes('UNIQUE(school_id, code)')) {
        const cols = tableColumns('subjects');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE subjects_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            code TEXT NOT NULL,
            name TEXT NOT NULL,
            name_bn TEXT NOT NULL DEFAULT '',
            class_scope TEXT NOT NULL DEFAULT 'All Classes',
            full_marks_t1 INTEGER NOT NULL DEFAULT 50,
            full_marks_t2 INTEGER NOT NULL DEFAULT 50,
            full_marks_annual INTEGER NOT NULL DEFAULT 100,
            sort_order INTEGER NOT NULL DEFAULT 0,
            UNIQUE(school_id, code)
          );
          INSERT INTO subjects_mt (
            id, school_id, code, name, name_bn, class_scope, full_marks_t1, full_marks_t2, full_marks_annual, sort_order
          )
          SELECT
            id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
            code, name, ${col('name_bn', `''`)}, ${col('class_scope', `'All Classes'`)},
            ${col('full_marks_t1', '50')}, ${col('full_marks_t2', '50')}, ${col('full_marks_annual', '100')}, ${col('sort_order', '0')}
          FROM subjects;
          DROP TABLE subjects;
          ALTER TABLE subjects_mt RENAME TO subjects;
        `);
      }

      // 6. fees
      if (!tableColumns('fees').includes('school_id') || !getTableSql('fees').includes('UNIQUE(school_id, receipt_no)')) {
        const cols = tableColumns('fees');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE fees_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            receipt_no TEXT NOT NULL,
            student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
            fee_month TEXT NOT NULL,
            tuition_fee REAL NOT NULL DEFAULT 0,
            admission_fee REAL NOT NULL DEFAULT 0,
            exam_fee REAL NOT NULL DEFAULT 0,
            book_fee REAL NOT NULL DEFAULT 0,
            other_fee REAL NOT NULL DEFAULT 0,
            total_amount REAL NOT NULL,
            payment_mode TEXT NOT NULL DEFAULT 'Cash',
            payment_date TEXT NOT NULL,
            transaction_ref TEXT NOT NULL DEFAULT '',
            notes TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE(school_id, receipt_no)
          );
          INSERT INTO fees_mt (
            id, school_id, receipt_no, student_id, fee_month, tuition_fee, admission_fee,
            exam_fee, book_fee, other_fee, total_amount, payment_mode, payment_date, transaction_ref, notes, created_at
          )
          SELECT
            id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
            receipt_no, student_id, fee_month, ${col('tuition_fee', '0')}, ${col('admission_fee', '0')},
            ${col('exam_fee', '0')}, ${col('book_fee', '0')}, ${col('other_fee', '0')}, total_amount,
            ${col('payment_mode', `'Cash'`)}, payment_date, ${col('transaction_ref', `''`)}, ${col('notes', `''`)}, created_at
          FROM fees;
          DROP TABLE fees;
          ALTER TABLE fees_mt RENAME TO fees;
        `);
      }

      // 7. routines
      if (!tableColumns('routines').includes('school_id') || !getTableSql('routines').includes('UNIQUE(school_id, class_name, day_name, period_no)')) {
        const cols = tableColumns('routines');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE routines_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            class_name TEXT NOT NULL,
            day_name TEXT NOT NULL,
            period_no INTEGER NOT NULL,
            time_slot TEXT NOT NULL,
            subject_name TEXT NOT NULL,
            teacher_name TEXT NOT NULL,
            UNIQUE(school_id, class_name, day_name, period_no)
          );
          INSERT INTO routines_mt (id, school_id, class_name, day_name, period_no, time_slot, subject_name, teacher_name)
          SELECT id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
                 class_name, day_name, period_no, time_slot, subject_name, teacher_name
          FROM routines;
          DROP TABLE routines;
          ALTER TABLE routines_mt RENAME TO routines;
        `);
      }

      // 8. exam_schedules
      if (!tableColumns('exam_schedules').includes('school_id') || !getTableSql('exam_schedules').includes('UNIQUE(school_id, class_name, exam_term)')) {
        const cols = tableColumns('exam_schedules');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE exam_schedules_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            class_name TEXT NOT NULL,
            exam_term TEXT NOT NULL CHECK(exam_term IN ('first_term', 'second_term', 'annual')),
            exam_title TEXT NOT NULL,
            section_name TEXT NOT NULL DEFAULT 'A',
            room_no TEXT NOT NULL DEFAULT '01',
            result_date TEXT NOT NULL DEFAULT '',
            exam_center TEXT NOT NULL DEFAULT '',
            reporting_time TEXT NOT NULL DEFAULT '',
            instructions TEXT NOT NULL DEFAULT '',
            rows_json TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            UNIQUE(school_id, class_name, exam_term)
          );
          INSERT INTO exam_schedules_mt (
            id, school_id, class_name, exam_term, exam_title, section_name, room_no,
            result_date, exam_center, reporting_time, instructions, rows_json, updated_at
          )
          SELECT
            id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
            class_name, exam_term, exam_title, ${col('section_name', `'A'`)}, ${col('room_no', `'01'`)},
            ${col('result_date', `''`)}, ${col('exam_center', `''`)}, ${col('reporting_time', `''`)},
            ${col('instructions', `''`)}, rows_json, updated_at
          FROM exam_schedules;
          DROP TABLE exam_schedules;
          ALTER TABLE exam_schedules_mt RENAME TO exam_schedules;
        `);
      }

      // 9. online_admissions
      if (!tableColumns('online_admissions').includes('school_id') || !getTableSql('online_admissions').includes('UNIQUE(school_id, application_no)')) {
        const cols = tableColumns('online_admissions');
        const col = (name: string, fallback: string) => (cols.includes(name) ? name : fallback);
        db.exec(`
          CREATE TABLE online_admissions_mt (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            school_id TEXT NOT NULL DEFAULT 'SCH-001',
            application_no TEXT NOT NULL,
            applicant_id INTEGER NOT NULL DEFAULT 0,
            admission_serial INTEGER NOT NULL DEFAULT 0,
            assigned_roll_no TEXT NOT NULL DEFAULT '',
            name TEXT NOT NULL,
            dob TEXT NOT NULL,
            class_name TEXT NOT NULL,
            father_name TEXT NOT NULL,
            mother_name TEXT NOT NULL DEFAULT '',
            father_occupation TEXT NOT NULL DEFAULT '',
            phone TEXT NOT NULL,
            email TEXT NOT NULL DEFAULT '',
            aadhaar_no TEXT NOT NULL DEFAULT '',
            blood_group TEXT NOT NULL DEFAULT '',
            address TEXT NOT NULL,
            previous_school TEXT NOT NULL DEFAULT '',
            photo_url TEXT NOT NULL DEFAULT '',
            password_hash TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
            student_code TEXT NOT NULL DEFAULT '',
            payment_amount REAL NOT NULL DEFAULT 0,
            payment_mode TEXT NOT NULL DEFAULT '',
            transaction_ref TEXT NOT NULL DEFAULT '',
            payment_status TEXT NOT NULL DEFAULT 'free',
            payer_note TEXT NOT NULL DEFAULT '',
            payment_proof_url TEXT NOT NULL DEFAULT '',
            admin_note TEXT NOT NULL DEFAULT '',
            reviewed_by TEXT NOT NULL DEFAULT '',
            reviewed_at TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL,
            UNIQUE(school_id, application_no)
          );
          INSERT INTO online_admissions_mt (
            id, school_id, application_no, applicant_id, admission_serial, assigned_roll_no,
            name, dob, class_name, father_name, mother_name, father_occupation, phone, email,
            aadhaar_no, blood_group, address, previous_school, photo_url, password_hash, status,
            student_code, payment_amount, payment_mode, transaction_ref, payment_status, payer_note,
            payment_proof_url, admin_note, reviewed_by, reviewed_at, created_at
          )
          SELECT
            id, COALESCE(NULLIF(${col('school_id', `'${DEFAULT_SCHOOL_ID}'`)}, ''), '${DEFAULT_SCHOOL_ID}'),
            application_no, ${col('applicant_id', '0')}, ${col('admission_serial', '0')}, ${col('assigned_roll_no', `''`)},
            name, dob, class_name, father_name, ${col('mother_name', `''`)}, ${col('father_occupation', `''`)},
            phone, ${col('email', `''`)}, ${col('aadhaar_no', `''`)}, ${col('blood_group', `''`)},
            address, ${col('previous_school', `''`)}, ${col('photo_url', `''`)}, ${col('password_hash', `''`)},
            status, ${col('student_code', `''`)}, ${col('payment_amount', '0')}, ${col('payment_mode', `''`)},
            ${col('transaction_ref', `''`)}, ${col('payment_status', `'free'`)}, ${col('payer_note', `''`)},
            ${col('payment_proof_url', `''`)}, ${col('admin_note', `''`)}, ${col('reviewed_by', `''`)},
            ${col('reviewed_at', `''`)}, created_at
          FROM online_admissions;
          DROP TABLE online_admissions;
          ALTER TABLE online_admissions_mt RENAME TO online_admissions;
        `);
      }
    });
    migrateTx();
    db.pragma('foreign_keys = ON');
  }

  // Ensure online_admissions table has payment_month column
  if (!tableColumns('online_admissions').includes('payment_month')) {
    db.exec("ALTER TABLE online_admissions ADD COLUMN payment_month TEXT NOT NULL DEFAULT ''");
  }

  // Ensure students table has section column
  if (!tableColumns('students').includes('section')) {
    db.exec("ALTER TABLE students ADD COLUMN section TEXT NOT NULL DEFAULT 'A'");
  }
  // Ensure fees table supports discounts / scholarships
  if (tableExists('fees')) {
    const feeCols = tableColumns('fees');
    if (!feeCols.includes('discount_amount')) {
      db.exec('ALTER TABLE fees ADD COLUMN discount_amount REAL NOT NULL DEFAULT 0');
    }
    if (!feeCols.includes('discount_note')) {
      db.exec("ALTER TABLE fees ADD COLUMN discount_note TEXT NOT NULL DEFAULT ''");
    }
  }

  // Add school_id column safely to remaining tables if missing
  for (const tbl of ['marks', 'attendance', 'notices', 'payment_requests', 'public_applicants']) {
    if (tableExists(tbl) && !tableColumns(tbl).includes('school_id')) {
      db.exec(`ALTER TABLE ${tbl} ADD COLUMN school_id TEXT NOT NULL DEFAULT '${DEFAULT_SCHOOL_ID}'`);
    }
  }

  // Ensure tenant indexes exist for fast isolated queries
  const indexedTables = [
    'admin_credentials',
    'admin_emails',
    'students',
    'teachers',
    'subjects',
    'marks',
    'fees',
    'routines',
    'exam_schedules',
    'attendance',
    'notices',
    'payment_requests',
    'online_admissions',
    'public_applicants',
    'teacher_attendance',
    'homework',
    'leave_requests',
    'accounts_ledger',
    'class_sections',
    'teacher_payroll',
    'holidays',
    'exam_rooms',
    'audit_logs',
    'class_fee_structures',
    'library_books',
    'library_issues',
    'transport_routes',
    'transport_allocations',
    'hostel_rooms',
    'hostel_allocations',
  ];
  for (const tbl of indexedTables) {
    if (tableExists(tbl)) {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_${tbl}_school_id ON ${tbl}(school_id)`);
    }
  }

  const setFlag = (key: string): void => {
    db.prepare(
      "INSERT INTO system_config (key, value) VALUES (?, '1') ON CONFLICT(key) DO UPDATE SET value = '1'"
    ).run(key);
  };

  setFlag('default_subjects_seeded_v1');
  setFlag('initial_seed_completed_v1');
  setFlag('multi_tenant_schools_v1');
}

export function seedInitialSamplesIfEmpty(_now: string): void {
  // Intentionally left blank so default sample records are never re-created.
}

export function getOrCreateSystemSecret(): string {
  db.exec(`
    CREATE TABLE IF NOT EXISTS system_config (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `);
  const existing = db.prepare("SELECT value FROM system_config WHERE key = 'session_secret'").get() as
    | { value: string }
    | undefined;
  if (existing?.value) {
    return existing.value;
  }
  const secret = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT OR IGNORE INTO system_config (key, value) VALUES ('session_secret', ?)").run(secret);
  const row = db.prepare("SELECT value FROM system_config WHERE key = 'session_secret'").get() as
    | { value: string }
    | undefined;
  return row?.value || secret;
}
