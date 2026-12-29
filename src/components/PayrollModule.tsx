import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Banknote, CheckCircle2, Clock, Download, Printer, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import type { Language, PayrollRecord, SchoolSettings, Teacher, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface PayrollModuleProps {
  settings: SchoolSettings;
  teachers: Teacher[];
  role?: UserRole;
  lang: Language;
}

function parseNumericSalary(raw?: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^\d.]/g, '');
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export default function PayrollModule({ settings, teachers, role = 'admin', lang }: PayrollModuleProps) {
  const isAdmin = role === 'admin';
  const slipRef = useRef<HTMLDivElement>(null);

  const [monthFilter, setMonthFilter] = useState<string>(new Date().toISOString().slice(0, 7));
  const [records, setRecords] = useState<PayrollRecord[]>([]);
  const [selectedSlip, setSelectedSlip] = useState<PayrollRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Form states
  const [teacherId, setTeacherId] = useState<string>('');
  const [salaryMonth, setSalaryMonth] = useState<string>(new Date().toISOString().slice(0, 7));
  const [baseSalary, setBaseSalary] = useState<string>('');
  const [bonus, setBonus] = useState<string>('0');
  const [deduction, setDeduction] = useState<string>('0');
  const [status, setStatus] = useState<'paid' | 'pending'>('paid');
  const [paymentMode, setPaymentMode] = useState<string>('Cash');
  const [paymentDate, setPaymentDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [referenceNo, setReferenceNo] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const loadPayroll = async (targetMonth = monthFilter) => {
    setLoading(true);
    try {
      const qs = targetMonth ? `?month=${encodeURIComponent(targetMonth)}` : '';
      const rows = await apiFetch<PayrollRecord[]>(`/api/payroll${qs}`);
      setRecords(rows);
      if (rows.length > 0) {
        setSelectedSlip((prev) => (prev ? rows.find((r) => r.id === prev.id) || rows[0] : rows[0]));
      } else {
        setSelectedSlip(null);
      }
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load payroll' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPayroll(monthFilter);
  }, [monthFilter]);

  const handleTeacherChange = (idStr: string) => {
    setTeacherId(idStr);
    const found = teachers.find((tr) => String(tr.id) === idStr);
    if (found) {
      const existing = records.find((r) => r.teacher_id === found.id && r.salary_month === salaryMonth);
      if (existing) {
        setBaseSalary(String(existing.base_salary));
        setBonus(String(existing.bonus));
        setDeduction(String(existing.deduction));
        setStatus(existing.status);
        setPaymentMode(existing.payment_mode || 'Cash');
        setPaymentDate(existing.payment_date || new Date().toISOString().slice(0, 10));
        setReferenceNo(existing.reference_no || '');
        setNotes(existing.notes || '');
      } else {
        setBaseSalary(String(parseNumericSalary(found.salary)));
        setBonus('0');
        setDeduction('0');
        setStatus('paid');
        setReferenceNo('');
        setNotes('');
      }
    }
  };

  const netPreview = Math.max(
    0,
    (Number(baseSalary) || 0) + (Number(bonus) || 0) - (Number(deduction) || 0)
  );

  const summary = useMemo(() => {
    let totalPaid = 0;
    let totalPending = 0;
    let paidCount = 0;
    let pendingCount = 0;
    for (const r of records) {
      if (r.status === 'paid') {
        totalPaid += Number(r.net_salary) || 0;
        paidCount += 1;
      } else {
        totalPending += Number(r.net_salary) || 0;
        pendingCount += 1;
      }
    }
    return { totalPaid, totalPending, paidCount, pendingCount };
  }, [records]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin || !teacherId) return;
    setSaving(true);
    setMessage(null);
    try {
      const saved = await apiFetch<PayrollRecord>('/api/payroll', {
        method: 'POST',
        body: JSON.stringify({
          teacher_id: Number(teacherId),
          salary_month: salaryMonth,
          base_salary: Number(baseSalary) || 0,
          bonus: Number(bonus) || 0,
          deduction: Number(deduction) || 0,
          status,
          payment_mode: paymentMode,
          payment_date: paymentDate,
          reference_no: referenceNo.trim(),
          notes: notes.trim(),
        }),
      });
      setSelectedSlip(saved);
      setMessage({
        type: 'success',
        text:
          status === 'paid'
            ? t(
                lang,
                'বেতন পরিশোধ সেভ হয়েছে এবং হিসাব খাতায় খরচ হিসেবে যুক্ত হয়েছে।',
                'Salary paid and automatically recorded in Accounts Ledger.'
              )
            : t(lang, 'বেতনের হিসাব পেন্ডিং হিসেবে সেভ হয়েছে।', 'Salary saved as pending.'),
      });
      if (salaryMonth === monthFilter) {
        await loadPayroll(monthFilter);
      } else {
        setMonthFilter(salaryMonth);
      }
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/payroll/${id}`, { method: 'DELETE' });
      setRecords((prev) => prev.filter((r) => r.id !== id));
      if (selectedSlip?.id === id) setSelectedSlip(null);
      setMessage({
        type: 'success',
        text: t(lang, 'পেরোল রেকর্ড মুছে ফেলা হয়েছে।', 'Payroll record deleted.'),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  };

  const handleExport = () => {
    const rows = records.map((r) => ({
      Month: r.salary_month,
      'Staff ID': r.teacher_code || '',
      Name: r.teacher_name || '',
      Designation: r.designation || '',
      'Base Salary': r.base_salary,
      Bonus: r.bonus,
      Deduction: r.deduction,
      'Net Salary': r.net_salary,
      Status: r.status.toUpperCase(),
      Mode: r.payment_mode,
      'Payment Date': r.payment_date,
      Reference: r.reference_no,
      Notes: r.notes,
    }));
    exportRowsToExcel(rows, `payroll_${monthFilter || 'all'}.xlsx`, 'Payroll');
  };

  return (
    <div className="space-y-6">
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Banknote className="w-5 h-5 text-teal-800" />
          <div>
            <h2 className="text-base font-bold text-slate-950">
              {isAdmin
                ? t(lang, 'টিচার ও স্টাফ বেতন / পেরোল', 'Staff Salary & Payroll')
                : t(lang, 'আমার বেতন স্লিপ (Payslips)', 'My Salary Payslips')}
            </h2>
            <p className="text-xs text-slate-500">
              {isAdmin
                ? t(
                    lang,
                    'বেতন Paid করলে তা স্বয়ংক্রিয়ভাবে হিসাব খাতায় (Accounts Ledger) খরচ হিসেবে যুক্ত হবে।',
                    'Paid salaries automatically sync as expense entries in Accounts Ledger.'
                  )
                : t(lang, 'মাসভিত্তিক আপনার বেতন ও পে-স্লিপ দেখুন ও প্রিন্ট করুন।', 'View and print your monthly salary payslips.')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
          />
          <button
            type="button"
            onClick={() => setMonthFilter('')}
            className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700"
          >
            {t(lang, 'সব মাস', 'All Months')}
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={records.length === 0}
            className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className={`no-print grid grid-cols-1 sm:grid-cols-2 ${isAdmin ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4`}>
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-emerald-800">{t(lang, 'মোট পরিশোধিত (Paid)', 'Total Paid')}</div>
          <div className="text-2xl font-bold text-emerald-950 mt-1">₹{summary.totalPaid.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-emerald-700 mt-1">{summary.paidCount} {t(lang, 'জন স্টাফ', 'records')}</div>
        </div>
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-amber-800">{t(lang, 'বাকি / পেন্ডিং (Pending)', 'Total Pending')}</div>
          <div className="text-2xl font-bold text-amber-950 mt-1">₹{summary.totalPending.toLocaleString('en-IN')}</div>
          <div className="text-[11px] text-amber-700 mt-1">{summary.pendingCount} {t(lang, 'জন স্টাফ', 'records')}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs font-semibold text-slate-600">{t(lang, 'মোট পেরোল এন্ট্রি', 'Total Entries')}</div>
          <div className="text-2xl font-bold text-slate-900 mt-1">{records.length}</div>
        </div>
        {isAdmin && (
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-600">{t(lang, 'সক্রিয় স্টাফ সংখ্যা', 'Active Staff')}</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{teachers.length}</div>
          </div>
        )}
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {isAdmin && (
          <form onSubmit={handleSubmit} className="no-print xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
            <h3 className="text-sm font-bold text-slate-950 border-b border-slate-100 pb-2">
              {t(lang, 'বেতন এন্ট্রি ও পরিশোধ', 'Record / Pay Salary')}
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'শিক্ষক / স্টাফ নির্বাচন করুন *', 'Select Staff *')}
              </label>
              <select
                required
                value={teacherId}
                onChange={(e) => handleTeacherChange(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{t(lang, '-- নির্বাচন করুন --', '-- Select Staff --')}</option>
                {teachers.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name} ({tr.teacher_code}) {tr.salary ? `• ₹${tr.salary}` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'মাস *', 'Month *')}
                </label>
                <input
                  type="month"
                  required
                  value={salaryMonth}
                  onChange={(e) => setSalaryMonth(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'মূল বেতন (₹) *', 'Base Salary (₹) *')}
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  required
                  value={baseSalary}
                  onChange={(e) => setBaseSalary(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'বোনাস / ভাতা (₹)', 'Bonus (₹)')}
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={bonus}
                  onChange={(e) => setBonus(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'কর্তন (₹)', 'Deduction (₹)')}
                </label>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={deduction}
                  onChange={(e) => setDeduction(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="bg-teal-50 border border-teal-200 rounded-lg px-3 py-2 flex items-center justify-between text-sm">
              <span className="font-semibold text-teal-900">{t(lang, 'নেট বেতন:', 'Net Salary:')}</span>
              <span className="font-bold text-teal-950">₹{netPreview.toLocaleString('en-IN')}</span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'স্ট্যাটাস', 'Status')}
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as 'paid' | 'pending')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="paid">{t(lang, 'পরিশোধিত (Paid)', 'Paid')}</option>
                  <option value="pending">{t(lang, 'বাকি (Pending)', 'Pending')}</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'পেমেন্ট মোড', 'Payment Mode')}
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="Cash">Cash</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="UPI">UPI</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'পরিশোধের তারিখ', 'Payment Date')}
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'রেফারেন্স নং', 'Reference No')}
                </label>
                <input
                  type="text"
                  value={referenceNo}
                  onChange={(e) => setReferenceNo(e.target.value)}
                  placeholder="UTR / Cheque"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'মন্তব্য (ঐচ্ছিক)', 'Notes (Optional)')}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 text-sm font-semibold bg-teal-800 text-white rounded-lg hover:bg-teal-900 disabled:opacity-50"
            >
              {saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save')}
            </button>
          </form>
        )}

        <div className={`${isAdmin ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-5`}>
          {/* Table */}
          <div className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">{t(lang, 'স্টাফ', 'Staff')}</th>
                    <th className="text-center px-3 py-3 font-semibold">{t(lang, 'মাস', 'Month')}</th>
                    <th className="text-right px-3 py-3 font-semibold">{t(lang, 'মূল বেতন', 'Base')}</th>
                    <th className="text-right px-3 py-3 font-semibold">{t(lang, 'নেট বেতন', 'Net')}</th>
                    <th className="text-center px-3 py-3 font-semibold">{t(lang, 'স্ট্যাটাস', 'Status')}</th>
                    <th className="text-right px-4 py-3 font-semibold">{t(lang, 'অ্যাকশন', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        {t(lang, 'লোড হচ্ছে...', 'Loading...')}
                      </td>
                    </tr>
                  ) : records.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        {t(lang, 'এই মাসের কোনো বেতনের রেকর্ড পাওয়া যায়নি।', 'No payroll records found for this filter.')}
                      </td>
                    </tr>
                  ) : (
                    records.map((r) => (
                      <tr
                        key={r.id}
                        className={`hover:bg-slate-50/70 ${selectedSlip?.id === r.id ? 'bg-teal-50/50' : ''}`}
                      >
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{r.teacher_name}</div>
                          <div className="text-[11px] text-slate-500">{r.teacher_code} · {r.designation}</div>
                        </td>
                        <td className="px-3 py-3 text-center font-medium text-slate-700">{r.salary_month}</td>
                        <td className="px-3 py-3 text-right text-slate-600">₹{Number(r.base_salary).toLocaleString('en-IN')}</td>
                        <td className="px-3 py-3 text-right font-bold text-slate-950">₹{Number(r.net_salary).toLocaleString('en-IN')}</td>
                        <td className="px-3 py-3 text-center">
                          {r.status === 'paid' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 font-semibold">
                              <CheckCircle2 className="w-3 h-3" /> Paid
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 font-semibold">
                              <Clock className="w-3 h-3" /> Pending
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            onClick={() => setSelectedSlip(r)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 rounded hover:bg-teal-100"
                          >
                            {t(lang, 'স্লিপ', 'Payslip')}
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              onClick={() => handleDelete(r.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded inline-flex align-middle"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Printable Payslip */}
          {selectedSlip && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="no-print flex items-center justify-between border-b border-slate-100 pb-3">
                <span className="text-sm font-bold text-slate-900">
                  {t(lang, 'বেতন স্লিপ প্রিভিউ (A4)', 'Salary Payslip Preview')}
                </span>
                <button
                  type="button"
                  disabled={printing}
                  onClick={async () => {
                    setPrinting(true);
                    try {
                      await handleSmartPrint(
                        slipRef.current,
                        `payslip_${selectedSlip.teacher_code}_${selectedSlip.salary_month}.pdf`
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
              </div>

              <div ref={slipRef} className="bg-white border border-slate-300 rounded-lg p-6 text-slate-900 space-y-5">
                <SchoolHeaderBlock settings={settings} />

                <div className="text-center border-y border-slate-300 py-2">
                  <div className="text-base font-bold uppercase tracking-wider">SALARY PAYSLIP</div>
                  <div className="text-xs text-slate-600">{t(lang, 'মাস:', 'Month:')} {selectedSlip.salary_month}</div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div><strong>{t(lang, 'নাম:', 'Name:')}</strong> {selectedSlip.teacher_name}</div>
                  <div><strong>{t(lang, 'স্টাফ আইডি:', 'Staff ID:')}</strong> {selectedSlip.teacher_code}</div>
                  <div><strong>{t(lang, 'পদবি:', 'Designation:')}</strong> {selectedSlip.designation}</div>
                  <div><strong>{t(lang, 'স্ট্যাটাস:', 'Status:')}</strong> {selectedSlip.status.toUpperCase()}</div>
                  <div><strong>{t(lang, 'পেমেন্ট মোড:', 'Mode:')}</strong> {selectedSlip.payment_mode}</div>
                  <div><strong>{t(lang, 'তারিখ:', 'Date:')}</strong> {selectedSlip.payment_date || '—'}</div>
                  {selectedSlip.reference_no && (
                    <div className="col-span-2"><strong>Ref:</strong> {selectedSlip.reference_no}</div>
                  )}
                </div>

                <table className="w-full text-xs border border-slate-300">
                  <thead className="bg-slate-100">
                    <tr>
                      <th className="text-left px-3 py-2 border-b border-slate-300">{t(lang, 'বিবরণ', 'Particulars')}</th>
                      <th className="text-right px-3 py-2 border-b border-slate-300">{t(lang, 'টাকা (INR)', 'Amount (INR)')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="px-3 py-2 border-b border-slate-200">{t(lang, 'মূল বেতন (Base Salary)', 'Base Salary')}</td>
                      <td className="px-3 py-2 text-right border-b border-slate-200">₹{Number(selectedSlip.base_salary).toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 border-b border-slate-200">{t(lang, 'বোনাস / ভাতা (Bonus)', 'Bonus / Allowance')}</td>
                      <td className="px-3 py-2 text-right border-b border-slate-200 text-emerald-700">+ ₹{Number(selectedSlip.bonus).toLocaleString('en-IN')}</td>
                    </tr>
                    <tr>
                      <td className="px-3 py-2 border-b border-slate-200">{t(lang, 'কর্তন (Deduction)', 'Deduction')}</td>
                      <td className="px-3 py-2 text-right border-b border-slate-200 text-red-700">- ₹{Number(selectedSlip.deduction).toLocaleString('en-IN')}</td>
                    </tr>
                    <tr className="bg-slate-50 font-bold text-sm">
                      <td className="px-3 py-2.5">{t(lang, 'নেট বেতন (Net Payable)', 'Net Salary Paid')}</td>
                      <td className="px-3 py-2.5 text-right">₹{Number(selectedSlip.net_salary).toLocaleString('en-IN')}</td>
                    </tr>
                  </tbody>
                </table>

                {selectedSlip.notes && (
                  <p className="text-xs text-slate-600"><strong>{t(lang, 'মন্তব্য:', 'Notes:')}</strong> {selectedSlip.notes}</p>
                )}

                <div className="pt-10 flex justify-between text-xs font-semibold text-slate-700">
                  <div className="border-t border-slate-400 px-6 pt-1">{t(lang, 'কর্মচারীর স্বাক্ষর', 'Employee Signature')}</div>
                  <div className="border-t border-slate-400 px-6 pt-1">{t(lang, 'প্রধান শিক্ষকের স্বাক্ষর', 'Authorized Signature')}</div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
