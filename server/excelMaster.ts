import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { CLASS_LIST, DB_PATH, DEFAULT_SCHOOL_ID, db, normalizeSchoolId } from './db.ts';

export const MASTER_EXCEL_FILENAME = 'school_admissions_master.xlsx';
const DATA_DIR = path.resolve(path.dirname(DB_PATH));
const MAX_EMBEDDED_PHOTOS_PER_SHEET = 400;
const MAX_SINGLE_PHOTO_BYTES = 3 * 1024 * 1024;

// Serialize concurrent Excel syncs per school to prevent .tmp race conditions
const syncLocks = new Map<string, Promise<unknown>>();

function withSchoolSyncLock<T>(schoolId: string, fn: () => Promise<T>): Promise<T> {
  const prev = syncLocks.get(schoolId) || Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  syncLocks.set(
    schoolId,
    next.finally(() => {
      if (syncLocks.get(schoolId) === next) {
        syncLocks.delete(schoolId);
      }
    })
  );
  return next;
}

function getSchoolExcelPaths(schoolId: string): { filename: string; filePath: string; tmpPath: string } {
  const safeId = normalizeSchoolId(schoolId) || DEFAULT_SCHOOL_ID;
  const filename =
    safeId === DEFAULT_SCHOOL_ID
      ? MASTER_EXCEL_FILENAME
      : `school_admissions_master_${safeId.toLowerCase()}.xlsx`;
  const filePath = path.resolve(DATA_DIR, filename);
  const tmpPath = path.resolve(DATA_DIR, `.${filename}.tmp`);
  if (!filePath.startsWith(DATA_DIR + path.sep) || !tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid master Excel path configuration');
  }
  return { filename, filePath, tmpPath };
}

function sanitizeExcelCell(val: unknown): string | number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  const str = String(val ?? '').trim();
  if (!str) return '';
  if (/^\+[\d\s\-()]+$/.test(str)) {
    return str;
  }
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function getClassSortIndex(className: string): number {
  const idx = (CLASS_LIST as readonly string[]).indexOf(className);
  return idx >= 0 ? idx : 999;
}

function parseEmbeddedImage(
  rawUrl: string | undefined | null
): { buffer: Buffer; extension: 'jpeg' | 'png' | 'gif' } | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  const match = trimmed.match(/^data:image\/(jpeg|jpg|png|gif);base64,(.+)$/i);
  if (!match) return null;
  const extRaw = match[1].toLowerCase();
  const extension: 'jpeg' | 'png' | 'gif' =
    extRaw === 'png' ? 'png' : extRaw === 'gif' ? 'gif' : 'jpeg';
  try {
    const buffer = Buffer.from(match[2], 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > MAX_SINGLE_PHOTO_BYTES) {
      return null;
    }
    return { buffer, extension };
  } catch {
    return null;
  }
}

function styleHeaderRow(row: ExcelJS.Row, fillArgb = 'FF0D3440'): void {
  row.height = 24;
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fillArgb } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
    };
  });
}

function applyDataBorders(row: ExcelJS.Row): void {
  row.eachCell((cell) => {
    cell.font = { size: 10, name: 'Calibri', color: { argb: 'FF0F172A' } };
    if (!cell.alignment) {
      cell.alignment = { vertical: 'middle', wrapText: false };
    } else {
      cell.alignment = { ...cell.alignment, vertical: 'middle' };
    }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    };
  });
}

function addTabularSheet(
  workbook: ExcelJS.Workbook,
  name: string,
  columns: Array<{ header: string; key: string; width: number }>,
  rows: Array<Record<string, string | number>>,
  headerColor = 'FF0D3440'
): ExcelJS.Worksheet {
  const sheet = workbook.addWorksheet(name, {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = columns;
  styleHeaderRow(sheet.getRow(1), headerColor);

  for (const r of rows) {
    const added = sheet.addRow(r);
    applyDataBorders(added);
  }
  if (columns.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(rows.length + 1, 1), column: columns.length },
    };
  }
  return sheet;
}

