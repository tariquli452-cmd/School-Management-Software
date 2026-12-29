import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarClock, Grid3X3, Plus, Printer, Save, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { handleSmartPrint } from '../lib/printPdf';
import { CLASS_LIST, t } from '../i18n';
import type {
  AdmitSchedule,
  AdmitScheduleRow,
  ExamRoomRecord,
  ExamTerm,
  Language,
  SchoolSettings,
  Student,
  UserRole,
} from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface ExamRoutineModuleProps {
  settings: SchoolSettings;
  students: Student[];
  role: UserRole;
  lang: Language;
  defaultClass?: string;
}

const TERM_OPTIONS: Array<{ id: ExamTerm; bn: string; en: string }> = [
  { id: 'first_term', bn: 'প্রথম সাময়িক (1st Term)', en: '1st Term Exam' },
  { id: 'second_term', bn: 'দ্বিতীয় সাময়িক (2nd Term)', en: '2nd Term Exam' },
  { id: 'annual', bn: 'বার্ষিক পরীক্ষা (Annual)', en: 'Annual Exam' },
];

export default function ExamRoutineModule({
  settings,
  students,
  role,
  lang,
  defaultClass,
}: ExamRoutineModuleProps) {
  const isAdmin = role === 'admin';
  const canManageSeats = role === 'admin' || role === 'teacher';
  const routinePrintRef = useRef<HTMLDivElement>(null);
  const seatPrintRef = useRef<HTMLDivElement>(null);

  const [subTab, setSubTab] = useState<'routine' | 'seats'>('routine');
  const [term, setTerm] = useState<ExamTerm>('first_term');
  const [schedules, setSchedules] = useState<AdmitSchedule[]>([]);
  const [rooms, setRooms] = useState<ExamRoomRecord[]>([]);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Quick routine editor (Admin)
  const [editClass, setEditClass] = useState(defaultClass || CLASS_LIST[0]);
  const [examTitle, setExamTitle] = useState('');
  const [reportingTime, setReportingTime] = useState('09:30 AM');
  const [rows, setRows] = useState<AdmitScheduleRow[]>([
    { date: '', day: '', time: '10:00 AM - 12:30 PM', subject: '' },
  ]);
  const [savingRoutine, setSavingRoutine] = useState(false);

  // Room form (Admin)
  const [roomNo, setRoomNo] = useState('');
  const [roomName, setRoomName] = useState('');
  const [capacity, setCapacity] = useState('30');
  const [selectedRoomClasses, setSelectedRoomClasses] = useState<string[]>([CLASS_LIST[0]]);
  const [invigilatorName, setInvigilatorName] = useState('');
  const [savingRoom, setSavingRoom] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const scheds = await apiFetch<AdmitSchedule[]>(`/api/exam-schedules/all?exam_term=${term}`);
      setSchedules(scheds);
      if (canManageSeats) {
        const rms = await apiFetch<ExamRoomRecord[]>(`/api/exam-rooms?exam_term=${term}`);
        setRooms(rms);
      }
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'তথ্য লোড করা যায়নি', 'Failed to load exam data'),
      });
    }
  }, [term, canManageSeats, lang]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const existing = schedules.find((s) => s.class_name === editClass && s.exam_term === term);
    if (existing) {
      setExamTitle(existing.exam_title || '');
      setReportingTime(existing.reporting_time || '09:30 AM');
      setRows(
        existing.rows && existing.rows.length > 0
          ? existing.rows
          : [{ date: '', day: '', time: '10:00 AM - 12:30 PM', subject: '' }]
      );
    } else {
      setExamTitle('');
      setReportingTime('09:30 AM');
      setRows([{ date: '', day: '', time: '10:00 AM - 12:30 PM', subject: '' }]);
    }
  }, [editClass, term, schedules]);

  const handleSaveRoutine = async () => {
    if (!isAdmin) return;
    setSavingRoutine(true);
    setMessage(null);
    try {
      const validRows = rows.filter((r) => r.subject.trim() || r.date.trim());
      await apiFetch('/api/admit-schedule', {
        method: 'PUT',
        body: JSON.stringify({
          class_name: editClass,
          exam_term: term,
          exam_title: examTitle.trim(),
          reporting_time: reportingTime.trim(),
          rows: validRows,
        }),
      });
      setMessage({
        type: 'success',
        text: t(lang, 'পরীক্ষার রুটিন সেভ হয়েছে। (অ্যাডমিট কার্ডেও আপডেট হয়েছে)', 'Exam routine saved & synced with Admit Cards.'),
      });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'সেভ করা যায়নি', 'Failed to save routine'),
      });
    } finally {
      setSavingRoutine(false);
    }
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !roomNo.trim()) return;
    setSavingRoom(true);
    setMessage(null);
    try {
      await apiFetch('/api/exam-rooms', {
        method: 'POST',
        body: JSON.stringify({
          exam_term: term,
          room_no: roomNo.trim(),
          room_name: roomName.trim(),
          capacity: Number(capacity) || 30,
          classes_csv: selectedRoomClasses.join(','),
          invigilator_name: invigilatorName.trim(),
        }),
      });
      setRoomNo('');
      setRoomName('');
      setInvigilatorName('');
      setMessage({ type: 'success', text: t(lang, 'পরীক্ষার রুম সেভ হয়েছে।', 'Exam room saved.') });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'রুম সেভ করা যায়নি', 'Failed to save room'),
      });
    } finally {
      setSavingRoom(false);
    }
  };

  const handleDeleteRoom = async (id: number) => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/exam-rooms/${id}`, { method: 'DELETE' });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  };

  // Automatic student allocation into rooms
  const seatAllocations = useMemo(() => {
    const classBuckets = new Map<string, Student[]>();
    for (const stu of students) {
      const list = classBuckets.get(stu.class_name) || [];
      list.push(stu);
      classBuckets.set(stu.class_name, list);
    }
    for (const [, list] of classBuckets) {
      list.sort((a, b) => (Number(a.roll_no) || 0) - (Number(b.roll_no) || 0));
    }
    const usedIds = new Set<number>();

    return rooms.map((room) => {
      const targetClasses = room.classes_csv
        ? room.classes_csv.split(',').map((c) => c.trim()).filter(Boolean)
        : [];
      const seated: Student[] = [];
      for (const cls of targetClasses) {
        const pool = (classBuckets.get(cls) || []).filter((s) => !usedIds.has(s.id));
        for (const s of pool) {
          if (seated.length >= room.capacity) break;
          seated.push(s);
          usedIds.add(s.id);
        }
      }
      return { room, seated };
    });
  }, [rooms, students]);

  const activeTermLabel = TERM_OPTIONS.find((x) => x.id === term);
  const toggleRoomClass = (cls: string) => {
    setSelectedRoomClasses((prev) =>
      prev.includes(cls) ? prev.filter((c) => c !== cls) : [...prev, cls]
    );
  };

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-orange-600" />
            {t(lang, 'পরীক্ষার রুটিন ও সিট প্ল্যান', 'Exam Routine & Seat Plan')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(
              lang,
              'এখানে রুটিন সেভ করলে অ্যাডমিট কার্ডেও স্বয়ংক্রিয়ভাবে আপডেট হবে।',
              'Routines saved here automatically sync with student Admit Cards.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={term}
            onChange={(e) => setTerm(e.target.value as ExamTerm)}
            className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
          >
            {TERM_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {lang === 'bn' ? opt.bn : opt.en}
              </option>
            ))}
          </select>
          <div className="flex rounded-lg border border-slate-200 overflow-hidden">
            <button
              type="button"
              onClick={() => setSubTab('routine')}
              className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                subTab === 'routine' ? 'bg-orange-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {t(lang, 'পরীক্ষার রুটিন', 'Exam Routine')}
            </button>
            {canManageSeats && (
              <button
                type="button"
                onClick={() => setSubTab('seats')}
                className={`px-3 py-1.5 text-xs font-semibold cursor-pointer flex items-center gap-1 ${
                  subTab === 'seats' ? 'bg-orange-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Grid3X3 className="w-3.5 h-3.5" />
                {t(lang, 'সিট প্ল্যান', 'Seat Plan')}
              </button>
            )}
          </div>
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

      {subTab === 'routine' ? (
        <div className="space-y-5">
          {isAdmin && (
            <div className="no-print bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
                <h3 className="text-sm font-bold text-slate-950">
                  {t(lang, 'রুটিন তৈরি / এডিট করুন', 'Create / Edit Class Routine')}
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={editClass}
                    onChange={(e) => setEditClass(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {CLASS_LIST.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setRows((prev) => [...prev, { date: '', day: '', time: '10:00 AM - 12:30 PM', subject: '' }])
                    }
                    className="px-2.5 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {t(lang, 'সারি যোগ', 'Add Row')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveRoutine()}
                    disabled={savingRoutine}
                    className="px-3.5 py-1.5 text-xs font-semibold bg-orange-600 hover:bg-orange-700 text-white rounded-lg flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingRoutine ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save')}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={examTitle}
                  onChange={(e) => setExamTitle(e.target.value)}
                  placeholder={t(lang, 'পরীক্ষার শিরোনাম (যেমন: 1st Terminal Exam 2026)', 'Exam Title (e.g. 1st Terminal Exam 2026)')}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  value={reportingTime}
                  onChange={(e) => setReportingTime(e.target.value)}
                  placeholder={t(lang, 'রিপোর্টিং সময় (যেমন: 09:30 AM)', 'Reporting Time')}
                  className="px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="space-y-2">
                {rows.map((r, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={r.date}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], date: e.target.value };
                        setRows(next);
                      }}
                      placeholder="DD-MM-YYYY"
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={r.day}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], day: e.target.value };
                        setRows(next);
                      }}
                      placeholder={t(lang, 'বার', 'Day')}
                      className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={r.time}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], time: e.target.value };
                        setRows(next);
                      }}
                      placeholder={t(lang, 'সময়', 'Time')}
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <input
                      type="text"
                      value={r.subject}
                      onChange={(e) => {
                        const next = [...rows];
                        next[idx] = { ...next[idx], subject: e.target.value };
                        setRows(next);
                      }}
                      placeholder={t(lang, 'বিষয়', 'Subject')}
                      className="sm:col-span-4 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setRows((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                      className="sm:col-span-1 p-1.5 text-red-600 hover:bg-red-50 rounded-lg flex justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Printable Master Routine */}
          <div ref={routinePrintRef} className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="no-print flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {t(lang, 'সব ক্লাসের পরীক্ষার রুটিন', 'Published Exam Routines')} — {lang === 'bn' ? activeTermLabel?.bn : activeTermLabel?.en}
              </h3>
              <button
                type="button"
                onClick={() => handleSmartPrint(routinePrintRef.current, `Exam_Routine_${term}.pdf`, 'portrait')}
                disabled={schedules.length === 0}
                className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t(lang, 'রুটিন প্রিন্ট', 'Print A4')}</span>
              </button>
            </div>

            <div className="hidden print:block mb-3">
              <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'পরীক্ষার রুটিন', 'Examination Timetable')} compact />
              <h2 className="text-center text-base font-bold mt-2 uppercase">
                {lang === 'bn' ? activeTermLabel?.bn : activeTermLabel?.en} — {t(lang, 'পরীক্ষার রুটিন', 'Examination Timetable')}
              </h2>
            </div>

            {schedules.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                {t(lang, 'এই পরীক্ষার কোনো রুটিন এখনো তৈরি হয়নি।', 'No exam routines created for this term yet.')}
              </div>
            ) : (
              <div className="space-y-4">
                {schedules.map((sched) => (
                  <div key={`${sched.class_name}-${sched.exam_term}`} className="border border-slate-200 rounded-lg overflow-hidden break-inside-avoid">
                    <div className="bg-slate-50 px-4 py-2 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-900">
                        {sched.class_name} {sched.exam_title ? `— ${sched.exam_title}` : ''}
                      </span>
                      {sched.reporting_time && (
                        <span className="text-[11px] text-slate-600">
                          {t(lang, 'রিপোর্টিং:', 'Reporting:')} {sched.reporting_time}
                        </span>
                      )}
                    </div>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-100 text-left text-slate-500">
                          <th className="py-2 px-3">{t(lang, 'তারিখ', 'Date')}</th>
                          <th className="py-2 px-3">{t(lang, 'বার', 'Day')}</th>
                          <th className="py-2 px-3">{t(lang, 'সময়', 'Time')}</th>
                          <th className="py-2 px-3">{t(lang, 'বিষয়', 'Subject')}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {(sched.rows || []).map((row, idx) => (
                          <tr key={idx}>
                            <td className="py-1.5 px-3 font-mono">{row.date || '—'}</td>
                            <td className="py-1.5 px-3">{row.day || '—'}</td>
                            <td className="py-1.5 px-3">{row.time || '—'}</td>
                            <td className="py-1.5 px-3 font-semibold text-slate-800">{row.subject || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {isAdmin && (
            <form onSubmit={handleSaveRoom} className="no-print xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
              <h3 className="text-sm font-bold text-slate-950 border-b border-slate-100 pb-2">
                {t(lang, 'পরীক্ষার রুম সেটআপ', 'Configure Exam Room')}
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'রুম নম্বর *', 'Room No *')}
                  </label>
                  <input
                    type="text"
                    value={roomNo}
                    onChange={(e) => setRoomNo(e.target.value)}
                    placeholder="101"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'আসন সংখ্যা *', 'Capacity *')}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'রুমের নাম', 'Room Name')}
                </label>
                <input
                  type="text"
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={t(lang, 'যেমন: নিচতলা হল-১', 'e.g. Ground Floor Hall')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'পরিদর্শক / টিচার', 'Invigilator')}
                </label>
                <input
                  type="text"
                  value={invigilatorName}
                  onChange={(e) => setInvigilatorName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {t(lang, 'যে ক্লাসগুলো বসবে:', 'Assigned Classes:')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {CLASS_LIST.map((cls) => {
                    const active = selectedRoomClasses.includes(cls);
                    return (
                      <button
                        key={cls}
                        type="button"
                        onClick={() => toggleRoomClass(cls)}
                        className={`px-2 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                          active
                            ? 'bg-orange-600 text-white border-orange-600'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {cls}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="submit"
                disabled={savingRoom}
                className="w-full py-2.5 bg-orange-600 hover:bg-orange-700 text-white text-sm font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
              >
                {savingRoom ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'রুম সংরক্ষণ করুন', 'Save Room')}
              </button>
            </form>
          )}

          <div ref={seatPrintRef} className={`${isAdmin ? 'xl:col-span-8' : 'xl:col-span-12'} bg-white border border-slate-200 rounded-xl p-5 space-y-4`}>
            <div className="no-print flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-950">
                {t(lang, 'রুমভিত্তিক সিট প্ল্যান', 'Generated Room Seat Plans')}
              </h3>
              <button
                type="button"
                onClick={() => handleSmartPrint(seatPrintRef.current, `Seat_Plan_${term}.pdf`, 'landscape')}
                disabled={seatAllocations.length === 0}
                className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t(lang, 'সিট প্ল্যান প্রিন্ট', 'Print Seat Plan')}</span>
              </button>
            </div>

            <div className="hidden print:block mb-3">
              <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'পরীক্ষার সিট প্ল্যান', 'Examination Seat Plan')} compact />
              <h2 className="text-center text-base font-bold mt-2 uppercase">
                {lang === 'bn' ? activeTermLabel?.bn : activeTermLabel?.en} — {t(lang, 'পরীক্ষার সিট প্ল্যান', 'Examination Seat Plan')}
              </h2>
            </div>

            {seatAllocations.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                {t(lang, 'প্রথমে বাম পাশ থেকে পরীক্ষার রুম ও ক্লাস যোগ করুন।', 'Add an exam room and assign classes to generate seat plans.')}
              </div>
            ) : (
              <div className="space-y-4">
                {seatAllocations.map(({ room, seated }) => (
                  <div key={room.id} className="border border-slate-300 rounded-lg p-4 break-inside-avoid">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2 mb-3">
                      <div>
                        <h4 className="text-sm font-bold text-slate-950">
                          {t(lang, 'রুম', 'Room')} {room.room_no} {room.room_name ? `— ${room.room_name}` : ''}
                        </h4>
                        <p className="text-[11px] text-slate-600">
                          {t(lang, 'ক্লাস:', 'Classes:')} {room.classes_csv || '—'} ·{' '}
                          {t(lang, 'আসন:', 'Seats:')} {seated.length}/{room.capacity}
                          {room.invigilator_name ? ` · ${t(lang, 'পরিদর্শক:', 'Invigilator:')} ${room.invigilator_name}` : ''}
                        </p>
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteRoom(room.id)}
                          className="no-print p-1.5 text-red-600 hover:bg-red-50 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {seated.length === 0 ? (
                      <p className="text-xs text-slate-500">{t(lang, 'এই ক্লাসগুলোতে কোনো ছাত্র পাওয়া যায়নি।', 'No students found for assigned classes.')}</p>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                        {seated.map((stu, idx) => (
                          <div key={stu.id} className="border border-slate-200 rounded-md px-2.5 py-2 bg-slate-50/70 text-[11px]">
                            <div className="flex items-center justify-between font-mono text-[10px] text-slate-500">
                              <span>Seat #{idx + 1}</span>
                              <span>Roll {stu.roll_no}</span>
                            </div>
                            <div className="font-semibold text-slate-900 truncate mt-0.5">{stu.name}</div>
                            <div className="text-[10px] text-slate-600">
                              {stu.class_name} {stu.section ? `(${stu.section})` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
