-- =====================================================================
-- Supabase PostgreSQL Schema for Multi-Tenant School Management System
-- Run this in Supabase SQL Editor (or let the server auto-apply it on boot)
-- Security: RLS is enabled on every table with no public anon access;
-- only the Express server connecting via DATABASE_URL reads/writes data.
-- =====================================================================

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
  id BIGSERIAL PRIMARY KEY,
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
  admission_fee_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  admission_fee_note TEXT NOT NULL DEFAULT '',
  online_admission_enabled INTEGER NOT NULL DEFAULT 1,
  online_admission_closed_note TEXT NOT NULL DEFAULT '',
  subscription_status TEXT NOT NULL DEFAULT 'Active' CHECK (subscription_status IN ('Active', 'Inactive')),
  subscription_plan TEXT NOT NULL DEFAULT 'paid' CHECK (subscription_plan IN ('paid', 'trial')),
  trial_started_at TEXT NOT NULL DEFAULT '',
  subscription_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL,
  school_name TEXT NOT NULL DEFAULT '',
  plan_label TEXT NOT NULL DEFAULT 'Yearly Plan',
  billing_cycle TEXT NOT NULL DEFAULT 'yearly',
  days_requested INTEGER NOT NULL DEFAULT 365,
  amount DOUBLE PRECISION NOT NULL,
  payment_month TEXT NOT NULL DEFAULT '',
  receipt_no TEXT NOT NULL DEFAULT '',
  transaction_ref TEXT NOT NULL,
  payer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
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
  upi_id TEXT NOT NULL DEFAULT '',
  upi_payee_name TEXT NOT NULL DEFAULT '',
  payment_qr_url TEXT NOT NULL DEFAULT '',
  registration_no TEXT NOT NULL DEFAULT '',
  headmaster_signature_url TEXT NOT NULL DEFAULT '',
  admission_fee_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  admission_fee_note TEXT NOT NULL DEFAULT '',
  online_admission_enabled INTEGER NOT NULL DEFAULT 1,
  online_admission_closed_note TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS admin_credentials (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  username TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(school_id, username)
);

CREATE TABLE IF NOT EXISTS admin_emails (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  email TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(school_id, email)
);

CREATE TABLE IF NOT EXISTS students (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  student_code TEXT NOT NULL,
  roll_no TEXT NOT NULL,
  name TEXT NOT NULL,
  dob TEXT NOT NULL,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT 'A',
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
  fee_due DOUBLE PRECISION NOT NULL DEFAULT 0,
  fee_due_note TEXT NOT NULL DEFAULT '',
  admission_date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(school_id, student_code)
);

CREATE TABLE IF NOT EXISTS teachers (
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  subject_id BIGINT NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  exam_term TEXT NOT NULL CHECK (exam_term IN ('first_term', 'second_term', 'annual')),
  marks_obtained DOUBLE PRECISION NOT NULL,
  max_marks DOUBLE PRECISION NOT NULL,
  remarks TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(student_id, subject_id, exam_term)
);

CREATE TABLE IF NOT EXISTS fees (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  receipt_no TEXT NOT NULL,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_month TEXT NOT NULL,
  tuition_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  admission_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  exam_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  book_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  other_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  discount_note TEXT NOT NULL DEFAULT '',
  total_amount DOUBLE PRECISION NOT NULL,
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  payment_date TEXT NOT NULL,
  transaction_ref TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(school_id, receipt_no)
);

CREATE TABLE IF NOT EXISTS routines (
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  class_name TEXT NOT NULL,
  exam_term TEXT NOT NULL CHECK (exam_term IN ('first_term', 'second_term', 'annual')),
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  class_name TEXT NOT NULL,
  att_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
  note TEXT NOT NULL DEFAULT '',
  marked_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(student_id, att_date)
);

CREATE TABLE IF NOT EXISTS notices (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'exam', 'holiday', 'urgent')),
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'teachers', 'students')),
  notice_date TEXT NOT NULL,
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS payment_requests (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  fee_month TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  upi_id TEXT NOT NULL DEFAULT '',
  transaction_ref TEXT NOT NULL,
  payer_note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  receipt_no TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS online_admissions (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  application_no TEXT NOT NULL,
  applicant_id BIGINT NOT NULL DEFAULT 0,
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
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  student_code TEXT NOT NULL DEFAULT '',
  payment_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_attendance (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  teacher_id BIGINT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  att_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'late')),
  note TEXT NOT NULL DEFAULT '',
  marked_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(school_id, teacher_id, att_date)
);

