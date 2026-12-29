import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDownCircle, ArrowUpCircle, Download, Plus, Printer, Trash2, Wallet } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import type { AccountLedgerEntry, AccountsSummary, Language, SchoolSettings } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface AccountsModuleProps {
  settings: SchoolSettings;
  lang: Language;
}

const INCOME_CATEGORIES = ['Donation', 'Grant / Govt Fund', 'Book / Uniform Sale', 'Exam Fund', 'Other Income'];
const EXPENSE_CATEGORIES = ['Staff Salary', 'Electricity / Water', 'Rent / Maintenance', 'Stationery / Supplies', 'Event / Function', 'Transport', 'Other Expense'];

export default function AccountsModule({ settings, lang }: AccountsModuleProps) {
  const reportRef = useRef<HTMLDivElement>(null);
  const [monthFilter, setMonthFilter] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [entries, setEntries] = useState<AccountLedgerEntry[]>([]);
  const [summary, setSummary] = useState<AccountsSummary>({
    feeIncome: 0,
    otherIncome: 0,
    totalIncome: 0,
    totalExpense: 0,
    netBalance: 0,
    feeReceiptCount: 0,
    month: 'ALL',
  });
  const [loading, setLoading] = useState(true);
  const [printing, setPrinting] = useState(false);

  const [entryType, setEntryType] = useState<'income' | 'expense'>('expense');
  const [category, setCategory] = useState(EXPENSE_CATEGORIES[0]);
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadAccounts = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (monthFilter) params.set('month', monthFilter);
      if (typeFilter !== 'all') params.set('type', typeFilter);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const data = await apiFetch<{ entries: AccountLedgerEntry[]; summary: AccountsSummary }>(`/api/accounts${qs}`);
      setEntries(Array.isArray(data.entries) ? data.entries : []);
      if (data.summary) setSummary(data.summary);
    } catch {
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [monthFilter, typeFilter]);

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const handleEntryTypeChange = (next: 'income' | 'expense') => {
    setEntryType(next);
    setCategory(next === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(amount);
    if (!title.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setMessage({ type: 'error', text: t(lang, 'বিবরণ ও সঠিক টাকার পরিমাণ দিন।', 'Enter a valid title and positive amount.') });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch('/api/accounts', {
        method: 'POST',
        body: JSON.stringify({
          entry_type: entryType,
          category,
          title: title.trim(),
          amount: numericAmount,
          entry_date: entryDate,
          payment_mode: paymentMode,
          reference_no: referenceNo.trim(),
          notes: notes.trim(),
        }),
      });
      setTitle('');
      setAmount('');
      setReferenceNo('');
      setNotes('');
      setShowForm(false);
      await loadAccounts();
      setMessage({
        type: 'success',
        text: t(lang, 'হিসাব এন্ট্রি সফলভাবে সেভ হয়েছে!', 'Ledger entry saved successfully!'),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'সংরক্ষণ ব্যর্থ হয়েছে।', 'Failed to save entry.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(t(lang, 'এই হিসাব এন্ট্রিটি মুছে ফেলবেন?', 'Delete this ledger entry?'))) return;
    setMessage(null);
    try {
      await apiFetch(`/api/accounts/${id}`, { method: 'DELETE' });
      await loadAccounts();
      setMessage({ type: 'success', text: t(lang, 'এন্ট্রি মুছে ফেলা হয়েছে।', 'Entry deleted.') });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'মুছে ফেলা যায়নি।', 'Failed to delete entry.'),
      });
    }
  };

  const handleExport = () => {
    const rows = entries.map((e) => ({
      Date: e.entry_date,
      Type: e.entry_type.toUpperCase(),
      Category: e.category,
      Title: e.title,
      Mode: e.payment_mode,
      Reference: e.reference_no,
      Amount: e.amount,
      Notes: e.notes,
    }));
    exportRowsToExcel(rows, `accounts_ledger_${monthFilter || 'all'}.xlsx`, 'Accounts');
  };

  const categoryOptions = entryType === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;

  return (
    <div className="space-y-5">
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-800 text-white flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-950">
              {t(lang, 'হিসাব-নিকাশ (আয় ও ব্যয় খাতা)', 'Accounts & Income/Expense Ledger')}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                lang,
                'ছাত্রদের ফি আদায় স্বয়ংক্রিয়ভাবে যোগ হয়; সাথে অন্যান্য আয় ও সকল খরচ রেকর্ড করুন।',
                'Student fee receipts sync automatically; record other income and school expenses here.'
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="month"
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg font-mono bg-white"
          />
          {monthFilter && (
            <button
              type="button"
              onClick={() => setMonthFilter('')}
              className="px-2.5 py-2 text-xs border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-600 cursor-pointer"
            >
              {t(lang, 'সব মাস', 'All')}
            </button>
          )}
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | 'income' | 'expense')}
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
          >
            <option value="all">{t(lang, 'সকল ধরন', 'All Types')}</option>
            <option value="income">{t(lang, 'আয় (Income)', 'Income Only')}</option>
            <option value="expense">{t(lang, 'ব্যয় (Expense)', 'Expense Only')}</option>
          </select>
          <button
            type="button"
            onClick={handleExport}
            className="px-3 py-2 text-xs font-semibold border border-slate-200 bg-white rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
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
                await handleSmartPrint(reportRef.current, `accounts_ledger_${monthFilter || 'all'}.pdf`);
              } finally {
                setPrinting(false);
              }
            }}
            className="px-3.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{printing ? t(lang, 'তৈরি হচ্ছে...', 'Preparing...') : t(lang, 'প্রিন্ট / PDF', 'Print / PDF')}</span>
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="px-4 py-2 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{showForm ? t(lang, 'ফর্ম বন্ধ', 'Close') : t(lang, 'নতুন এন্ট্রি', 'Add Entry')}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="no-print grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-emerald-50/75 border border-emerald-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-emerald-900">{t(lang, 'ফি আদায় (অটো)', 'Fee Collection (Auto)')}</p>
          <p className="text-2xl font-bold text-emerald-950 font-mono tabular-nums mt-1">
            ₹{summary.feeIncome.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-emerald-700 mt-0.5">{summary.feeReceiptCount} {t(lang, 'টি রিসিপ্ট', 'receipt(s)')}</p>
        </div>

        <div className="bg-teal-50/75 border border-teal-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-teal-900 flex items-center gap-1">
            <ArrowDownCircle className="w-3.5 h-3.5" />
            <span>{t(lang, 'অন্যান্য আয়', 'Other Income')}</span>
          </p>
          <p className="text-2xl font-bold text-teal-950 font-mono tabular-nums mt-1">
            ₹{summary.otherIncome.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-teal-700 mt-0.5">
            {t(lang, 'মোট আয়:', 'Total income:')} ₹{summary.totalIncome.toLocaleString('en-IN')}
          </p>
        </div>

        <div className="bg-red-50/75 border border-red-200 rounded-xl p-4">
          <p className="text-xs font-semibold text-red-900 flex items-center gap-1">
            <ArrowUpCircle className="w-3.5 h-3.5" />
            <span>{t(lang, 'মোট ব্যয়', 'Total Expenses')}</span>
          </p>
          <p className="text-2xl font-bold text-red-950 font-mono tabular-nums mt-1">
            ₹{summary.totalExpense.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-red-700 mt-0.5">{t(lang, 'বেতন, বিল ও অন্যান্য', 'Salaries, bills & misc')}</p>
        </div>

        <div className={`border rounded-xl p-4 ${summary.netBalance >= 0 ? 'bg-slate-900 border-slate-900 text-white' : 'bg-rose-900 border-rose-900 text-white'}`}>
          <p className="text-xs font-semibold text-slate-200">{t(lang, 'নিট ব্যালেন্স', 'Net Balance')}</p>
          <p className="text-2xl font-bold font-mono tabular-nums mt-1">
            ₹{summary.netBalance.toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-slate-300 mt-0.5">
            {monthFilter || t(lang, 'সর্বমোট হিসাব', 'All-time summary')}
          </p>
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

      {showForm && (
        <form onSubmit={handleAdd} className="no-print bg-white border border-emerald-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-emerald-950">
              {t(lang, 'নতুন আয় বা ব্যয় যুক্ত করুন', 'Add Income / Expense Entry')}
            </h3>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => handleEntryTypeChange('income')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer ${
                  entryType === 'income' ? 'bg-emerald-700 text-white' : 'text-slate-600'
                }`}
              >
                {t(lang, '+ আয় (Income)', '+ Income')}
              </button>
              <button
                type="button"
                onClick={() => handleEntryTypeChange('expense')}
                className={`px-3 py-1.5 text-xs font-bold rounded-md cursor-pointer ${
                  entryType === 'expense' ? 'bg-red-700 text-white' : 'text-slate-600'
                }`}
              >
                {t(lang, '− ব্যয় (Expense)', '− Expense')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'খাত (Category)', 'Category')}</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {categoryOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700 md:col-span-2">
              <span>{t(lang, 'বিবরণ / শিরোনাম', 'Title / Description')}</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                placeholder={t(lang, 'যেমন: বিদ্যুৎ বিল / শিক্ষকের বেতন', 'e.g. Electricity Bill / Staff Salary')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'টাকার পরিমাণ (₹)', 'Amount (₹)')}</span>
              <input
                type="number"
                min="1"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'তারিখ', 'Date')}</span>
              <input
                type="date"
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'পেমেন্ট মাধ্যম', 'Payment Mode')}</span>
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
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'রেফারেন্স নং (ঐচ্ছিক)', 'Reference No (Optional)')}</span>
              <input
                type="text"
                value={referenceNo}
                onChange={(e) => setReferenceNo(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'নোট (ঐচ্ছিক)', 'Notes (Optional)')}</span>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs font-semibold border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50"
            >
              {t(lang, 'বাতিল', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-bold bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save')}
            </button>
          </div>
        </form>
      )}

      {/* Printable Ledger */}
      <div className="overflow-x-auto">
        <div ref={reportRef} className="bg-white border border-slate-200 rounded-xl overflow-hidden print:rounded-none print:border-0 print:p-6">
          <div className="hidden print:block mb-4">
            <SchoolHeaderBlock
              settings={settings}
              documentTitle={`${t(lang, 'হিসাব ও আয়-ব্যয় খাতা', 'ACCOUNTS INCOME & EXPENSE LEDGER')} (${monthFilter || 'ALL'})`}
            />
            <div className="grid grid-cols-4 gap-3 text-xs border border-slate-300 p-3 mt-3 font-mono">
              <div>Fee Income: <strong>₹{summary.feeIncome.toLocaleString('en-IN')}</strong></div>
              <div>Other Income: <strong>₹{summary.otherIncome.toLocaleString('en-IN')}</strong></div>
              <div>Total Expense: <strong>₹{summary.totalExpense.toLocaleString('en-IN')}</strong></div>
              <div>Net Balance: <strong>₹{summary.netBalance.toLocaleString('en-IN')}</strong></div>
            </div>
          </div>

          {loading ? (
            <p className="p-10 text-center text-xs text-slate-500">{t(lang, 'লোড হচ্ছে...', 'Loading...')}</p>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                  <th className="py-3 px-4">{t(lang, 'তারিখ', 'Date')}</th>
                  <th className="py-3 px-4">{t(lang, 'ধরন', 'Type')}</th>
                  <th className="py-3 px-4">{t(lang, 'খাত', 'Category')}</th>
                  <th className="py-3 px-4">{t(lang, 'বিবরণ', 'Title')}</th>
                  <th className="py-3 px-4">{t(lang, 'মাধ্যম', 'Mode')}</th>
                  <th className="py-3 px-4 text-right">{t(lang, 'পরিমাণ', 'Amount')}</th>
                  <th className="py-3 px-4 w-16 text-center no-print">{t(lang, 'মুছুন', 'Del')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono whitespace-nowrap">{entry.entry_date}</td>
                    <td className="py-3 px-4">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                          entry.entry_type === 'income'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                            : 'bg-red-50 text-red-700 border border-red-200'
                        }`}
                      >
                        {entry.entry_type === 'income' ? t(lang, 'আয়', 'Income') : t(lang, 'ব্যয়', 'Expense')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">{entry.category}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{entry.title}</p>
                      {(entry.reference_no || entry.notes) && (
                        <p className="text-[11px] text-slate-500">
                          {[entry.reference_no, entry.notes].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{entry.payment_mode}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                        entry.entry_type === 'income' ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {entry.entry_type === 'income' ? '+' : '−'}₹{entry.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-4 text-center no-print">
                      <button
                        type="button"
                        onClick={() => handleDelete(entry.id)}
                        className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                        title={t(lang, 'মুছে ফেলুন', 'Delete')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
                {entries.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-400">
                      {t(
                        lang,
                        'কোনো ম্যানুয়াল আয়/ব্যয় এন্ট্রি নেই (ফি আদায় উপরের কার্ডে অটো যোগ হচ্ছে)।',
                        'No manual ledger entries yet (fee receipts are synced automatically above).'
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
