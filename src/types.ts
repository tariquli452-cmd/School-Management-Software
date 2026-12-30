export type UserRole = 'super_admin' | 'admin' | 'teacher' | 'student';
export type Language = 'bn' | 'en';

export interface AuthUser {
  role: UserRole;
  id: number;
  school_id: string;
  code: string;
  name: string;
  class_name?: string;
}

export type MarksheetTemplate = 'royal_gold' | 'modern_clean' | 'emerald_academic' | 'classic_double';
export type MarksheetBorderStyle = 'braided' | 'double' | 'solid' | 'minimal';

export interface MarksheetDesignConfig {
  template: MarksheetTemplate;
  primary_color: string;
  accent_color: string;
  bg_color: string;
  border_style: MarksheetBorderStyle;
  custom_title: string;
  show_photo: boolean;
  show_watermark: boolean;
  show_grading_scale: boolean;
  grading_scale_note: string;
  sig_left_label: string;
  sig_center_label: string;
  sig_right_label: string;
}

export type IdCardTemplate = 'curved_wave' | 'modern_band' | 'minimal_edge' | 'royal_crest';
export type IdCardOrientation = 'vertical' | 'horizontal';
export type IdCardPhotoShape = 'rectangle' | 'rounded' | 'circle';

export interface IdCardDesignConfig {
  template: IdCardTemplate;
  orientation: IdCardOrientation;
  primary_color: string;
  accent_color: string;
  bg_color: string;
  photo_shape: IdCardPhotoShape;
  badge_label: string;
  show_qr: boolean;
  show_blood_group: boolean;
  show_dob: boolean;
  show_father: boolean;
  show_address: boolean;
  show_watermark: boolean;
  show_signature: boolean;
}

export type AdmitCardTemplate = 'braided_gold' | 'classic_double' | 'modern_stripe' | 'minimal_clean';
export type AdmitCardFormat = 'admit_two_up' | 'admit_card' | 'hall_ticket';

export interface AdmitCardDesignConfig {
  template: AdmitCardTemplate;
  default_format: AdmitCardFormat;
  primary_color: string;
  accent_color: string;
  bg_color: string;
  heading_label: string;
  timetable_label: string;
  show_logo: boolean;
  show_photo: boolean;
  show_qr: boolean;
  show_watermark: boolean;
  show_result_date: boolean;
}

export interface DocumentDesignConfig {
  marksheet: MarksheetDesignConfig;
  id_card: IdCardDesignConfig;
  admit_card: AdmitCardDesignConfig;
}