CREATE TABLE IF NOT EXISTS homework (
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  applicant_role TEXT NOT NULL CHECK (applicant_role IN ('student', 'teacher')),
  applicant_id BIGINT NOT NULL,
  applicant_name TEXT NOT NULL,
  applicant_code TEXT NOT NULL DEFAULT '',
  class_name TEXT NOT NULL DEFAULT '',
  leave_type TEXT NOT NULL DEFAULT 'Sick',
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_note TEXT NOT NULL DEFAULT '',
  reviewed_by TEXT NOT NULL DEFAULT '',
  reviewed_at TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts_ledger (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  entry_type TEXT NOT NULL CHECK (entry_type IN ('income', 'expense')),
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  amount DOUBLE PRECISION NOT NULL,
  entry_date TEXT NOT NULL,
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  reference_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS class_sections (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  class_name TEXT NOT NULL,
  section_name TEXT NOT NULL DEFAULT 'A',
  class_teacher_id BIGINT REFERENCES teachers(id) ON DELETE SET NULL,
  room_no TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(school_id, class_name, section_name)
);

CREATE TABLE IF NOT EXISTS teacher_payroll (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  teacher_id BIGINT NOT NULL REFERENCES teachers(id) ON DELETE CASCADE,
  salary_month TEXT NOT NULL,
  base_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  bonus DOUBLE PRECISION NOT NULL DEFAULT 0,
  deduction DOUBLE PRECISION NOT NULL DEFAULT 0,
  net_salary DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('paid', 'pending')),
  payment_mode TEXT NOT NULL DEFAULT 'Cash',
  payment_date TEXT NOT NULL DEFAULT '',
  reference_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  ledger_entry_id BIGINT,
  paid_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(school_id, teacher_id, salary_month)
);

CREATE TABLE IF NOT EXISTS holidays (
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  class_name TEXT NOT NULL,
  monthly_tuition DOUBLE PRECISION NOT NULL DEFAULT 0,
  admission_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  exam_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  annual_charge DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(school_id, class_name)
);

CREATE TABLE IF NOT EXISTS library_books (
  id BIGSERIAL PRIMARY KEY,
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
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  book_id BIGINT NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
  borrower_role TEXT NOT NULL DEFAULT 'student' CHECK (borrower_role IN ('student', 'teacher')),
  borrower_id BIGINT NOT NULL,
  borrower_name TEXT NOT NULL DEFAULT '',
  borrower_code TEXT NOT NULL DEFAULT '',
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  return_date TEXT NOT NULL DEFAULT '',
  fine_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('issued', 'returned')),
  notes TEXT NOT NULL DEFAULT '',
  issued_by TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS transport_routes (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  route_name TEXT NOT NULL,
  vehicle_no TEXT NOT NULL DEFAULT '',
  driver_name TEXT NOT NULL DEFAULT '',
  driver_phone TEXT NOT NULL DEFAULT '',
  monthly_fare DOUBLE PRECISION NOT NULL DEFAULT 0,
  stops TEXT NOT NULL DEFAULT '',
  departure_time TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(school_id, route_name)
);

CREATE TABLE IF NOT EXISTS transport_allocations (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  route_id BIGINT NOT NULL REFERENCES transport_routes(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  pickup_stop TEXT NOT NULL DEFAULT '',
  monthly_fare DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(school_id, student_id)
);

CREATE TABLE IF NOT EXISTS hostel_rooms (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  hostel_name TEXT NOT NULL,
  room_no TEXT NOT NULL,
  room_type TEXT NOT NULL DEFAULT 'Boys',
  capacity INTEGER NOT NULL DEFAULT 4,
  monthly_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  warden_name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL,
  UNIQUE(school_id, hostel_name, room_no)
);

CREATE TABLE IF NOT EXISTS hostel_allocations (
  id BIGSERIAL PRIMARY KEY,
  school_id TEXT NOT NULL DEFAULT 'SCH-001',
  room_id BIGINT NOT NULL REFERENCES hostel_rooms(id) ON DELETE CASCADE,
  student_id BIGINT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  bed_no TEXT NOT NULL DEFAULT '',
  join_date TEXT NOT NULL DEFAULT '',
  monthly_fee DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE(school_id, student_id)
);

-- Tenant isolation indexes
CREATE INDEX IF NOT EXISTS idx_admin_credentials_school_id ON admin_credentials(school_id);
CREATE INDEX IF NOT EXISTS idx_admin_emails_school_id ON admin_emails(school_id);
CREATE INDEX IF NOT EXISTS idx_students_school_id ON students(school_id);
CREATE INDEX IF NOT EXISTS idx_teachers_school_id ON teachers(school_id);
CREATE INDEX IF NOT EXISTS idx_subjects_school_id ON subjects(school_id);
CREATE INDEX IF NOT EXISTS idx_marks_school_id ON marks(school_id);
CREATE INDEX IF NOT EXISTS idx_fees_school_id ON fees(school_id);
CREATE INDEX IF NOT EXISTS idx_routines_school_id ON routines(school_id);
CREATE INDEX IF NOT EXISTS idx_exam_schedules_school_id ON exam_schedules(school_id);
CREATE INDEX IF NOT EXISTS idx_attendance_school_id ON attendance(school_id);
CREATE INDEX IF NOT EXISTS idx_notices_school_id ON notices(school_id);
CREATE INDEX IF NOT EXISTS idx_payment_requests_school_id ON payment_requests(school_id);
CREATE INDEX IF NOT EXISTS idx_online_admissions_school_id ON online_admissions(school_id);
CREATE INDEX IF NOT EXISTS idx_public_applicants_school_id ON public_applicants(school_id);
CREATE INDEX IF NOT EXISTS idx_teacher_attendance_school_id ON teacher_attendance(school_id);
CREATE INDEX IF NOT EXISTS idx_homework_school_id ON homework(school_id);
CREATE INDEX IF NOT EXISTS idx_leave_requests_school_id ON leave_requests(school_id);
CREATE INDEX IF NOT EXISTS idx_accounts_ledger_school_id ON accounts_ledger(school_id);
CREATE INDEX IF NOT EXISTS idx_class_sections_school_id ON class_sections(school_id);
CREATE INDEX IF NOT EXISTS idx_teacher_payroll_school_id ON teacher_payroll(school_id);
CREATE INDEX IF NOT EXISTS idx_holidays_school_id ON holidays(school_id);
CREATE INDEX IF NOT EXISTS idx_exam_rooms_school_id ON exam_rooms(school_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_school_id ON audit_logs(school_id);
CREATE INDEX IF NOT EXISTS idx_class_fee_structures_school_id ON class_fee_structures(school_id);
CREATE INDEX IF NOT EXISTS idx_library_books_school_id ON library_books(school_id);
CREATE INDEX IF NOT EXISTS idx_library_issues_school_id ON library_issues(school_id);
CREATE INDEX IF NOT EXISTS idx_transport_routes_school_id ON transport_routes(school_id);
CREATE INDEX IF NOT EXISTS idx_transport_allocations_school_id ON transport_allocations(school_id);
CREATE INDEX IF NOT EXISTS idx_hostel_rooms_school_id ON hostel_rooms(school_id);
CREATE INDEX IF NOT EXISTS idx_hostel_allocations_school_id ON hostel_allocations(school_id);

-- Security Hardening: enable RLS on every table (blocks public Supabase PostgREST anon access)
ALTER TABLE system_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE super_admin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE school_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_emails ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE subjects ENABLE ROW LEVEL SECURITY;
ALTER TABLE marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE fees ENABLE ROW LEVEL SECURITY;
ALTER TABLE routines ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE notices ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE online_admissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public_applicants ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework ENABLE ROW LEVEL SECURITY;
ALTER TABLE leave_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE teacher_payroll ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_fee_structures ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE library_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE transport_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE hostel_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE hostel_allocations ENABLE ROW LEVEL SECURITY;