function embedPhotoInCell(
  workbook: ExcelJS.Workbook,
  sheet: ExcelJS.Worksheet,
  rowNumber: number,
  photoColZeroBased: number,
  rawUrl: string | undefined | null,
  counter: { count: number }
): void {
  const cell = sheet.getRow(rowNumber).getCell(photoColZeroBased + 1);
  if (!rawUrl || !rawUrl.trim()) {
    cell.value = '';
    return;
  }
  if (counter.count >= MAX_EMBEDDED_PHOTOS_PER_SHEET) {
    cell.value = 'Photo limit reached';
    return;
  }
  const parsed = parseEmbeddedImage(rawUrl);
  if (!parsed) {
    const trimmed = rawUrl.trim();
    cell.value = /^https?:\/\//i.test(trimmed) ? trimmed : 'Unsupported image';
    return;
  }
  try {
    const imageId = workbook.addImage({
      buffer: parsed.buffer as unknown as ExcelJS.Buffer,
      extension: parsed.extension,
    });
    sheet.getRow(rowNumber).height = 48;
    cell.value = '';
    sheet.addImage(imageId, {
      tl: { col: photoColZeroBased + 0.08, row: rowNumber - 1 + 0.08 } as unknown as ExcelJS.Anchor,
      ext: { width: 54, height: 54 },
      editAs: 'oneCell',
    });
    counter.count += 1;
  } catch {
    cell.value = 'Photo error';
  }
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

interface SchoolMeta {
  school_id: string;
  school_name: string;
  registration_no: string;
  academic_session: string;
  phone: string;
  email: string;
  address: string;
}

async function buildWorkbook(schoolId: string): Promise<{
  workbook: ExcelJS.Workbook;
  stats: Omit<MasterExcelStats, 'fileExists' | 'fileSizeBytes'>;
}> {
  const safeId = normalizeSchoolId(schoolId) || DEFAULT_SCHOOL_ID;
  const { filename } = getSchoolExcelPaths(safeId);

  const school = db
    .prepare(
      'SELECT school_id, school_name, registration_no, academic_session, phone, email, address FROM schools WHERE school_id = ?'
    )
    .get(safeId) as SchoolMeta | undefined;

  const rawStudents = db
    .prepare(
      `SELECT student_code, roll_no, name, class_name, section, dob, father_name, mother_name,
              father_occupation, phone, email, aadhaar_no, blood_group, address, fee_due,
              admission_date, photo_url
       FROM students
       WHERE school_id = ?
       ORDER BY id ASC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const students = [...rawStudents].sort((a, b) => {
    const classDiff = getClassSortIndex(String(a.class_name)) - getClassSortIndex(String(b.class_name));
    if (classDiff !== 0) return classDiff;
    const secDiff = String(a.section || 'A').localeCompare(String(b.section || 'A'));
    if (secDiff !== 0) return secDiff;
    const rollA = Number(a.roll_no);
    const rollB = Number(b.roll_no);
    if (Number.isFinite(rollA) && Number.isFinite(rollB) && rollA !== rollB) {
      return rollA - rollB;
    }
    return String(a.roll_no || '').localeCompare(String(b.roll_no || ''));
  });

  const onlineApps = db
    .prepare(
      `SELECT application_no, admission_serial, assigned_roll_no, status, name, class_name, dob,
              father_name, mother_name, father_occupation, phone, email, aadhaar_no, blood_group,
              address, previous_school, student_code, payment_amount, payment_mode, transaction_ref,
              payment_status, admin_note, created_at, reviewed_at, photo_url
       FROM online_admissions
       WHERE school_id = ?
       ORDER BY id DESC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const teachers = db
    .prepare(
      `SELECT teacher_code, name, designation, phone, email, address, qualification, studied_subject,
              highest_education, experience, joining_date, salary, photo_url
       FROM teachers
       WHERE school_id = ?
       ORDER BY id ASC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const classSections = db
    .prepare(
      `SELECT cs.class_name, cs.section_name, cs.room_no, cs.updated_at,
              t.name as teacher_name, t.teacher_code,
              (SELECT COUNT(*) FROM students s
               WHERE s.school_id = cs.school_id
                 AND s.class_name = cs.class_name
                 AND COALESCE(NULLIF(s.section, ''), 'A') = cs.section_name) as student_count
       FROM class_sections cs
       LEFT JOIN teachers t ON t.id = cs.class_teacher_id AND t.school_id = cs.school_id
       WHERE cs.school_id = ?
       ORDER BY cs.class_name, cs.section_name ASC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const studentAtt = db
    .prepare(
      `SELECT a.att_date, a.class_name, s.section, s.roll_no, s.student_code, s.name as student_name,
              a.status, a.note, a.marked_by
       FROM attendance a
       JOIN students s ON s.id = a.student_id AND s.school_id = a.school_id
       WHERE a.school_id = ?
       ORDER BY a.att_date DESC, a.class_name, CAST(s.roll_no AS INTEGER)
       LIMIT 10000`
    )
    .all(safeId) as Array<Record<string, any>>;

  const teacherAtt = db
    .prepare(
      `SELECT ta.att_date, t.teacher_code, t.name as teacher_name, t.designation,
              ta.status, ta.note, ta.marked_by
       FROM teacher_attendance ta
       JOIN teachers t ON t.id = ta.teacher_id AND t.school_id = ta.school_id
       WHERE ta.school_id = ?
       ORDER BY ta.att_date DESC, t.name
       LIMIT 10000`
    )
    .all(safeId) as Array<Record<string, any>>;

  const marks = db
    .prepare(
      `SELECT s.class_name, s.section, s.roll_no, s.student_code, s.name as student_name,
              sub.code as subject_code, sub.name as subject_name,
              m.exam_term, m.marks_obtained, m.max_marks, m.remarks, m.updated_by, m.updated_at
       FROM marks m
       JOIN students s ON s.id = m.student_id AND s.school_id = m.school_id
       JOIN subjects sub ON sub.id = m.subject_id AND sub.school_id = m.school_id
       WHERE m.school_id = ?
       ORDER BY s.class_name, CAST(s.roll_no AS INTEGER), m.exam_term, sub.sort_order
       LIMIT 10000`
    )
    .all(safeId) as Array<Record<string, any>>;

  const fees = db
    .prepare(
      `SELECT f.receipt_no, f.payment_date, f.fee_month, s.student_code, s.name as student_name,
              s.class_name, s.roll_no, f.tuition_fee, f.admission_fee, f.exam_fee, f.book_fee,
              f.other_fee, f.total_amount, f.payment_mode, f.transaction_ref, f.notes
       FROM fees f
       JOIN students s ON s.id = f.student_id AND s.school_id = f.school_id
       WHERE f.school_id = ?
       ORDER BY f.payment_date DESC, f.id DESC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const ledger = db
    .prepare(
      `SELECT entry_date, entry_type, category, title, amount, payment_mode, reference_no, notes, created_by
       FROM accounts_ledger
       WHERE school_id = ?
       ORDER BY entry_date DESC, id DESC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const payroll = db
    .prepare(
      `SELECT p.salary_month, t.teacher_code, t.name as teacher_name, t.designation,
              p.base_salary, p.bonus, p.deduction, p.net_salary, p.status,
              p.payment_mode, p.payment_date, p.reference_no, p.notes, p.paid_by
       FROM teacher_payroll p
       JOIN teachers t ON t.id = p.teacher_id AND t.school_id = p.school_id
       WHERE p.school_id = ?
       ORDER BY p.salary_month DESC, t.name ASC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const homework = db
    .prepare(
      `SELECT class_name, subject_name, title, description, due_date, assigned_by, created_by_role, created_at
       FROM homework
       WHERE school_id = ?
       ORDER BY id DESC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const leaves = db
    .prepare(
      `SELECT applicant_role, applicant_code, applicant_name, class_name, leave_type,
              from_date, to_date, reason, status, admin_note, reviewed_by, reviewed_at, created_at
       FROM leave_requests
       WHERE school_id = ?
       ORDER BY id DESC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const notices = db
    .prepare(
      `SELECT notice_date, category, audience, title, body, created_by, created_at
       FROM notices
       WHERE school_id = ?
       ORDER BY notice_date DESC, id DESC`
    )
    .all(safeId) as Array<Record<string, any>>;

  const nowIso = new Date().toISOString();
  const pendingCount = onlineApps.filter((a) => a.status === 'pending').length;
  const approvedCount = onlineApps.filter((a) => a.status === 'approved').length;
  const rejectedCount = onlineApps.filter((a) => a.status === 'rejected').length;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = school?.school_name || 'School Management Software';
  workbook.created = new Date();
  workbook.modified = new Date();

  // 1. Admitted Students (with REAL embedded photos!)
  const stuSheet = addTabularSheet(
    workbook,
    'Admitted Students',
    [
      { header: 'Sl No', key: 'sl', width: 7 },
      { header: 'Photo', key: 'photo', width: 10 },
      { header: 'Student ID', key: 'student_code', width: 16 },
      { header: 'Roll No', key: 'roll_no', width: 9 },
      { header: 'Student Name', key: 'name', width: 22 },
      { header: 'Class', key: 'class_name', width: 12 },
      { header: 'Section', key: 'section', width: 9 },
      { header: 'Date of Birth', key: 'dob', width: 14 },
      { header: 'Father Name', key: 'father_name', width: 20 },
      { header: 'Mother Name', key: 'mother_name', width: 20 },
      { header: 'Occupation', key: 'father_occupation', width: 16 },
      { header: 'Phone / WhatsApp', key: 'phone', width: 16 },
      { header: 'Email', key: 'email', width: 24 },
      { header: 'Aadhaar No', key: 'aadhaar_no', width: 16 },
      { header: 'Blood Group', key: 'blood_group', width: 11 },
      { header: 'Address', key: 'address', width: 28 },
      { header: 'Fee Due (INR)', key: 'fee_due', width: 13 },
      { header: 'Admission Date', key: 'admission_date', width: 14 },
    ],
    students.map((s, idx) => ({
      sl: idx + 1,
      photo: '',
      student_code: sanitizeExcelCell(s.student_code),
      roll_no: sanitizeExcelCell(s.roll_no),
      name: sanitizeExcelCell(s.name),
      class_name: sanitizeExcelCell(s.class_name),
      section: sanitizeExcelCell(s.section || 'A'),
      dob: sanitizeExcelCell(s.dob),
      father_name: sanitizeExcelCell(s.father_name),
      mother_name: sanitizeExcelCell(s.mother_name),
      father_occupation: sanitizeExcelCell(s.father_occupation),
      phone: sanitizeExcelCell(s.phone),
      email: sanitizeExcelCell(s.email),
      aadhaar_no: sanitizeExcelCell(s.aadhaar_no),
      blood_group: sanitizeExcelCell(s.blood_group),
      address: sanitizeExcelCell(s.address),
      fee_due: Number.isFinite(Number(s.fee_due)) ? Number(s.fee_due) : 0,
      admission_date: sanitizeExcelCell(s.admission_date),
    })),
    'FF0D3440'
  );
  const stuPhotoCounter = { count: 0 };
  students.forEach((s, idx) => {
    embedPhotoInCell(workbook, stuSheet, idx + 2, 1, s.photo_url, stuPhotoCounter);
  });

  // 2. Online Applications (with embedded photos!)
  const onlineSheet = addTabularSheet(
    workbook,
    'Online Applications',
    [
      { header: 'Sl No', key: 'sl', width: 7 },
      { header: 'Photo', key: 'photo', width: 10 },
      { header: 'Application No', key: 'application_no', width: 18 },
      { header: 'Serial', key: 'admission_serial', width: 8 },
      { header: 'Status', key: 'status', width: 11 },
      { header: 'Student Name', key: 'name', width: 22 },
      { header: 'Applied Class', key: 'class_name', width: 13 },
      { header: 'Auto Roll', key: 'assigned_roll_no', width: 10 },
      { header: 'DOB', key: 'dob', width: 13 },
      { header: 'Father Name', key: 'father_name', width: 20 },
      { header: 'Mother Name', key: 'mother_name', width: 20 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Email', key: 'email', width: 24 },
      { header: 'Aadhaar No', key: 'aadhaar_no', width: 16 },
      { header: 'Blood Group', key: 'blood_group', width: 11 },
      { header: 'Address', key: 'address', width: 26 },
      { header: 'Previous School', key: 'previous_school', width: 20 },
      { header: 'Admission Fee', key: 'payment_amount', width: 13 },
      { header: 'Payment Mode', key: 'payment_mode', width: 13 },
      { header: 'UTR / Ref', key: 'transaction_ref', width: 18 },
      { header: 'Payment Status', key: 'payment_status', width: 14 },
      { header: 'Student ID', key: 'student_code', width: 15 },
      { header: 'Submitted At', key: 'created_at', width: 19 },
      { header: 'Admin Note', key: 'admin_note', width: 20 },
    ],
    onlineApps.map((a, idx) => ({
      sl: idx + 1,
      photo: '',
      application_no: sanitizeExcelCell(a.application_no),
      admission_serial: Number(a.admission_serial) > 0 ? Number(a.admission_serial) : '',
      status: sanitizeExcelCell(String(a.status || '').toUpperCase()),
      name: sanitizeExcelCell(a.name),
      class_name: sanitizeExcelCell(a.class_name),
      assigned_roll_no: sanitizeExcelCell(a.assigned_roll_no),
      dob: sanitizeExcelCell(a.dob),
      father_name: sanitizeExcelCell(a.father_name),
      mother_name: sanitizeExcelCell(a.mother_name),
      phone: sanitizeExcelCell(a.phone),
      email: sanitizeExcelCell(a.email),
      aadhaar_no: sanitizeExcelCell(a.aadhaar_no),
      blood_group: sanitizeExcelCell(a.blood_group),
      address: sanitizeExcelCell(a.address),
      previous_school: sanitizeExcelCell(a.previous_school),
      payment_amount: Number.isFinite(Number(a.payment_amount)) ? Number(a.payment_amount) : 0,
      payment_mode: sanitizeExcelCell(a.payment_mode),
      transaction_ref: sanitizeExcelCell(a.transaction_ref),
      payment_status: sanitizeExcelCell(String(a.payment_status || 'free').toUpperCase()),
      student_code: sanitizeExcelCell(a.student_code),
      created_at: sanitizeExcelCell(a.created_at ? String(a.created_at).slice(0, 19).replace('T', ' ') : ''),
      admin_note: sanitizeExcelCell(a.admin_note),
    })),
    'FF065F46'
  );
  const onlinePhotoCounter = { count: 0 };
  onlineApps.forEach((a, idx) => {
    embedPhotoInCell(workbook, onlineSheet, idx + 2, 1, a.photo_url, onlinePhotoCounter);
  });

  // 3. Teachers & Staff (with embedded photos!)
  const teacherSheet = addTabularSheet(
    workbook,
    'Teachers & Staff',
    [
      { header: 'Sl No', key: 'sl', width: 7 },
      { header: 'Photo', key: 'photo', width: 10 },
      { header: 'Staff ID', key: 'teacher_code', width: 15 },
      { header: 'Name', key: 'name', width: 22 },
      { header: 'Designation', key: 'designation', width: 18 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Email', key: 'email', width: 24 },
      { header: 'Qualification', key: 'qualification', width: 18 },
      { header: 'Subject', key: 'studied_subject', width: 16 },
      { header: 'Experience', key: 'experience', width: 14 },
      { header: 'Joining Date', key: 'joining_date', width: 14 },
      { header: 'Monthly Salary', key: 'salary', width: 14 },
      { header: 'Address', key: 'address', width: 26 },
    ],
    teachers.map((tr, idx) => ({
      sl: idx + 1,
      photo: '',
      teacher_code: sanitizeExcelCell(tr.teacher_code),
      name: sanitizeExcelCell(tr.name),
      designation: sanitizeExcelCell(tr.designation),
      phone: sanitizeExcelCell(tr.phone),
      email: sanitizeExcelCell(tr.email),
      qualification: sanitizeExcelCell(tr.qualification),
      studied_subject: sanitizeExcelCell(tr.studied_subject),
      experience: sanitizeExcelCell(tr.experience),
      joining_date: sanitizeExcelCell(tr.joining_date),
      salary: sanitizeExcelCell(tr.salary),
      address: sanitizeExcelCell(tr.address),
    })),
    'FF3730A3'
  );
  const teacherPhotoCounter = { count: 0 };
  teachers.forEach((tr, idx) => {
    embedPhotoInCell(workbook, teacherSheet, idx + 2, 1, tr.photo_url, teacherPhotoCounter);
  });

  // 4. Class Sections
  addTabularSheet(
    workbook,
    'Class Sections',
    [
      { header: 'Class', key: 'class_name', width: 14 },
      { header: 'Section', key: 'section_name', width: 10 },
      { header: 'Room No', key: 'room_no', width: 12 },
      { header: 'Class Teacher', key: 'teacher_name', width: 22 },
      { header: 'Teacher ID', key: 'teacher_code', width: 15 },
      { header: 'Students', key: 'student_count', width: 11 },
    ],
    classSections.map((c) => ({
      class_name: sanitizeExcelCell(c.class_name),
      section_name: sanitizeExcelCell(c.section_name),
      room_no: sanitizeExcelCell(c.room_no),
      teacher_name: sanitizeExcelCell(c.teacher_name || 'Unassigned'),
      teacher_code: sanitizeExcelCell(c.teacher_code || ''),
      student_count: Number(c.student_count) || 0,
    })),
    'FF0284C7'
  );

  // 5. Student Attendance
  addTabularSheet(
    workbook,
    'Student Attendance',
    [
      { header: 'Date', key: 'att_date', width: 13 },
      { header: 'Class', key: 'class_name', width: 12 },
      { header: 'Section', key: 'section', width: 9 },
      { header: 'Roll', key: 'roll_no', width: 8 },
      { header: 'Student ID', key: 'student_code', width: 15 },
      { header: 'Student Name', key: 'student_name', width: 22 },
      { header: 'Status', key: 'status', width: 11 },
      { header: 'Note', key: 'note', width: 24 },
      { header: 'Marked By', key: 'marked_by', width: 18 },
    ],
    studentAtt.map((a) => ({
      att_date: sanitizeExcelCell(a.att_date),
      class_name: sanitizeExcelCell(a.class_name),
      section: sanitizeExcelCell(a.section || 'A'),
      roll_no: sanitizeExcelCell(a.roll_no),
      student_code: sanitizeExcelCell(a.student_code),
      student_name: sanitizeExcelCell(a.student_name),
      status: sanitizeExcelCell(String(a.status || '').toUpperCase()),
      note: sanitizeExcelCell(a.note),
      marked_by: sanitizeExcelCell(a.marked_by),
    })),
    'FF0E7490'
  );

  // 6. Teacher Attendance
  addTabularSheet(
    workbook,
    'Teacher Attendance',
    [
      { header: 'Date', key: 'att_date', width: 13 },
      { header: 'Staff ID', key: 'teacher_code', width: 15 },
      { header: 'Name', key: 'teacher_name', width: 22 },
      { header: 'Designation', key: 'designation', width: 18 },
      { header: 'Status', key: 'status', width: 11 },
      { header: 'Note', key: 'note', width: 24 },
      { header: 'Marked By', key: 'marked_by', width: 18 },
    ],
    teacherAtt.map((a) => ({
      att_date: sanitizeExcelCell(a.att_date),
      teacher_code: sanitizeExcelCell(a.teacher_code),
      teacher_name: sanitizeExcelCell(a.teacher_name),
      designation: sanitizeExcelCell(a.designation),
      status: sanitizeExcelCell(String(a.status || '').toUpperCase()),
      note: sanitizeExcelCell(a.note),
      marked_by: sanitizeExcelCell(a.marked_by),
    })),
    'FF155E75'
  );

  // 7. Marks
  addTabularSheet(
    workbook,
    'Marks',
    [
      { header: 'Class', key: 'class_name', width: 12 },
      { header: 'Section', key: 'section', width: 9 },
      { header: 'Roll', key: 'roll_no', width: 8 },
      { header: 'Student ID', key: 'student_code', width: 15 },
      { header: 'Student Name', key: 'student_name', width: 22 },
      { header: 'Exam Term', key: 'exam_term', width: 14 },
      { header: 'Subject Code', key: 'subject_code', width: 13 },
      { header: 'Subject', key: 'subject_name', width: 20 },
      { header: 'Obtained', key: 'marks_obtained', width: 11 },
      { header: 'Max Marks', key: 'max_marks', width: 11 },
      { header: 'Remarks', key: 'remarks', width: 18 },
      { header: 'Updated By', key: 'updated_by', width: 16 },
    ],
    marks.map((m) => ({
      class_name: sanitizeExcelCell(m.class_name),
      section: sanitizeExcelCell(m.section || 'A'),
      roll_no: sanitizeExcelCell(m.roll_no),
      student_code: sanitizeExcelCell(m.student_code),
      student_name: sanitizeExcelCell(m.student_name),
      exam_term: sanitizeExcelCell(m.exam_term),
      subject_code: sanitizeExcelCell(m.subject_code),
      subject_name: sanitizeExcelCell(m.subject_name),
      marks_obtained: Number(m.marks_obtained) || 0,
      max_marks: Number(m.max_marks) || 0,
      remarks: sanitizeExcelCell(m.remarks),
      updated_by: sanitizeExcelCell(m.updated_by),
    })),
    'FF6D28D9'
  );

  // 8. Fee Receipts
  addTabularSheet(
    workbook,
    'Fee Receipts',
    [
      { header: 'Receipt No', key: 'receipt_no', width: 16 },
      { header: 'Date', key: 'payment_date', width: 13 },
      { header: 'Fee Month', key: 'fee_month', width: 16 },
      { header: 'Student ID', key: 'student_code', width: 15 },
      { header: 'Student Name', key: 'student_name', width: 22 },
      { header: 'Class', key: 'class_name', width: 12 },
      { header: 'Roll', key: 'roll_no', width: 8 },
      { header: 'Tuition', key: 'tuition_fee', width: 10 },
      { header: 'Admission', key: 'admission_fee', width: 11 },
      { header: 'Exam', key: 'exam_fee', width: 10 },
      { header: 'Books', key: 'book_fee', width: 10 },
      { header: 'Other', key: 'other_fee', width: 10 },
      { header: 'Total (INR)', key: 'total_amount', width: 13 },
      { header: 'Mode', key: 'payment_mode', width: 12 },
      { header: 'Txn Ref', key: 'transaction_ref', width: 18 },
      { header: 'Notes', key: 'notes', width: 22 },
    ],
    fees.map((f) => ({
      receipt_no: sanitizeExcelCell(f.receipt_no),
      payment_date: sanitizeExcelCell(f.payment_date),
      fee_month: sanitizeExcelCell(f.fee_month),
      student_code: sanitizeExcelCell(f.student_code),
      student_name: sanitizeExcelCell(f.student_name),
      class_name: sanitizeExcelCell(f.class_name),
      roll_no: sanitizeExcelCell(f.roll_no),
      tuition_fee: Number(f.tuition_fee) || 0,
      admission_fee: Number(f.admission_fee) || 0,
      exam_fee: Number(f.exam_fee) || 0,
      book_fee: Number(f.book_fee) || 0,
      other_fee: Number(f.other_fee) || 0,
      total_amount: Number(f.total_amount) || 0,
      payment_mode: sanitizeExcelCell(f.payment_mode),
      transaction_ref: sanitizeExcelCell(f.transaction_ref),
      notes: sanitizeExcelCell(f.notes),
    })),
    'FF15803D'
  );

  // 9. Accounts Ledger
  addTabularSheet(
    workbook,
    'Accounts Ledger',
    [
      { header: 'Date', key: 'entry_date', width: 13 },
      { header: 'Type', key: 'entry_type', width: 11 },
      { header: 'Category', key: 'category', width: 18 },
      { header: 'Title', key: 'title', width: 26 },
      { header: 'Amount (INR)', key: 'amount', width: 14 },
      { header: 'Mode', key: 'payment_mode', width: 12 },
      { header: 'Ref No', key: 'reference_no', width: 16 },
      { header: 'Notes', key: 'notes', width: 26 },
      { header: 'Created By', key: 'created_by', width: 16 },
    ],
    ledger.map((l) => ({
      entry_date: sanitizeExcelCell(l.entry_date),
      entry_type: sanitizeExcelCell(String(l.entry_type || '').toUpperCase()),
      category: sanitizeExcelCell(l.category),
      title: sanitizeExcelCell(l.title),
      amount: Number(l.amount) || 0,
      payment_mode: sanitizeExcelCell(l.payment_mode),
      reference_no: sanitizeExcelCell(l.reference_no),
      notes: sanitizeExcelCell(l.notes),
      created_by: sanitizeExcelCell(l.created_by),
    })),
    'FF065F46'
  );

  // 10. Payroll
  addTabularSheet(
    workbook,
    'Payroll',
    [
      { header: 'Month', key: 'salary_month', width: 12 },
      { header: 'Staff ID', key: 'teacher_code', width: 15 },
      { header: 'Staff Name', key: 'teacher_name', width: 22 },
      { header: 'Designation', key: 'designation', width: 18 },
      { header: 'Base Salary', key: 'base_salary', width: 13 },
      { header: 'Bonus', key: 'bonus', width: 11 },
      { header: 'Deduction', key: 'deduction', width: 11 },
      { header: 'Net Salary', key: 'net_salary', width: 13 },
      { header: 'Status', key: 'status', width: 11 },
      { header: 'Mode', key: 'payment_mode', width: 12 },
      { header: 'Payment Date', key: 'payment_date', width: 13 },
      { header: 'Ref No', key: 'reference_no', width: 16 },
      { header: 'Notes', key: 'notes', width: 22 },
      { header: 'Paid By', key: 'paid_by', width: 15 },
    ],
    payroll.map((p) => ({
      salary_month: sanitizeExcelCell(p.salary_month),
      teacher_code: sanitizeExcelCell(p.teacher_code),
      teacher_name: sanitizeExcelCell(p.teacher_name),
      designation: sanitizeExcelCell(p.designation),
      base_salary: Number(p.base_salary) || 0,
      bonus: Number(p.bonus) || 0,
      deduction: Number(p.deduction) || 0,
      net_salary: Number(p.net_salary) || 0,
      status: sanitizeExcelCell(String(p.status || '').toUpperCase()),
      payment_mode: sanitizeExcelCell(p.payment_mode),
      payment_date: sanitizeExcelCell(p.payment_date),
      reference_no: sanitizeExcelCell(p.reference_no),
      notes: sanitizeExcelCell(p.notes),
      paid_by: sanitizeExcelCell(p.paid_by),
    })),
    'FF115E59'
  );

  // 11. Homework
  addTabularSheet(
    workbook,
    'Homework',
    [
      { header: 'Class', key: 'class_name', width: 12 },
      { header: 'Subject', key: 'subject_name', width: 16 },
      { header: 'Title', key: 'title', width: 26 },
      { header: 'Description', key: 'description', width: 34 },
      { header: 'Due Date', key: 'due_date', width: 13 },
      { header: 'Assigned By', key: 'assigned_by', width: 18 },
      { header: 'Role', key: 'created_by_role', width: 10 },
      { header: 'Created At', key: 'created_at', width: 19 },
    ],
    homework.map((h) => ({
      class_name: sanitizeExcelCell(h.class_name),
      subject_name: sanitizeExcelCell(h.subject_name),
      title: sanitizeExcelCell(h.title),
      description: sanitizeExcelCell(h.description),
      due_date: sanitizeExcelCell(h.due_date),
      assigned_by: sanitizeExcelCell(h.assigned_by),
      created_by_role: sanitizeExcelCell(h.created_by_role),
      created_at: sanitizeExcelCell(h.created_at ? String(h.created_at).slice(0, 19).replace('T', ' ') : ''),
    })),
    'FF1D4ED8'
  );

  // 12. Leave Requests
  addTabularSheet(
    workbook,
    'Leave Requests',
    [
      { header: 'Role', key: 'applicant_role', width: 10 },
      { header: 'Code', key: 'applicant_code', width: 15 },
      { header: 'Applicant Name', key: 'applicant_name', width: 22 },
      { header: 'Class', key: 'class_name', width: 12 },
      { header: 'Leave Type', key: 'leave_type', width: 14 },
      { header: 'From', key: 'from_date', width: 12 },
      { header: 'To', key: 'to_date', width: 12 },
      { header: 'Reason', key: 'reason', width: 30 },
      { header: 'Status', key: 'status', width: 11 },
      { header: 'Admin Note', key: 'admin_note', width: 22 },
      { header: 'Reviewed By', key: 'reviewed_by', width: 16 },
    ],
    leaves.map((lv) => ({
      applicant_role: sanitizeExcelCell(lv.applicant_role),
      applicant_code: sanitizeExcelCell(lv.applicant_code),
      applicant_name: sanitizeExcelCell(lv.applicant_name),
      class_name: sanitizeExcelCell(lv.class_name),
      leave_type: sanitizeExcelCell(lv.leave_type),
      from_date: sanitizeExcelCell(lv.from_date),
      to_date: sanitizeExcelCell(lv.to_date),
      reason: sanitizeExcelCell(lv.reason),
      status: sanitizeExcelCell(String(lv.status || '').toUpperCase()),
      admin_note: sanitizeExcelCell(lv.admin_note),
      reviewed_by: sanitizeExcelCell(lv.reviewed_by),
    })),
    'FFB45309'
  );

  // 13. Notices
  addTabularSheet(
    workbook,
    'Notices',
    [
      { header: 'Date', key: 'notice_date', width: 13 },
      { header: 'Category', key: 'category', width: 12 },
      { header: 'Audience', key: 'audience', width: 12 },
      { header: 'Title', key: 'title', width: 28 },
      { header: 'Body', key: 'body', width: 48 },
      { header: 'Created By', key: 'created_by', width: 18 },
    ],
    notices.map((n) => ({
      notice_date: sanitizeExcelCell(n.notice_date),
      category: sanitizeExcelCell(n.category),
      audience: sanitizeExcelCell(n.audience),
      title: sanitizeExcelCell(n.title),
      body: sanitizeExcelCell(n.body),
      created_by: sanitizeExcelCell(n.created_by),
    })),
    'FFDC2626'
  );

  // 14. Summary
  const classCounts = new Map<string, number>();
  for (const s of students) {
    const cls = String(s.class_name || '');
    classCounts.set(cls, (classCounts.get(cls) || 0) + 1);
  }
  const summarySheet = workbook.addWorksheet('Summary');
  summarySheet.columns = [{ width: 34 }, { width: 46 }];
  const titleRow = summarySheet.addRow(['School Management Master Register', '']);
  titleRow.font = { bold: true, size: 13, color: { argb: 'FFFFFFFF' } };
  titleRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D3440' } };
  titleRow.height = 28;
  summarySheet.mergeCells('A1:B1');

  const metaRows: Array<[string, string | number]> = [
    ['School ID', sanitizeExcelCell(safeId)],
    ['School Name', sanitizeExcelCell(school?.school_name || '')],
    ['Registration No', sanitizeExcelCell(school?.registration_no || '')],
    ['Academic Session', sanitizeExcelCell(school?.academic_session || '')],
    ['Phone', sanitizeExcelCell(school?.phone || '')],
    ['Email', sanitizeExcelCell(school?.email || '')],
    ['Address', sanitizeExcelCell(school?.address || '')],
    ['Last Updated (UTC)', nowIso.slice(0, 19).replace('T', ' ')],
    ['', ''],
    ['Module Summary', 'Count'],
    ['Total Admitted Students', students.length],
    ['Embedded Student Photos', stuPhotoCounter.count],
    ['Online Applications (Total)', onlineApps.length],
    ['Pending Applications', pendingCount],
    ['Approved Applications', approvedCount],
    ['Rejected Applications', rejectedCount],
    ['Teachers & Staff', teachers.length],
    ['Embedded Staff Photos', teacherPhotoCounter.count],
    ['Class Sections Defined', classSections.length],
    ['Student Attendance Logs (max 10k)', studentAtt.length],
    ['Teacher Attendance Logs (max 10k)', teacherAtt.length],
    ['Exam Marks Rows (max 10k)', marks.length],
    ['Fee Receipts', fees.length],
    ['Accounts Ledger Entries', ledger.length],
    ['Payroll Records', payroll.length],
    ['Homework Assignments', homework.length],
    ['Leave Requests', leaves.length],
    ['School Notices', notices.length],
    ['', ''],
    ['Class-wise Admitted Students', 'Students'],
  ];

  for (const [k, v] of metaRows) {
    const r = summarySheet.addRow([k, v]);
    if (k === 'Module Summary' || k === 'Class-wise Admitted Students') {
      styleHeaderRow(r, 'FF334155');
    } else if (k) {
      applyDataBorders(r);
      r.getCell(1).font = { bold: true, size: 10 };
    }
  }

  for (const cls of CLASS_LIST) {
    const r = summarySheet.addRow([cls, classCounts.get(cls) || 0]);
    applyDataBorders(r);
  }
  for (const [cls, count] of classCounts.entries()) {
    if (!(CLASS_LIST as readonly string[]).includes(cls)) {
      const r = summarySheet.addRow([sanitizeExcelCell(cls), count]);
      applyDataBorders(r);
    }
  }

  return {
    workbook,
    stats: {
      filename,
      totalAdmitted: students.length,
      totalOnlineApplications: onlineApps.length,
      pendingApplications: pendingCount,
      approvedApplications: approvedCount,
      rejectedApplications: rejectedCount,
      lastSyncedAt: nowIso,
    },
  };
}

export async function syncMasterAdmissionsExcel(
  schoolId: string = DEFAULT_SCHOOL_ID
): Promise<MasterExcelStats> {
  const safeId = normalizeSchoolId(schoolId) || DEFAULT_SCHOOL_ID;
  return withSchoolSyncLock(safeId, async () => {
    const { filePath, tmpPath } = getSchoolExcelPaths(safeId);
    const { workbook, stats } = await buildWorkbook(safeId);
    const rawBuffer = await workbook.xlsx.writeBuffer();
    const buffer = Buffer.from(rawBuffer as ArrayBuffer);
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, filePath);
    return {
      ...stats,
      fileExists: true,
      fileSizeBytes: buffer.byteLength,
    };
  });
}

export async function getMasterExcelBufferAndSync(schoolId: string = DEFAULT_SCHOOL_ID): Promise<{
  buffer: Buffer;
  stats: MasterExcelStats;
}> {
  const safeId = normalizeSchoolId(schoolId) || DEFAULT_SCHOOL_ID;
  const { filePath } = getSchoolExcelPaths(safeId);
  const stats = await syncMasterAdmissionsExcel(safeId);
  const buffer = fs.readFileSync(filePath);
  return { buffer, stats };
}

export function getMasterExcelStatus(schoolId: string = DEFAULT_SCHOOL_ID): MasterExcelStats {
  const safeId = normalizeSchoolId(schoolId) || DEFAULT_SCHOOL_ID;
  const { filename, filePath } = getSchoolExcelPaths(safeId);
  const totalAdmitted = (
    db.prepare('SELECT COUNT(*) as cnt FROM students WHERE school_id = ?').get(safeId) as { cnt: number }
  ).cnt;
  const counts = db
    .prepare(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) as approved,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected
       FROM online_admissions
       WHERE school_id = ?`
    )
    .get(safeId) as {
    total: number;
    pending: number | null;
    approved: number | null;
    rejected: number | null;
  };

  let fileExists = false;
  let fileSizeBytes = 0;
  let lastSyncedAt = '';
  try {
    const st = fs.statSync(filePath);
    fileExists = st.isFile();
    fileSizeBytes = st.size;
    lastSyncedAt = st.mtime.toISOString();
  } catch {
    fileExists = false;
  }

  return {
    filename,
    totalAdmitted,
    totalOnlineApplications: counts.total || 0,
    pendingApplications: counts.pending || 0,
    approvedApplications: counts.approved || 0,
    rejectedApplications: counts.rejected || 0,
    lastSyncedAt,
    fileExists,
    fileSizeBytes,
  };
}
