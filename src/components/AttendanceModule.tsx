import { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarCheck, CheckCircle2, Clock, Download, Printer, Save, Trash2, UserCheck, XCircle } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { CLASS_LABELS_BN, CLASS_LIST, t } from '../i18n';
import type {
  AttendanceRecord,
  AttendanceStatus,
  HolidayRecord,
  Language,
  MonthlyAttendanceSummary,
  MonthlyTeacherAttendanceSummary,
  SchoolSettings,
  Student,
  StudentMyAttendanceSummary,
  Teacher,
  TeacherAttendanceRecord,
  UserRole,
} from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface AttendanceModuleProps {
  settings: SchoolSettings;
  students: Student[];
  teachers?: Teacher[];
  role?: UserRole;
  lang: Language;
}

export default function AttendanceModule({ settings, students, teachers = [], role = 'admin', lang }: AttendanceModuleProps) {
  const isAdmin = role === 'admin';
  const isStudent = role === 'student';
  const canEditStudents = role === 'admin' || role === 'teacher';
  const canEditStaff = role === 'admin';
  const reportSheetRef = useRef<HTMLDivElement>(null);
  const [registerType, setRegisterType] = useState<'students' | 'teachers'>('students');
  const canEditCurrent = registerType === 'teachers' ? canEditStaff : canEditStudents;
  const [selectedClass, setSelectedClass] = useState<string>(CLASS_LIST[0]);
  const [attDate, setAttDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [monthFilter, setMonthFilter] = useState<string>(new Date().toISOString().slice(0, 7));
  const [viewMode, setViewMode] = useState<'daily' | 'monthly'>('daily');

  const [statusMap, setStatusMap] = useState<Record<number, { status: AttendanceStatus; note: string }>>({});
  const [monthlyRows, setMonthlyRows] = useState<MonthlyAttendanceSummary[]>([]);
  const [staffStatusMap, setStaffStatusMap] = useState<Record<number, { status: AttendanceStatus; note: string }>>({});
  const [staffMonthlyRows, setStaffMonthlyRows] = useState<MonthlyTeacherAttendanceSummary[]>([]);
  const [mySummary, setMySummary] = useState<StudentMyAttendanceSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [dateHolidays, setDateHolidays] = useState<HolidayRecord[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isStudent || viewMode !== 'daily' || !attDate) {
      setDateHolidays([]);
      return;
    }
    let active = true;
    apiFetch<{ isHoliday: boolean; holidays: HolidayRecord[] }>(
      `/api/holidays/check?date=${encodeURIComponent(attDate)}`
    )
      .then((res) => {
        if (active) setDateHolidays(res.holidays || []);
      })
      .catch(() => {
        if (active) setDateHolidays([]);
      });
    return () => {
      active = false;
    };
  }, [isStudent, viewMode, attDate]);

  useEffect(() => {
    if (!isStudent) return;
    let active = true;
    setLoading(true);
    apiFetch<StudentMyAttendanceSummary>('/api/attendance/my-summary')
      .then((res) => {
        if (active) setMySummary(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isStudent]);

  const classStudents = useMemo(
    () =>
      students
        .filter((s) => s.class_name === selectedClass)
        .sort((a, b) => Number(a.roll_no || 0) - Number(b.roll_no || 0)),
    [students, selectedClass]
  );

  useEffect(() => {
    if (isStudent || viewMode !== 'daily' || registerType !== 'students') return;
    let active = true;
    setLoading(true);
    apiFetch<AttendanceRecord[]>(
      `/api/attendance?className=${encodeURIComponent(selectedClass)}&date=${encodeURIComponent(attDate)}`
    )
      .then((rows) => {
        if (!active) return;
        const map: Record<number, { status: AttendanceStatus; note: string }> = {};
        for (const r of rows) {
          map[r.student_id] = { status: r.status, note: r.note || '' };
        }
        setStatusMap(map);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedClass, attDate, viewMode, registerType]);

  useEffect(() => {
    if (isStudent || viewMode !== 'monthly' || registerType !== 'students') return;
    let active = true;
    setLoading(true);
    apiFetch<MonthlyAttendanceSummary[]>(
      `/api/attendance/monthly?className=${encodeURIComponent(selectedClass)}&month=${encodeURIComponent(monthFilter)}`
    )
      .then((rows) => {
        if (active) setMonthlyRows(rows);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedClass, monthFilter, viewMode, registerType]);

  useEffect(() => {
    if (isStudent || viewMode !== 'daily' || registerType !== 'teachers') return;
    let active = true;
    setLoading(true);
    apiFetch<TeacherAttendanceRecord[]>(`/api/teacher-attendance?date=${encodeURIComponent(attDate)}`)
      .then((rows) => {
        if (!active) return;
        const map: Record<number, { status: AttendanceStatus; note: string }> = {};
        for (const r of rows) {
          map[r.teacher_id] = { status: r.status, note: r.note || '' };
        }
        setStaffStatusMap(map);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attDate, viewMode, registerType]);

  useEffect(() => {
    if (isStudent || viewMode !== 'monthly' || registerType !== 'teachers') return;
    let active = true;
    setLoading(true);
    apiFetch<MonthlyTeacherAttendanceSummary[]>(
      `/api/teacher-attendance/monthly?month=${encodeURIComponent(monthFilter)}`
    )
      .then((rows) => {
        if (active) setStaffMonthlyRows(rows);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [monthFilter, viewMode, registerType]);

  const setStudentStatus = (studentId: number, status: AttendanceStatus) => {
    setStatusMap((prev) => ({
      ...prev,
      [studentId]: { status, note: prev[studentId]?.note || '' },
    }));
  };

  const setStudentNote = (studentId: number, note: string) => {
    setStatusMap((prev) => ({
      ...prev,
      [studentId]: { status: prev[studentId]?.status || 'present', note },
    }));
  };

  const markAll = (status: AttendanceStatus) => {
    const next: Record<number, { status: AttendanceStatus; note: string }> = {};
    for (const s of classStudents) {
      next[s.id] = { status, note: statusMap[s.id]?.note || '' };
    }
    setStatusMap(next);
  };

  const dailySummary = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    for (const s of classStudents) {
      const st = statusMap[s.id]?.status || 'present';
      if (st === 'present') present += 1;
      else if (st === 'absent') absent += 1;
      else late += 1;
    }
    return { present, absent, late, total: classStudents.length };
  }, [classStudents, statusMap]);

  const handleSaveAttendance = async () => {
    if (!canEditStudents || classStudents.length === 0) return;
    setSaving(true);
    setMessage(null);
    try {
      const entries = classStudents.map((s) => ({
        student_id: s.id,
        status: statusMap[s.id]?.status || 'present',
        note: statusMap[s.id]?.note || '',
      }));
      await apiFetch('/api/attendance/batch', {
        method: 'PUT',
        body: JSON.stringify({
          class_name: selectedClass,
          att_date: attDate,
          entries,
        }),
      });
      setMessage({
        type: 'success',
        text: t(
          lang,
          `${selectedClass} (${attDate}) এর হাজিরা সফলভাবে সেভ হয়েছে!`,
          `Attendance saved for ${selectedClass} (${attDate})!`
        ),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save attendance' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAttendance = async () => {
    if (!isAdmin) return;
    if (!window.confirm(t(lang, `${selectedClass} (${attDate}) এর হাজিরা স্থায়ীভাবে মুছে ফেলবেন?`, `Delete saved attendance for ${selectedClass} (${attDate})?`))) {
      return;
    }
    setDeleting(true);
    setMessage(null);
    try {
      await apiFetch(
        `/api/attendance?className=${encodeURIComponent(selectedClass)}&date=${encodeURIComponent(attDate)}`,
        { method: 'DELETE' }
      );
      setStatusMap({});
      setMessage({
        type: 'success',
        text: t(
          lang,
          `${selectedClass} (${attDate}) এর হাজিরা মুছে ফেলা হয়েছে।`,
          `Attendance deleted for ${selectedClass} (${attDate}).`
        ),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to delete attendance' });
    } finally {
      setDeleting(false);
    }
  };

  const setTeacherStatus = (teacherId: number, status: AttendanceStatus) => {
    setStaffStatusMap((prev) => ({
      ...prev,
      [teacherId]: { status, note: prev[teacherId]?.note || '' },
    }));
  };

  const setTeacherNote = (teacherId: number, note: string) => {
    setStaffStatusMap((prev) => ({
      ...prev,
      [teacherId]: { status: prev[teacherId]?.status || 'present', note },
    }));
  };

  const markAllStaff = (status: AttendanceStatus) => {
    const next: Record<number, { status: AttendanceStatus; note: string }> = {};
    for (const tc of teachers) {
      next[tc.id] = { status, note: staffStatusMap[tc.id]?.note || '' };
    }
    setStaffStatusMap(next);
  };

  const staffDailySummary = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    for (const tc of teachers) {
      const st = staffStatusMap[tc.id]?.status || 'present';
      if (st === 'present') present += 1;
      else if (st === 'absent') absent += 1;
      else late += 1;
    }
    return { present, absent, late, total: teachers.length };
  }, [teachers, staffStatusMap]);

  const handleSaveStaffAttendance = async () => {
    if (!canEditStaff || teachers.length === 0) return;
    setSaving(true);
    setMessage(null);
    try {
      const records = teachers.map((tc) => ({
        teacher_id: tc.id,
        status: staffStatusMap[tc.id]?.status || 'present',
        note: staffStatusMap[tc.id]?.note || '',
      }));
      await apiFetch('/api/teacher-attendance', {
        method: 'POST',
        body: JSON.stringify({ date: attDate, records }),
      });
      setMessage({
        type: 'success',
        text: t(
          lang,
          `শিক্ষক ও স্টাফদের (${attDate}) হাজিরা সফলভাবে সেভ হয়েছে!`,
          `Staff attendance saved for ${attDate}!`
        ),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save staff attendance' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStaffAttendance = async () => {
    if (!canEditStaff) return;
    if (!window.confirm(t(lang, `শিক্ষক/স্টাফ (${attDate}) এর হাজিরা স্থায়ীভাবে মুছে ফেলবেন?`, `Delete saved staff attendance for ${attDate}?`))) {
      return;
    }
    setDeleting(true);
    setMessage(null);
    try {
      await apiFetch(`/api/teacher-attendance?date=${encodeURIComponent(attDate)}`, { method: 'DELETE' });
      setStaffStatusMap({});
      setMessage({
        type: 'success',
        text: t(lang, `${attDate} এর শিক্ষক হাজিরা মুছে ফেলা হয়েছে।`, `Staff attendance deleted for ${attDate}.`),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to delete staff attendance' });
    } finally {
      setDeleting(false);
    }
  };

  const handleExportMonthly = () => {
    if (registerType === 'teachers') {
      const rows = staffMonthlyRows.map((r) => {
        const pct = r.total_marked > 0 ? Math.round(((r.present_days + r.late_days) / r.total_marked) * 100) : 0;
        return {
          'Teacher Code': r.teacher_code,
          Name: r.name,
          Designation: r.designation,
          Month: monthFilter,
          Present: r.present_days,
          Absent: r.absent_days,
          Late: r.late_days,
          'Working Days': r.total_marked,
          'Attendance %': `${pct}%`,
        };
      });
      exportRowsToExcel(rows, `staff_attendance_${monthFilter}.xlsx`, 'Staff Attendance');
      return;
    }
    const rows = monthlyRows.map((r) => {
      const pct = r.total_marked > 0 ? Math.round(((r.present_days + r.late_days) / r.total_marked) * 100) : 0;
      return {
        'Student ID': r.student_code,
        'Roll No': r.roll_no,
        'Student Name': r.name,
        Class: r.class_name,
        Month: monthFilter,
        Present: r.present_days,
        Absent: r.absent_days,
        Late: r.late_days,
        'Working Days': r.total_marked,
        'Attendance %': `${pct}%`,
      };
    });
    exportRowsToExcel(rows, `attendance_${selectedClass.replace(/\s+/g, '_')}_${monthFilter}.xlsx`, 'Attendance');
  };

  const activeSummary = registerType === 'students' ? dailySummary : staffDailySummary;

  if (isStudent) {
    const pct = mySummary?.percentage ?? 0;
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CalendarCheck className="w-6 h-6 text-cyan-700" />
            <div>
              <h2 className="text-base font-bold text-slate-950">
                {t(lang, 'আমার উপস্থিতির রিপোর্ট', 'My Attendance Report')}
              </h2>
              <p className="text-xs text-slate-500">
                {t(lang, 'আপনার মাসভিত্তিক ও দৈনিক উপস্থিতির সম্পূর্ণ বিবরণ।', 'Your monthly and date-wise attendance history.')}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-slate-500">{t(lang, 'মোট উপস্থিতির হার', 'Overall Attendance')}</div>
            <div className={`text-2xl font-bold ${pct >= 75 ? 'text-emerald-700' : pct >= 50 ? 'text-amber-700' : 'text-red-700'}`}>
              {pct}%
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-emerald-800">{t(lang, 'উপস্থিত (Present)', 'Present')}</div>
            <div className="text-2xl font-bold text-emerald-950 mt-1">{mySummary?.totalPresent ?? 0}</div>
          </div>
          <div className="bg-red-50 border border-red-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-red-800">{t(lang, 'অনুপস্থিত (Absent)', 'Absent')}</div>
            <div className="text-2xl font-bold text-red-950 mt-1">{mySummary?.totalAbsent ?? 0}</div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-amber-800">{t(lang, 'দেরি (Late)', 'Late')}</div>
            <div className="text-2xl font-bold text-amber-950 mt-1">{mySummary?.totalLate ?? 0}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-600">{t(lang, 'মোট ক্লাস দিবস', 'Total Marked Days')}</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{mySummary?.totalMarked ?? 0}</div>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-700 mb-2">
            <span>{t(lang, 'উপস্থিতির অগ্রগতি', 'Attendance Progress')}</span>
            <span>{pct}%</span>
          </div>
          <div className="w-full h-3 rounded-full bg-slate-100 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${pct >= 75 ? 'bg-emerald-600' : pct >= 50 ? 'bg-amber-500' : 'bg-red-500'}`}
              style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
            />
          </div>
        </div>

        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center text-sm text-slate-500">
            {t(lang, 'লোড হচ্ছে...', 'Loading...')}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 font-bold text-sm text-slate-900">
                {t(lang, 'মাসভিত্তিক সারসংক্ষেপ', 'Monthly Summary')}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="text-left px-3 py-2.5">{t(lang, 'মাস', 'Month')}</th>
                      <th className="text-center px-2 py-2.5 text-emerald-700">P</th>
                      <th className="text-center px-2 py-2.5 text-red-700">A</th>
                      <th className="text-center px-2 py-2.5 text-amber-700">L</th>
                      <th className="text-right px-3 py-2.5">%</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(mySummary?.monthly || []).length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                          {t(lang, 'এখনও কোনো হাজিরার তথ্য নেই।', 'No attendance records yet.')}
                        </td>
                      </tr>
                    ) : (
                      mySummary!.monthly.map((m) => {
                        const mp = m.total_marked > 0 ? Math.round(((m.present_days + m.late_days) / m.total_marked) * 100) : 0;
                        return (
                          <tr key={m.month}>
                            <td className="px-3 py-2.5 font-semibold text-slate-900">{m.month}</td>
                            <td className="px-2 py-2.5 text-center font-bold text-emerald-700">{m.present_days}</td>
                            <td className="px-2 py-2.5 text-center font-bold text-red-700">{m.absent_days}</td>
                            <td className="px-2 py-2.5 text-center font-bold text-amber-700">{m.late_days}</td>
                            <td className="px-3 py-2.5 text-right font-semibold">{mp}%</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 font-bold text-sm text-slate-900">
                {t(lang, 'সাম্প্রতিক দৈনিক হাজিরা লগ', 'Recent Daily Log')}
              </div>
              <div className="max-h-96 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="text-left px-4 py-2.5">{t(lang, 'তারিখ', 'Date')}</th>
                      <th className="text-center px-3 py-2.5">{t(lang, 'অবস্থা', 'Status')}</th>
                      <th className="text-left px-4 py-2.5">{t(lang, 'মন্তব্য', 'Note')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(mySummary?.recent || []).length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                          {t(lang, 'কোনো হাজিরার রেকর্ড পাওয়া যায়নি।', 'No attendance records found.')}
                        </td>
                      </tr>
                    ) : (
                      mySummary!.recent.map((r) => (
                        <tr key={r.att_date}>
                          <td className="px-4 py-2.5 font-mono text-slate-900">{r.att_date}</td>
                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full font-semibold ${
                                r.status === 'present'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : r.status === 'late'
                                  ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                  : 'bg-red-50 text-red-700 border border-red-200'
                              }`}
                            >
                              {r.status === 'present'
                                ? t(lang, 'উপস্থিত', 'Present')
                                : r.status === 'late'
                                ? t(lang, 'দেরি', 'Late')
                                : t(lang, 'অনুপস্থিত', 'Absent')}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-slate-600">{r.note || '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Register Switcher: Students vs Teachers/Staff */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/75 rounded-xl">
          <button
            type="button"
            onClick={() => {
              setRegisterType('students');
              setMessage(null);
            }}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
              registerType === 'students' ? 'bg-[#0D3440] text-white shadow-sm' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            {t(lang, 'শিক্ষার্থী হাজিরা', 'Student Attendance')}
          </button>
          <button
            type="button"
            onClick={() => {
              setRegisterType('teachers');
              setMessage(null);
            }}
            className={`px-4 py-2 text-xs font-bold rounded-lg transition-colors cursor-pointer ${
              registerType === 'teachers' ? 'bg-indigo-700 text-white shadow-sm' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            {t(lang, 'শিক্ষক / স্টাফ হাজিরা', 'Teacher / Staff Attendance')}
          </button>
        </div>
      </div>

      {viewMode === 'daily' && dateHolidays.length > 0 && (
        <div className="no-print bg-amber-50 border border-amber-300 rounded-xl px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong className="font-bold">
              {t(lang, 'সতর্কতা — আজ স্কুল ছুটি:', 'Holiday Alert — School Closed:')}
            </strong>{' '}
            {dateHolidays.map((h) => h.title).join(', ')}
            {dateHolidays[0]?.description ? ` — ${dateHolidays[0].description}` : ''}
          </div>
          <span className="px-2 py-0.5 rounded-full bg-amber-200 text-amber-900 font-semibold text-[11px]">
            {attDate}
          </span>
        </div>
      )}

      {/* Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 mr-1">
            <CalendarCheck className={`w-5 h-5 ${registerType === 'teachers' ? 'text-indigo-700' : 'text-[#0D3440]'}`} />
            <div>
              <h2 className="text-base font-bold text-slate-950">
                {registerType === 'teachers'
                  ? t(lang, 'শিক্ষক ও স্টাফ হাজিরা রেজিস্টার', 'Teacher / Staff Attendance Register')
                  : t(lang, 'দৈনিক হাজিরা ও মাসিক রিপোর্ট', 'Daily Attendance & Monthly Report')}
              </h2>
              <p className="text-xs text-slate-500">
                {registerType === 'teachers'
                  ? t(lang, 'শিক্ষকদের দৈনিক উপস্থিতি ও মাসিক রিপোর্ট সংরক্ষণ করুন।', 'Track daily staff attendance and print monthly registers.')
                  : t(lang, 'ক্লাস অনুযায়ী উপস্থিতি নিন এবং মাসিক রিপোর্ট প্রিন্ট করুন।', 'Mark daily class roll call and export monthly attendance registers.')}
              </p>
            </div>
          </div>

          {registerType === 'students' && (
            <select
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {CLASS_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {lang === 'bn' ? CLASS_LABELS_BN[cls] || cls : cls}
                </option>
              ))}
            </select>
          )}

          {viewMode === 'daily' ? (
            <input
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
            />
          ) : (
            <input
              type="month"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
            />
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('daily')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                viewMode === 'daily' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t(lang, 'দৈনিক হাজিরা', 'Daily Roll Call')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('monthly')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                viewMode === 'monthly' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
              }`}
            >
              {t(lang, 'মাসিক রিপোর্ট', 'Monthly Report')}
            </button>
          </div>

          {viewMode === 'daily' ? (
            canEditCurrent ? (
              <div className="flex flex-wrap items-center gap-2">
                {isAdmin && (
                  <button
                    type="button"
                    disabled={saving || deleting}
                    onClick={registerType === 'teachers' ? handleDeleteStaffAttendance : handleDeleteAttendance}
                    className="px-3.5 py-2 text-xs font-semibold border border-red-200 bg-red-50 text-red-700 rounded-lg hover:bg-red-100 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deleting ? t(lang, 'মুছে ফেলা হচ্ছে...', 'Deleting...') : t(lang, 'হাজিরা ডিলিট', 'Delete')}</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={
                    saving ||
                    deleting ||
                    (registerType === 'teachers' ? teachers.length === 0 : classStudents.length === 0)
                  }
                  onClick={registerType === 'teachers' ? handleSaveStaffAttendance : handleSaveAttendance}
                  className={`px-4 py-2 text-xs font-semibold text-white rounded-lg disabled:opacity-50 flex items-center gap-1.5 cursor-pointer ${
                    registerType === 'teachers' ? 'bg-indigo-700 hover:bg-indigo-800' : 'bg-[#0D3440] hover:bg-[#09242d]'
                  }`}
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'হাজিরা সেভ করুন', 'Save Attendance')}</span>
                </button>
              </div>
            ) : (
              <span className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 text-slate-700 border border-slate-200">
                {t(lang, 'শুধুমাত্র দেখার জন্য (View Only)', 'View Only')}
              </span>
            )
          ) : (
            <>
              <button
                type="button"
                onClick={handleExportMonthly}
                className="px-3.5 py-2 text-xs font-medium border border-slate-200 bg-white rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t(lang, 'এক্সেল', 'Excel')}</span>
              </button>
              <button
                type="button"
                disabled={printing}
                onClick={async () => {
                  setPrinting(true);
                  try {
                    await handleSmartPrint(
                      reportSheetRef.current,
                      registerType === 'teachers'
                        ? `staff_attendance_${monthFilter}.pdf`
                        : `attendance_${selectedClass.replace(/\s+/g, '_')}_${monthFilter}.pdf`
                    );
                  } finally {
                    setPrinting(false);
                  }
                }}
                className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{printing ? t(lang, 'তৈরি হচ্ছে...', 'Preparing...') : t(lang, 'প্রিন্ট / PDF', 'Print / PDF')}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {message && (
        <div
          className={`no-print px-4 py-3 rounded-lg border text-xs font-medium ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {viewMode === 'daily' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60">
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
              <span className="px-2.5 py-1 rounded bg-slate-100 text-slate-700">
                {t(lang, 'মোট:', 'Total:')} {activeSummary.total}
              </span>
              <span className="px-2.5 py-1 rounded bg-emerald-50 text-emerald-800 border border-emerald-200">
                {t(lang, 'উপস্থিত:', 'Present:')} {activeSummary.present}
              </span>
              <span className="px-2.5 py-1 rounded bg-red-50 text-red-800 border border-red-200">
                {t(lang, 'অনুপস্থিত:', 'Absent:')} {activeSummary.absent}
              </span>
              <span className="px-2.5 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200">
                {t(lang, 'বিলম্ব:', 'Late:')} {activeSummary.late}
              </span>
            </div>

            {canEditCurrent && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => (registerType === 'teachers' ? markAllStaff('present') : markAll('present'))}
                  className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 flex items-center gap-1"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>{t(lang, 'সবাই উপস্থিত', 'Mark All Present')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (registerType === 'teachers' ? markAllStaff('absent') : markAll('absent'))}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
                >
                  {t(lang, 'সবাই অনুপস্থিত', 'All Absent')}
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <p className="p-8 text-center text-xs text-slate-500">{t(lang, 'লোড হচ্ছে...', 'Loading...')}</p>
          ) : registerType === 'teachers' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-indigo-50/60 text-indigo-950 font-semibold">
                    <th className="py-3 px-4 w-28">{t(lang, 'কোড', 'Code')}</th>
                    <th className="py-3 px-4">{t(lang, 'শিক্ষকের নাম', 'Teacher / Staff Name')}</th>
                    <th className="py-3 px-4">{t(lang, 'অবস্থা (Status)', 'Attendance Status')}</th>
                    <th className="py-3 px-4 w-64">{t(lang, 'মন্তব্য (ঐচ্ছিক)', 'Note (Optional)')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {teachers.map((tc) => {
                    const entry = staffStatusMap[tc.id] || { status: 'present' as AttendanceStatus, note: '' };
                    return (
                      <tr key={tc.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-indigo-700">{tc.teacher_code}</td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{tc.name}</p>
                          <p className="text-[11px] text-slate-500">{tc.designation}</p>
                        </td>
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canEditStaff}
                              onClick={() => canEditStaff && setTeacherStatus(tc.id, 'present')}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 border transition-colors ${
                                entry.status === 'present'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              } ${!canEditStaff ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{t(lang, 'উপস্থিত', 'Present')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!canEditStaff}
                              onClick={() => canEditStaff && setTeacherStatus(tc.id, 'absent')}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 border transition-colors ${
                                entry.status === 'absent'
                                  ? 'bg-red-700 text-white border-red-700'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              } ${!canEditStaff ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>{t(lang, 'অনুপস্থিত', 'Absent')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!canEditStaff}
                              onClick={() => canEditStaff && setTeacherStatus(tc.id, 'late')}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 border transition-colors ${
                                entry.status === 'late'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              } ${!canEditStaff ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>{t(lang, 'বিলম্ব', 'Late')}</span>
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            value={entry.note}
                            readOnly={!canEditStaff}
                            disabled={!canEditStaff}
                            onChange={(e) => canEditStaff && setTeacherNote(tc.id, e.target.value)}
                            placeholder={canEditStaff ? t(lang, 'ছুটি / কারণ...', 'Leave / remark...') : '—'}
                            className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md text-xs disabled:bg-slate-50 disabled:text-slate-600"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {teachers.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-slate-400">
                        {t(lang, 'কোনো শিক্ষক / স্টাফ যুক্ত করা হয়নি।', 'No teachers or staff records added yet.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                    <th className="py-3 px-4 w-20">{t(lang, 'রোল', 'Roll')}</th>
                    <th className="py-3 px-4">{t(lang, 'শিক্ষার্থীর নাম', 'Student Name')}</th>
                    <th className="py-3 px-4">{t(lang, 'অবস্থা (Status)', 'Attendance Status')}</th>
                    <th className="py-3 px-4 w-64">{t(lang, 'মন্তব্য (ঐচ্ছিক)', 'Note (Optional)')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {classStudents.map((stu) => {
                    const entry = statusMap[stu.id] || { status: 'present' as AttendanceStatus, note: '' };
                    return (
                      <tr key={stu.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">{stu.roll_no}</td>
                        <td className="py-3 px-4">
                          <p className="font-semibold text-slate-900">{stu.name}</p>
                          <p className="text-[11px] font-mono text-slate-500">{stu.student_code}</p>
                        </td>
                        <td className="py-3 px-4">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!canEditStudents}
                              onClick={() => canEditStudents && setStudentStatus(stu.id, 'present')}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 border transition-colors ${
                                entry.status === 'present'
                                  ? 'bg-emerald-700 text-white border-emerald-700'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              } ${!canEditStudents ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>{t(lang, 'উপস্থিত', 'Present')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!canEditStudents}
                              onClick={() => canEditStudents && setStudentStatus(stu.id, 'absent')}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 border transition-colors ${
                                entry.status === 'absent'
                                  ? 'bg-red-700 text-white border-red-700'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              } ${!canEditStudents ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>{t(lang, 'অনুপস্থিত', 'Absent')}</span>
                            </button>
                            <button
                              type="button"
                              disabled={!canEditStudents}
                              onClick={() => canEditStudents && setStudentStatus(stu.id, 'late')}
                              className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1 border transition-colors ${
                                entry.status === 'late'
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                              } ${!canEditStudents ? 'cursor-default opacity-90' : 'cursor-pointer'}`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>{t(lang, 'বিলম্ব', 'Late')}</span>
                            </button>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <input
                            type="text"
                            value={entry.note}
                            readOnly={!canEditStudents}
                            disabled={!canEditStudents}
                            onChange={(e) => canEditStudents && setStudentNote(stu.id, e.target.value)}
                            placeholder={canEditStudents ? t(lang, 'ছুটি / কারণ...', 'Leave / remark...') : '—'}
                            className="w-full px-2.5 py-1.5 border border-slate-200 rounded-md text-xs disabled:bg-slate-50 disabled:text-slate-600"
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {classStudents.length === 0 && (
                    <tr>
                      <td colSpan={4} className="py-10 text-center text-slate-400">
                        {t(lang, 'এই শ্রেণিতে কোনো শিক্ষার্থী নেই।', 'No students enrolled in this class.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <div ref={reportSheetRef} className="a4-sheet border border-slate-200 mx-auto p-8 bg-white">
            <SchoolHeaderBlock
              settings={settings}
              documentTitle={
                registerType === 'teachers'
                  ? `${t(lang, 'শিক্ষক / স্টাফ মাসিক হাজিরা রিপোর্ট', 'MONTHLY STAFF ATTENDANCE REGISTER')} (${monthFilter})`
                  : `${t(lang, 'মাসিক হাজিরা রিপোর্ট', 'MONTHLY ATTENDANCE REGISTER')} — ${selectedClass} (${monthFilter})`
              }
            />
            {registerType === 'teachers' ? (
              <table className="w-full border-collapse border border-slate-300 text-xs mt-4">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="border border-slate-300 px-3 py-2 text-left">Code</th>
                    <th className="border border-slate-300 px-3 py-2 text-left">Teacher / Staff Name</th>
                    <th className="border border-slate-300 px-3 py-2 text-left">Designation</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Present</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Absent</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Late</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Total Days</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Attendance %</th>
                  </tr>
                </thead>
                <tbody>
                  {staffMonthlyRows.map((row) => {
                    const pct =
                      row.total_marked > 0
                        ? Math.round(((row.present_days + row.late_days) / row.total_marked) * 100)
                        : 0;
                    return (
                      <tr key={row.teacher_id}>
                        <td className="border border-slate-300 px-3 py-2 font-mono font-bold">{row.teacher_code}</td>
                        <td className="border border-slate-300 px-3 py-2 font-semibold">{row.name}</td>
                        <td className="border border-slate-300 px-3 py-2">{row.designation}</td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-emerald-700 font-bold">
                          {row.present_days}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-red-700 font-bold">
                          {row.absent_days}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-amber-700 font-bold">
                          {row.late_days}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono">{row.total_marked}</td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono font-bold">{pct}%</td>
                      </tr>
                    );
                  })}
                  {staffMonthlyRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="border border-slate-300 px-4 py-8 text-center text-slate-400">
                        {t(lang, 'এই মাসে কোনো শিক্ষক হাজিরা তথ্য নেই।', 'No staff attendance records for this month.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse border border-slate-300 text-xs mt-4">
                <thead>
                  <tr className="bg-slate-100 text-slate-800">
                    <th className="border border-slate-300 px-3 py-2 text-left">Roll</th>
                    <th className="border border-slate-300 px-3 py-2 text-left">Student ID</th>
                    <th className="border border-slate-300 px-3 py-2 text-left">Student Name</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Present</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Absent</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Late</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Total Days</th>
                    <th className="border border-slate-300 px-3 py-2 text-center">Attendance %</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyRows.map((row) => {
                    const pct =
                      row.total_marked > 0
                        ? Math.round(((row.present_days + row.late_days) / row.total_marked) * 100)
                        : 0;
                    return (
                      <tr key={row.student_id}>
                        <td className="border border-slate-300 px-3 py-2 font-mono font-bold">{row.roll_no}</td>
                        <td className="border border-slate-300 px-3 py-2 font-mono">{row.student_code}</td>
                        <td className="border border-slate-300 px-3 py-2 font-semibold">{row.name}</td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-emerald-700 font-bold">
                          {row.present_days}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-red-700 font-bold">
                          {row.absent_days}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono text-amber-700 font-bold">
                          {row.late_days}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono">{row.total_marked}</td>
                        <td className="border border-slate-300 px-3 py-2 text-center font-mono font-bold">{pct}%</td>
                      </tr>
                    );
                  })}
                  {monthlyRows.length === 0 && (
                    <tr>
                      <td colSpan={8} className="border border-slate-300 px-4 py-8 text-center text-slate-400">
                        {t(lang, 'এই মাসে কোনো হাজিরা তথ্য নেই।', 'No attendance records for this month.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
