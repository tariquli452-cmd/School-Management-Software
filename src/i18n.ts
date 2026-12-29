import type { Language, NavTab } from './types';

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

export const CLASS_LABELS_BN: Record<string, string> = {
  Nursery: 'নার্সারি (Nursery)',
  LKG: 'এলকেজি (LKG)',
  UKG: 'ইউকেজি (UKG)',
  'Class 1': '১ম শ্রেণি (Class 1)',
  'Class 2': '২য় শ্রেণি (Class 2)',
  'Class 3': '৩য় শ্রেণি (Class 3)',
  'Class 4': '৪র্থ শ্রেণি (Class 4)',
  'Class 5': '৫ম শ্রেণি (Class 5)',
  'Class 6': '৬ষ্ঠ শ্রেণি (Class 6)',
  'Class 7': '৭ম শ্রেণি (Class 7)',
  'Class 8': '৮ম শ্রেণি (Class 8)',
  'Class 9': '৯ম শ্রেণি (Class 9)',
  'Class 10': '১০ম শ্রেণি (Class 10)',
  'Class 11': '১১শ শ্রেণি (Class 11)',
  'Class 12': '১২শ শ্রেণি (Class 12)',
};

export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];

export const FEE_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
  'Annual / Admission',
];

export const DAYS_OF_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export const NAV_LABELS: Record<NavTab, { bn: string; en: string }> = {
  dashboard: { bn: 'ড্যাশবোর্ড', en: 'Dashboard' },
  admission: { bn: 'এডমিশন ফর্ম', en: 'Admission Form' },
  students: { bn: 'স্টুডেন্ট লিস্ট', en: 'Student List' },
  sections: { bn: 'ক্লাস ও সেকশন', en: 'Class & Sections' },
  promotion: { bn: 'ক্লাস প্রমোশন', en: 'Class Promotion' },
  attendance: { bn: 'দৈনিক হাজিরা', en: 'Attendance' },
  holidays: { bn: 'ছুটির ক্যালেন্ডার', en: 'Holiday Calendar' },
  teachers: { bn: 'টিচার্স ও নিয়োগ', en: 'Teachers & Staff' },
  payroll: { bn: 'স্টাফ বেতন / পেরোল', en: 'Staff Payroll' },
  fees: { bn: 'ফি ও বকেয়া রিপোর্ট', en: 'Fees & Due Report' },
  accounts: { bn: 'হিসাব ও আয়-ব্যয়', en: 'Accounts Ledger' },
  subjects: { bn: 'সাবজেক্ট ম্যানেজার', en: 'Subject Manager' },
  marks: { bn: 'মার্কস এন্ট্রি', en: 'Marks Entry' },
  marksheet: { bn: 'মার্কশিট জেনারেট', en: 'Marksheet' },
  examroutine: { bn: 'পরীক্ষার রুটিন ও সিট প্ল্যান', en: 'Exam Routine & Seat Plan' },
  admit: { bn: 'অ্যাডমিট কার্ড / হল টিকিট', en: 'Admit Card' },
  qrscanner: { bn: 'হল টিকিট QR স্ক্যানার', en: 'QR Hall Scanner' },
  idcard: { bn: 'স্টুডেন্ট আই কার্ড', en: 'Student ID Card' },
  certificates: { bn: 'সার্টিফিকেট (TC)', en: 'Certificates (TC)' },
  routine: { bn: 'ক্লাস রুটিন', en: 'Class Routine' },
  homework: { bn: 'হোমওয়ার্ক / অ্যাসাইনমেন্ট', en: 'Homework' },
  leaves: { bn: 'ছুটি ব্যবস্থাপনা', en: 'Leave Requests' },
  notices: { bn: 'নোটিশ বোর্ড', en: 'Notice Board' },
  alerts: { bn: 'WhatsApp / SMS অ্যালার্ট', en: 'WhatsApp / SMS Alerts' },
  auditlogs: { bn: 'অ্যাক্টিভিটি হিস্ট্রি (Audit Log)', en: 'Activity History' },
  library: { bn: 'লাইব্রেরি ম্যানেজমেন্ট', en: 'Library' },
  transport: { bn: 'ট্রান্সপোর্ট / বাস রুট', en: 'Transport & Bus Routes' },
  hostel: { bn: 'হোস্টেল ম্যানেজমেন্ট', en: 'Hostel' },
  settings: { bn: 'সেটিংস ও ডাটাবেজ', en: 'Settings & DB' },
  sheets: { bn: 'গুগল শিটস সিঙ্ক', en: 'Google Sheets' },
};

export function t(lang: Language, bn: string, en: string): string {
  return lang === 'bn' ? bn : en;
}

export function getGradeInfo(percentage: number): { grade: string; remark: string; passed: boolean } {
  const p = Math.round(percentage * 100) / 100;
  if (p >= 90) return { grade: 'AA', remark: 'Outstanding', passed: true };
  if (p >= 80) return { grade: 'A+', remark: 'Excellent', passed: true };
  if (p >= 60) return { grade: 'A', remark: 'Very Good', passed: true };
  if (p >= 45) return { grade: 'B+', remark: 'Good', passed: true };
  if (p >= 35) return { grade: 'B', remark: 'Satisfactory', passed: true };
  if (p >= 25) return { grade: 'C', remark: 'Marginal', passed: true };
  return { grade: 'D', remark: 'Disqualified', passed: false };
}

export function parseClassScope(classScope?: string): string[] {
  const raw = (classScope || '').trim();
  if (!raw || raw.toLowerCase() === 'all classes' || raw.toLowerCase() === 'all') {
    return ['All Classes'];
  }
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : ['All Classes'];
}

export function subjectMatchesClass(
  subject: { class_scope?: string },
  className?: string
): boolean {
  if (!className || className === 'ALL' || className === 'All Classes') return true;
  const scopes = parseClassScope(subject.class_scope);
  if (scopes.includes('All Classes')) return true;
  return scopes.includes(className);
}

export function getSubjectsForClass<T extends { class_scope?: string }>(
  subjects: T[],
  className?: string
): T[] {
  if (!className || className === 'ALL' || className === 'All Classes') return subjects;
  return subjects.filter((sub) => subjectMatchesClass(sub, className));
}