export interface SchoolSettings {
  id?: number;
  school_id?: string;
  school_name: string;
  address: string;
  phone: string;
  email: string;
  logo_url: string;
  academic_session: string;
  principal_name: string;
  registration_no?: string;
  headmaster_signature_url?: string;
  upi_id?: string;
  upi_payee_name?: string;
  payment_qr_url?: string;
  admission_fee_amount?: number;
  admission_fee_note?: string;
  online_admission_enabled?: number;
  online_admission_closed_note?: string;
  subscription_status?: 'Active' | 'Inactive';
  subscription_plan?: 'paid' | 'trial';
  trial_started_at?: string;
  subscription_fee?: number;
  billing_cycle?: 'monthly' | 'half_yearly' | 'yearly';
  expiry_date?: string;
  design_config?: DocumentDesignConfig;
  cloud_backup_frequency?: 'manual' | '30s' | '15m' | 'daily' | 'weekly';
  last_cloud_backup_at?: string;
  auto_cloud_backup?: number;
  updated_at?: string;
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

export interface SubscriptionPaymentRequest {
  id: number;
  school_id: string;
  school_name: string;
  plan_label: string;
  billing_cycle: 'monthly' | 'half_yearly' | 'yearly';
  days_requested: number;
  amount: number;
  payment_month?: string;
  receipt_no?: string;
  transaction_ref: string;
  payer_note: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string;
  reviewed_by: string;
  reviewed_at: string;
  created_at: string;
}

export interface Student {
  id: number;
  student_code: string;
  roll_no: string;
  name: string;
  dob: string;
  class_name: string;
  section?: string;
  father_name: string;
  mother_name: string;
  father_occupation: string;
  phone: string;
  email?: string;
  aadhaar_no: string;
  blood_group: string;
  address: string;
  photo_url: string;
  fee_due?: number;
  fee_due_note?: string;
  admission_date: string;
  created_at?: string;
  has_password?: number;
}

export interface Teacher {
  id: number;
  teacher_code: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  qualification: string;
  studied_subject: string;
  highest_education: string;
  experience: string;
  designation: string;
  joining_date: string;
  salary: string;
  photo_url: string;
  created_at?: string;
  has_password?: number;
}

export interface Subject {
  id?: number;
  code: string;
  name: string;
  name_bn: string;
  class_scope: string;
  full_marks_t1: number;
  full_marks_t2: number;
  full_marks_annual: number;
  sort_order: number;
}

export type ExamTerm = 'first_term' | 'second_term' | 'annual';

export interface MarkRecord {
  id: number;
  student_id: number;
  subject_id: number;
  exam_term: ExamTerm;
  marks_obtained: number;
  max_marks: number;
  remarks: string;
  updated_by: string;
  updated_at: string;
  subject_code?: string;
  subject_name?: string;
  subject_name_bn?: string;
}

export interface FeeReceipt {
  id: number;
  receipt_no: string;
  student_id: number;
  fee_month: string;
  tuition_fee: number;
  admission_fee: number;
  exam_fee: number;
  book_fee: number;
  other_fee: number;
  discount_amount?: number;
  discount_note?: string;
  total_amount: number;
  payment_mode: string;
  payment_date: string;
  transaction_ref?: string;
  notes: string;
  student_name?: string;
  roll_no?: string;
  class_name?: string;
  student_code?: string;
  father_name?: string;
  phone?: string;
}

export interface PaymentRequest {
  id: number;
  student_id: number;
  fee_month: string;
  amount: number;
  upi_id: string;
  transaction_ref: string;
  payer_note: string;
  status: 'pending' | 'approved' | 'rejected';
  receipt_no: string;
  reviewed_by: string;
  reviewed_at: string;
  created_at: string;
  student_name?: string;
  roll_no?: string;
  class_name?: string;
  student_code?: string;
  fee_due?: number;
}

export interface RoutineItem {
  id?: number;
  class_name: string;
  day_name: string;
  period_no: number;
  time_slot: string;
  subject_name: string;
  teacher_name: string;
}

export interface AdmitScheduleRow {
  date: string;
  day: string;
  time: string;
  subject: string;
}

export interface AdmitSchedule {
  class_name: string;
  exam_term: ExamTerm;
  exam_title: string;
  section_name: string;
  room_no: string;
  result_date: string;
  exam_center?: string;
  reporting_time?: string;
  instructions?: string;
  rows: AdmitScheduleRow[];
}

export interface AdminEmailEntry {
  id: number;
  email: string;
  label: string;
  created_at: string;
}

export interface AdminAccountInfo {
  username: string;
  email: string;
  display_name: string;
  school_email: string;
  usesEnvPasscode: boolean;
  extraEmails: AdminEmailEntry[];
}

export type AttendanceStatus = 'present' | 'absent' | 'late';

export interface AttendanceRecord {
  id?: number;
  student_id: number;
  class_name: string;
  att_date: string;
  status: AttendanceStatus;
  note: string;
  marked_by?: string;
  updated_at?: string;
}

export interface MonthlyAttendanceSummary {
  student_id: number;
  student_code: string;
  roll_no: string;
  name: string;
  class_name: string;
  present_days: number;
  absent_days: number;
  late_days: number;
  total_marked: number;
}

export type NoticeCategory = 'general' | 'exam' | 'holiday' | 'urgent';
export type NoticeAudience = 'all' | 'teachers' | 'students';

export interface SchoolNotice {
  id: number;
  title: string;
  body: string;
  category: NoticeCategory;
  audience: NoticeAudience;
  notice_date: string;
  created_by: string;
  created_at: string;
}

export type NavTab =
  | 'dashboard'
  | 'admission'
  | 'students'
  | 'sections'
  | 'promotion'
  | 'attendance'
  | 'holidays'
  | 'teachers'
  | 'payroll'
  | 'fees'
  | 'accounts'
  | 'subjects'
  | 'marks'
  | 'marksheet'
  | 'examroutine'
  | 'admit'
  | 'qrscanner'
  | 'idcard'
  | 'certificates'
  | 'routine'
  | 'homework'
  | 'leaves'
  | 'notices'
  | 'alerts'
  | 'auditlogs'
  | 'library'
  | 'transport'
  | 'hostel'
  | 'settings'
  | 'sheets';

export interface OnlineAdmission {
  id: number;
  application_no: string;
  admission_serial?: number;
  assigned_roll_no?: string;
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
  previous_school: string;
  photo_url: string;
  status: 'pending' | 'approved' | 'rejected';
  student_code: string;
  payment_amount?: number;
  payment_mode?: string;
  payment_month?: string;
  transaction_ref?: string;
  payment_status?: 'free' | 'submitted' | 'pending_cash' | 'verified' | string;
  payer_note?: string;
  payment_proof_url?: string;
  admin_note: string;
  reviewed_by?: string;
  reviewed_at?: string;
  created_at: string;
  has_password?: number;
}

export interface PublicApplicant {
  id: number;
  name: string;
  phone: string;
  email: string;
}

export interface AdmissionConfig {
  school: SchoolSettings;
  nextAdmissionSerial: number;
  nextStudentCode: string;
  nextRollByClass: Record<string, string>;
}

export interface MasterExcelStats {
  filename: string;
  totalAdmitted: number;
  totalOnlineApplications: number;
  pendingApplications: number;
  approvedApplications: number;
  rejectedApplications: number;
  lastSyncedAt: string;
  fileExists: boolean;
  fileSizeBytes: number;
}

export interface TeacherAttendanceRecord {
  id?: number;
  teacher_id: number;
  att_date: string;
  status: AttendanceStatus;
  note: string;
  marked_by?: string;
  updated_at?: string;
}

export interface MonthlyTeacherAttendanceSummary {
  teacher_id: number;
  teacher_code: string;
  name: string;
  designation: string;
  present_days: number;
  absent_days: number;
  late_days: number;
  total_marked: number;
}

export interface HomeworkItem {
  id: number;
  class_name: string;
  subject_name: string;
  title: string;
  description: string;
  due_date: string;
  assigned_by: string;
  created_by_role: string;
  created_at: string;
}

export type LeaveStatus = 'pending' | 'approved' | 'rejected';

export interface LeaveRequest {
  id: number;
  applicant_role: 'student' | 'teacher';
  applicant_id: number;
  applicant_name: string;
  applicant_code: string;
  class_name: string;
  leave_type: string;
  from_date: string;
  to_date: string;
  reason: string;
  status: LeaveStatus;
  admin_note: string;
  reviewed_by: string;
  reviewed_at: string;
  created_at: string;
}

export interface AccountLedgerEntry {
  id: number;
  entry_type: 'income' | 'expense';
  category: string;
  title: string;
  amount: number;
  entry_date: string;
  payment_mode: string;
  reference_no: string;
  notes: string;
  created_by: string;
  created_at: string;
}

export interface AccountsSummary {
  feeIncome: number;
  otherIncome: number;
  totalIncome: number;
  totalExpense: number;
  netBalance: number;
  feeReceiptCount: number;
  month: string;
}

export interface ClassSection {
  id: number;
  class_name: string;
  section_name: string;
  class_teacher_id: number | null;
  class_teacher_name?: string;
  class_teacher_code?: string;
  room_no: string;
  student_count?: number;
  updated_at?: string;
}

export interface PayrollRecord {
  id: number;
  teacher_id: number;
  teacher_code?: string;
  teacher_name?: string;
  designation?: string;
  teacher_phone?: string;
  salary_month: string;
  base_salary: number;
  bonus: number;
  deduction: number;
  net_salary: number;
  status: 'paid' | 'pending';
  payment_mode: string;
  payment_date: string;
  reference_no: string;
  notes: string;
  ledger_entry_id?: number | null;
  paid_by: string;
  created_at: string;
}

export interface StudentMyAttendanceSummary {
  totalPresent: number;
  totalAbsent: number;
  totalLate: number;
  totalMarked: number;
  percentage: number;
  monthly: Array<{
    month: string;
    present_days: number;
    absent_days: number;
    late_days: number;
    total_marked: number;
  }>;
  recent: Array<{
    att_date: string;
    status: AttendanceStatus;
    note: string;
    marked_by: string;
  }>;
}

export interface AlertsCenterData {
  date: string;
  absentStudents: Array<{
    id: number;
    student_code: string;
    roll_no: string;
    name: string;
    class_name: string;
    section?: string;
    father_name: string;
    phone: string;
    note: string;
  }>;
  dueStudents: Array<{
    id: number;
    student_code: string;
    roll_no: string;
    name: string;
    class_name: string;
    section?: string;
    father_name: string;
    phone: string;
    fee_due: number;
    fee_due_note: string;
  }>;
  recentNotices: SchoolNotice[];
  allStudentsWithPhone: Array<{
    id: number;
    name: string;
    class_name: string;
    section?: string;
    roll_no: string;
    phone: string;
  }>;
}
export interface HolidayRecord {
  id: number;
  holiday_date: string;
  end_date: string;
  title: string;
  holiday_type: 'holiday' | 'festival' | 'exam_break' | 'vacation' | 'event';
  description: string;
  created_by: string;
  created_at: string;
}

export interface ExamRoomRecord {
  id: number;
  exam_term: ExamTerm;
  room_no: string;
  room_name: string;
  capacity: number;
  classes_csv: string;
  invigilator_name: string;
  notes: string;
  updated_at: string;
}

export interface AuditLogRecord {
  id: number;
  actor_role: string;
  actor_code: string;
  actor_name: string;
  action: string;
  module: string;
  target_label: string;
  details: string;
  created_at: string;
}

export interface ClassFeeStructure {
  id?: number;
  class_name: string;
  monthly_tuition: number;
  admission_fee: number;
  exam_fee: number;
  annual_charge: number;
  notes: string;
  updated_at?: string;
}

export interface FeeDueReportData {
  classSummary: Array<{
    class_name: string;
    total_students: number;
    due_students: number;
    total_due: number;
    total_collected: number;
    total_discount: number;
  }>;
  dueStudents: Array<{
    id: number;
    student_code: string;
    roll_no: string;
    name: string;
    class_name: string;
    section?: string;
    father_name: string;
    phone: string;
    fee_due: number;
    fee_due_note: string;
  }>;
  totals: {
    totalStudents: number;
    totalDueStudents: number;
    totalDueAmount: number;
    totalCollected: number;
    totalDiscount: number;
  };
}

export interface LibraryBook {
  id: number;
  book_code: string;
  title: string;
  author: string;
  category: string;
  isbn: string;
  shelf_no: string;
  total_copies: number;
  available_copies: number;
  notes: string;
  created_at: string;
}

export interface LibraryIssue {
  id: number;
  book_id: number;
  book_title?: string;
  book_code?: string;
  borrower_role: 'student' | 'teacher';
  borrower_id: number;
  borrower_name: string;
  borrower_code: string;
  issue_date: string;
  due_date: string;
  return_date: string;
  fine_amount: number;
  status: 'issued' | 'returned';
  notes: string;
  issued_by: string;
  created_at: string;
}

export interface TransportRoute {
  id: number;
  route_name: string;
  vehicle_no: string;
  driver_name: string;
  driver_phone: string;
  monthly_fare: number;
  stops: string;
  departure_time: string;
  notes: string;
  student_count?: number;
  updated_at: string;
}

export interface TransportAllocation {
  id: number;
  route_id: number;
  route_name?: string;
  vehicle_no?: string;
  student_id: number;
  student_name?: string;
  student_code?: string;
  roll_no?: string;
  class_name?: string;
  phone?: string;
  pickup_stop: string;
  monthly_fare: number;
  notes: string;
  created_at: string;
}

export interface HostelRoom {
  id: number;
  hostel_name: string;
  room_no: string;
  room_type: string;
  capacity: number;
  monthly_fee: number;
  warden_name: string;
  notes: string;
  occupied_count?: number;
  updated_at: string;
}

export interface HostelAllocation {
  id: number;
  room_id: number;
  hostel_name?: string;
  room_no?: string;
  room_type?: string;
  student_id: number;
  student_name?: string;
  student_code?: string;
  roll_no?: string;
  class_name?: string;
  phone?: string;
  bed_no: string;
  join_date: string;
  monthly_fee: number;
  notes: string;
  created_at: string;
}

