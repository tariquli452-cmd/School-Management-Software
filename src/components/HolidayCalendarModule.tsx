import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Download, Plus, Printer, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import type { HolidayRecord, Language, SchoolSettings, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface HolidayCalendarModuleProps {
  settings: SchoolSettings;
  role: UserRole;
  lang: Language;
}

const TYPE_META: Record<HolidayRecord['holiday_type'], { bn: string; en: string; cls: string }> = {
  holiday: { bn: 'সরকারি ছুটি', en: 'Public Holiday', cls: 'bg-rose-100 text-rose-800 border-rose-200' },
  festival: { bn: 'উৎসব', en: 'Festival', cls: 'bg-amber-100 text-amber-800 border-amber-200' },
  exam_break: { bn: 'পরীক্ষার ছুটি', en: 'Exam Break', cls: 'bg-indigo-100 text-indigo-800 border-indigo-200' },
  vacation: { bn: 'লম্বা ছুটি', en: 'Vacation', cls: 'bg-emerald-100 text-emerald-800 border-emerald-200' },
  event: { bn: 'স্কুল অনুষ্ঠান', en: 'School Event', cls: 'bg-sky-100 text-sky-800 border-sky-200' },
};

export default function HolidayCalendarModule({ settings, role, lang }: HolidayCalendarModuleProps) {
  const isAdmin = role === 'admin';
  const printRef = useRef<HTMLDivElement>(null);
  const currentYear = String(new Date().getFullYear());

  const [year, setYear] = useState(currentYear);
  const [holidays, setHolidays] = useState<HolidayRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [holidayDate, setHolidayDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [title, setTitle] = useState('');
  const [holidayType, setHolidayType] = useState<HolidayRecord['holiday_type']>('holiday');
  const [description, setDescription] = useState('');

  const loadHolidays = useCallback(async () => {
    setLoading(true);
    try {
      const qs = year === 'all' ? '' : `?year=${encodeURIComponent(year)}`;
      const rows = await apiFetch<HolidayRecord[]>(`/api/holidays${qs}`);
      setHolidays(rows);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'তালিকা লোড করা যায়নি', 'Failed to load holidays'),
      });
    } finally {
      setLoading(false);
    }
  }, [year, lang]);

  useEffect(() => {
    void loadHolidays();
  }, [loadHolidays]);

  const upcomingCount = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return holidays.filter((h) => (h.end_date || h.holiday_date) >= today).length;
  }, [holidays]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    if (!holidayDate || !title.trim()) {
      setMessage({
        type: 'error',
        text: t(lang, 'তারিখ ও ছুটির নাম দিন।', 'Please enter date and holiday title.'),
      });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch('/api/holidays', {
        method: 'POST',
        body: JSON.stringify({
          holiday_date: holidayDate,
          end_date: endDate && endDate >= holidayDate ? endDate : '',
          title: title.trim(),
          holiday_type: holidayType,
          description: description.trim(),
        }),
      });
      setTitle('');
      setEndDate('');
      setDescription('');
      setMessage({
        type: 'success',
        text: t(lang, 'ছুটির দিন সফলভাবে যোগ হয়েছে।', 'Holiday added successfully.'),
      });
      await loadHolidays();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'সংরক্ষণ করা যায়নি', 'Failed to save holiday'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/holidays/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setMessage({ type: 'success', text: t(lang, 'ছুটি মুছে ফেলা হয়েছে।', 'Holiday removed.') });
      await loadHolidays();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'মুছে ফেলা যায়নি', 'Failed to delete'),
      });
    }
  };

  const handleExport = () => {
    const rows = holidays.map((h) => ({
      'Start Date': h.holiday_date,
      'End Date': h.end_date || h.holiday_date,
      Title: h.title,
      Type: TYPE_META[h.holiday_type]?.en || h.holiday_type,
      Description: h.description || '',
    }));
    exportRowsToExcel(rows, `Holiday_Calendar_${year}.xlsx`, 'Holidays');
  };

  const yearOptions = useMemo(() => {
    const y = Number(currentYear);
    return [String(y - 1), String(y), String(y + 1), 'all'];
  }, [currentYear]);

  return (
    <div className="space-y-5">
      {/* Header Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <CalendarDays className="w-4 h-4 text-rose-700" />
            {t(lang, 'বার্ষিক ছুটির ক্যালেন্ডার', 'School Holiday Calendar')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(
              lang,
              'হাজিরা নেওয়ার সময় ছুটির দিনে স্বয়ংক্রিয় সতর্কবার্তা দেখাবে।',
              'Attendance automatically flags saved holidays to avoid accidental absent marks.'
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
          >
            {yearOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt === 'all' ? t(lang, 'সব বছর', 'All Years') : opt}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={handleExport}
            disabled={holidays.length === 0}
            className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => handleSmartPrint(printRef.current, `Holidays_${year}.pdf`, 'portrait')}
            disabled={holidays.length === 0}
            className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t(lang, 'প্রিন্ট', 'Print')}</span>
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-rose-800">{t(lang, 'মোট ছুটির তালিকা', 'Total Holidays')}</div>
          <div className="text-2xl font-bold text-rose-950 mt-1">{holidays.length}</div>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-amber-800">{t(lang, 'আসন্ন ছুটি', 'Upcoming Holidays')}</div>
          <div className="text-2xl font-bold text-amber-950 mt-1">{upcomingCount}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-600">{t(lang, 'শিক্ষাবর্ষ', 'Academic Session')}</div>
          <div className="text-lg font-bold text-slate-900 mt-1">{settings.academic_session || year}</div>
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {isAdmin && (
          <form onSubmit={handleAdd} className="no-print xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <Plus className="w-4 h-4 text-rose-700" />
              {t(lang, 'নতুন ছুটি যোগ করুন', 'Add Holiday / Event')}
            </h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'ছুটির নাম *', 'Holiday Title *')}
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t(lang, 'যেমন: ঈদ-উল-ফিতর / স্বাধীনতা দিবস', 'e.g. Independence Day / Eid Break')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'শুরুর তারিখ *', 'Start Date *')}
                </label>
                <input
                  type="date"
                  value={holidayDate}
                  onChange={(e) => setHolidayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'শেষ তারিখ (ঐচ্ছিক)', 'End Date (Optional)')}
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={holidayDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'ধরন', 'Category')}
              </label>
              <select
                value={holidayType}
                onChange={(e) => setHolidayType(e.target.value as HolidayRecord['holiday_type'])}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {Object.entries(TYPE_META).map(([key, meta]) => (
                  <option key={key} value={key}>
                    {lang === 'bn' ? meta.bn : meta.en}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'বিবরণ (ঐচ্ছিক)', 'Note / Description')}
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                placeholder={t(lang, 'অতিরিক্ত তথ্য...', 'Optional details...')}
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 bg-rose-700 hover:bg-rose-800 text-white text-sm font-semibold rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save Holiday')}
            </button>
          </form>
        )}

        <div ref={printRef} className={`${isAdmin ? 'xl:col-span-8' : 'xl:col-span-12'} bg-white border border-slate-200 rounded-xl p-5`}>
          <div className="hidden print:block mb-4">
            <SchoolHeaderBlock settings={settings} documentTitle={t(lang, `বার্ষিক ছুটির তালিকা — ${year}`, `Holiday Calendar — ${year}`)} compact />
            <h2 className="text-center text-base font-bold mt-2 uppercase tracking-wide">
              {t(lang, `বার্ষিক ছুটির তালিকা — ${year}`, `Holiday Calendar — ${year}`)}
            </h2>
          </div>

          <h3 className="no-print text-sm font-bold text-slate-950 mb-3">
            {t(lang, 'ছুটির তালিকা', 'Scheduled Holidays')}
          </h3>

          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500">{t(lang, 'লোড হচ্ছে...', 'Loading...')}</div>
          ) : holidays.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
              {t(lang, 'কোনো ছুটির দিন সংরক্ষিত নেই।', 'No holidays recorded for this period.')}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-left text-slate-600">
                    <th className="py-2.5 px-3 font-semibold">{t(lang, 'তারিখ', 'Date')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t(lang, 'ছুটির নাম', 'Title')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t(lang, 'ধরন', 'Type')}</th>
                    <th className="py-2.5 px-3 font-semibold">{t(lang, 'বিবরণ', 'Note')}</th>
                    {isAdmin && <th className="no-print py-2.5 px-3 text-right font-semibold">{t(lang, 'অ্যাকশন', 'Action')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {holidays.map((h) => {
                    const meta = TYPE_META[h.holiday_type] || TYPE_META.holiday;
                    return (
                      <tr key={h.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 font-mono whitespace-nowrap text-slate-800">
                          {h.holiday_date}
                          {h.end_date && h.end_date !== h.holiday_date ? ` → ${h.end_date}` : ''}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">{h.title}</td>
                        <td className="py-2.5 px-3">
                          <span className={`inline-block px-2 py-0.5 rounded-full border text-[11px] font-semibold ${meta.cls}`}>
                            {lang === 'bn' ? meta.bn : meta.en}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{h.description || '—'}</td>
                        {isAdmin && (
                          <td className="no-print py-2.5 px-3 text-right whitespace-nowrap">
                            {confirmDeleteId === h.id ? (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(h.id)}
                                  className="px-2 py-1 rounded bg-red-600 text-white text-[11px] font-semibold cursor-pointer"
                                >
                                  {t(lang, 'নিশ্চিত', 'Confirm')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded border border-slate-300 text-[11px] cursor-pointer"
                                >
                                  {t(lang, 'না', 'Cancel')}
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(h.id)}
                                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                                title={t(lang, 'মুছুন', 'Delete')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
