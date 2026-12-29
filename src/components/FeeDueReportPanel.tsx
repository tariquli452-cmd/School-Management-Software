import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Printer, Receipt, Save } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { CLASS_LIST, t } from '../i18n';
import type { ClassFeeStructure, FeeDueReportData, Language, SchoolSettings, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface FeeDueReportPanelProps {
  settings: SchoolSettings;
  role: UserRole;
  lang: Language;
  refreshKey?: number;
}

export default function FeeDueReportPanel({ settings, role, lang, refreshKey = 0 }: FeeDueReportPanelProps) {
  const isAdmin = role === 'admin';
  const printRef = useRef<HTMLDivElement>(null);

  const [report, setReport] = useState<FeeDueReportData | null>(null);
  const [structures, setStructures] = useState<ClassFeeStructure[]>([]);
  const [classFilter, setClassFilter] = useState('all');
  const [loading, setLoading] = useState(false);

  // Fee structure editor state
  const [structClass, setStructClass] = useState<string>(CLASS_LIST[0]);
  const [monthlyTuition, setMonthlyTuition] = useState('0');
  const [admissionFee, setAdmissionFee] = useState('0');
  const [examFee, setExamFee] = useState('0');
  const [annualCharge, setAnnualCharge] = useState('0');
  const [notes, setNotes] = useState('');
  const [savingStruct, setSavingStruct] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, structs] = await Promise.all([
        apiFetch<FeeDueReportData>('/api/fees/due-report'),
        apiFetch<ClassFeeStructure[]>('/api/fee-structures'),
      ]);
      setReport(rep);
      setStructures(structs);
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'রিপোর্ট লোড করা যায়নি', 'Failed to load due report'),
      });
    } finally {
      setLoading(false);
    }
  }, [lang]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshKey]);

  useEffect(() => {
    const found = structures.find((s) => s.class_name === structClass);
    if (found) {
      setMonthlyTuition(String(found.monthly_tuition || 0));
      setAdmissionFee(String(found.admission_fee || 0));
      setExamFee(String(found.exam_fee || 0));
      setAnnualCharge(String(found.annual_charge || 0));
      setNotes(found.notes || '');
    } else {
      setMonthlyTuition('0');
      setAdmissionFee('0');
      setExamFee('0');
      setAnnualCharge('0');
      setNotes('');
    }
  }, [structClass, structures]);

  const filteredDueStudents = useMemo(() => {
    if (!report) return [];
    if (classFilter === 'all') return report.dueStudents;
    return report.dueStudents.filter((s) => s.class_name === classFilter);
  }, [report, classFilter]);

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingStruct(true);
    setMessage(null);
    try {
      await apiFetch('/api/fee-structures', {
        method: 'PUT',
        body: JSON.stringify({
          class_name: structClass,
          monthly_tuition: Number(monthlyTuition) || 0,
          admission_fee: Number(admissionFee) || 0,
          exam_fee: Number(examFee) || 0,
          annual_charge: Number(annualCharge) || 0,
          notes: notes.trim(),
        }),
      });
      setMessage({
        type: 'success',
        text: t(lang, `${structClass}-এর ফি কাঠামো সেভ হয়েছে।`, `Fee structure saved for ${structClass}.`),
      });
      await loadData();
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'সেভ করা যায়নি', 'Failed to save fee structure'),
      });
    } finally {
      setSavingStruct(false);
    }
  };

  const handleExport = () => {
    const rows = filteredDueStudents.map((s) => ({
      'Student ID': s.student_code,
      Class: s.class_name,
      Section: s.section || 'A',
      Roll: s.roll_no,
      Name: s.name,
      Father: s.father_name,
      Phone: s.phone,
      'Due Amount': s.fee_due,
      Note: s.fee_due_note || '',
    }));
    exportRowsToExcel(rows, `Fee_Due_Report_${classFilter}.xlsx`, 'DueStudents');
  };

  return (
    <div className="space-y-5">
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

      {/* KPI Totals */}
      {report && (
        <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-red-50 border border-red-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-red-800">{t(lang, 'মোট বকেয়া (Due)', 'Total Pending Due')}</div>
            <div className="text-2xl font-bold text-red-950 mt-1">₹{report.totals.totalDueAmount.toLocaleString('en-IN')}</div>
            <div className="text-[11px] text-red-700 mt-0.5">{report.totals.totalDueStudents} {t(lang, 'জন ছাত্রের বকেয়া', 'students')}</div>
          </div>
          <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-emerald-800">{t(lang, 'মোট আদায় (Collected)', 'Total Collected')}</div>
            <div className="text-2xl font-bold text-emerald-950 mt-1">₹{report.totals.totalCollected.toLocaleString('en-IN')}</div>
          </div>
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-amber-800">{t(lang, 'মোট ছাড় / স্কলারশিপ', 'Total Discounts Given')}</div>
            <div className="text-2xl font-bold text-amber-950 mt-1">₹{report.totals.totalDiscount.toLocaleString('en-IN')}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-600">{t(lang, 'মোট ছাত্রসংখ্যা', 'Total Students')}</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{report.totals.totalStudents}</div>
          </div>
        </div>
      )}

      <div ref={printRef} className="bg-white border border-slate-200 rounded-xl p-5 space-y-5">
        <div className="hidden print:block mb-3">
          <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'ক্লাসভিত্তিক বকেয়া ফির রিপোর্ট', 'Class-wise Fee Due Report')} compact />
          <h2 className="text-center text-base font-bold mt-2 uppercase">
            {t(lang, 'ক্লাসভিত্তিক বকেয়া ফির রিপোর্ট', 'Class-wise Fee Due Report')}
          </h2>
        </div>

        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-emerald-700" />
            {t(lang, 'ক্লাসভিত্তিক বকেয়া ও আদায়ের হিসাব', 'Class-wise Summary & Due List')}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
            >
              <option value="all">{t(lang, 'সব ক্লাস', 'All Classes')}</option>
              {CLASS_LIST.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleExport}
              disabled={filteredDueStudents.length === 0}
              className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Excel</span>
            </button>
            <button
              type="button"
              onClick={() => handleSmartPrint(printRef.current, 'Fee_Due_Report.pdf', 'portrait')}
              className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t(lang, 'প্রিন্ট', 'Print A4')}</span>
            </button>
          </div>
        </div>

        {loading || !report ? (
          <div className="py-8 text-center text-xs text-slate-500">{t(lang, 'লোড হচ্ছে...', 'Loading...')}</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse border border-slate-200">
                <thead>
                  <tr className="bg-slate-50 text-left text-slate-700 border-b border-slate-200">
                    <th className="py-2 px-3">{t(lang, 'ক্লাস', 'Class')}</th>
                    <th className="py-2 px-3 text-right">{t(lang, 'মোট ছাত্র', 'Students')}</th>
                    <th className="py-2 px-3 text-right">{t(lang, 'বকেয়া ছাত্র', 'Due Count')}</th>
                    <th className="py-2 px-3 text-right">{t(lang, 'আদায়', 'Collected')}</th>
                    <th className="py-2 px-3 text-right">{t(lang, 'ছাড়', 'Discount')}</th>
                    <th className="py-2 px-3 text-right">{t(lang, 'মোট বকেয়া', 'Total Due')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.classSummary.map((c) => (
                    <tr key={c.class_name}>
                      <td className="py-2 px-3 font-semibold text-slate-900">{c.class_name}</td>
                      <td className="py-2 px-3 text-right font-mono">{c.total_students}</td>
                      <td className="py-2 px-3 text-right font-mono text-red-700">{c.due_students}</td>
                      <td className="py-2 px-3 text-right font-mono text-emerald-700">₹{c.total_collected.toLocaleString('en-IN')}</td>
                      <td className="py-2 px-3 text-right font-mono text-amber-700">₹{c.total_discount.toLocaleString('en-IN')}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-red-800">₹{c.total_due.toLocaleString('en-IN')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="pt-2">
              <h4 className="text-xs font-bold text-slate-800 mb-2">
                {t(lang, 'বকেয়া ছাত্রদের বিস্তারিত তালিকা', 'Students with Pending Dues')} ({filteredDueStudents.length})
              </h4>
              {filteredDueStudents.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-lg">
                  {t(lang, 'কোনো বকেয়া নেই।', 'No pending dues found.')}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse border border-slate-200">
                    <thead>
                      <tr className="bg-slate-50 text-left text-slate-700 border-b border-slate-200">
                        <th className="py-2 px-3">{t(lang, 'ক্লাস ও রোল', 'Class / Roll')}</th>
                        <th className="py-2 px-3">{t(lang, 'ছাত্রের নাম', 'Student')}</th>
                        <th className="py-2 px-3">{t(lang, 'মোবাইল', 'Phone')}</th>
                        <th className="py-2 px-3">{t(lang, 'নোট', 'Note')}</th>
                        <th className="py-2 px-3 text-right">{t(lang, 'বকেয়া টাকা', 'Due')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredDueStudents.map((s) => (
                        <tr key={s.id}>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {s.class_name} {s.section ? `(${s.section})` : ''} · Roll {s.roll_no}
                          </td>
                          <td className="py-2 px-3 font-semibold text-slate-900">{s.name}</td>
                          <td className="py-2 px-3 font-mono">{s.phone || '—'}</td>
                          <td className="py-2 px-3 text-slate-600">{s.fee_due_note || '—'}</td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-red-700">₹{s.fee_due.toLocaleString('en-IN')}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* Admin Class Fee Structure Setup */}
      {isAdmin && (
        <form onSubmit={handleSaveStructure} className="no-print bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
            <h3 className="text-sm font-bold text-slate-950">
              {t(lang, 'ক্লাসভিত্তিক নির্ধারিত ফি কাঠামো', 'Class Fee Structure (Standard Rates)')}
            </h3>
            <select
              value={structClass}
              onChange={(e) => setStructClass(e.target.value)}
              className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg bg-white"
            >
              {CLASS_LIST.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">{t(lang, 'মাসিক বেতন', 'Monthly Tuition')}</label>
              <input type="number" min={0} value={monthlyTuition} onChange={(e) => setMonthlyTuition(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">{t(lang, 'ভর্তি ফি', 'Admission Fee')}</label>
              <input type="number" min={0} value={admissionFee} onChange={(e) => setAdmissionFee(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">{t(lang, 'পরীক্ষার ফি', 'Exam Fee')}</label>
              <input type="number" min={0} value={examFee} onChange={(e) => setExamFee(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">{t(lang, 'বার্ষিক চার্জ', 'Annual Charge')}</label>
              <input type="number" min={0} value={annualCharge} onChange={(e) => setAnnualCharge(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t(lang, 'অতিরিক্ত মন্তব্য / স্কলারশিপ নীতি', 'Optional note / scholarship policy')}
              className="flex-1 min-w-[200px] px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              disabled={savingStruct}
              className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingStruct ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'ফি কাঠামো সেভ করুন', 'Save Fee Structure')}</span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
