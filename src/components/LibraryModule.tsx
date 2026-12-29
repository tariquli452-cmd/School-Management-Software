import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, Download, Plus, Printer, RotateCcw, Search, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import type { Language, LibraryBook, LibraryIssue, SchoolSettings, Student, Teacher, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';

interface LibraryModuleProps {
  settings: SchoolSettings;
  students: Student[];
  teachers: Teacher[];
  role: UserRole;
  lang: Language;
}

export default function LibraryModule({ settings, students, teachers, role, lang }: LibraryModuleProps) {
  const isStaff = role === 'admin' || role === 'teacher';
  const isAdmin = role === 'admin';
  const isStudent = role === 'student';
  const printRef = useRef<HTMLDivElement>(null);

  const [subTab, setSubTab] = useState<'books' | 'issues'>(isStudent ? 'issues' : 'books');
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [issues, setIssues] = useState<LibraryIssue[]>([]);
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  // Add Book Form
  const [bookCode, setBookCode] = useState('');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [category, setCategory] = useState('Textbook');
  const [shelfNo, setShelfNo] = useState('');
  const [totalCopies, setTotalCopies] = useState('1');
  const [savingBook, setSavingBook] = useState(false);

  // Issue Book Form
  const [issueBookId, setIssueBookId] = useState('');
  const [borrowerRole, setBorrowerRole] = useState<'student' | 'teacher'>('student');
  const [borrowerId, setBorrowerId] = useState('');
  const [dueDate, setDueDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 14);
    return d.toISOString().slice(0, 10);
  });
  const [issuing, setIssuing] = useState(false);

  // Return modal inline
  const [returnIssue, setReturnIssue] = useState<LibraryIssue | null>(null);
  const [fineInput, setFineInput] = useState('0');

  const loadData = useCallback(async () => {
    try {
      const [bRows, iRows] = await Promise.all([
        apiFetch<LibraryBook[]>('/api/library/books'),
        apiFetch<LibraryIssue[]>('/api/library/issues'),
      ]);
      setBooks(bRows);
      setIssues(iRows);
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load library data' });
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const filteredBooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return books;
    return books.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.book_code.toLowerCase().includes(q) ||
        b.author.toLowerCase().includes(q) ||
        b.category.toLowerCase().includes(q)
    );
  }, [books, search]);

  const today = new Date().toISOString().slice(0, 10);
  const stats = useMemo(() => {
    const totalTitles = books.length;
    const totalCopiesSum = books.reduce((sum, b) => sum + b.total_copies, 0);
    const activeIssues = issues.filter((i) => i.status === 'issued');
    const overdueCount = activeIssues.filter((i) => i.due_date < today).length;
    return { totalTitles, totalCopiesSum, activeCount: activeIssues.length, overdueCount };
  }, [books, issues, today]);

  const handleAddBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || !bookCode.trim() || !title.trim()) return;
    setSavingBook(true);
    setMessage(null);
    try {
      await apiFetch('/api/library/books', {
        method: 'POST',
        body: JSON.stringify({
          book_code: bookCode.trim(),
          title: title.trim(),
          author: author.trim(),
          category: category.trim() || 'General',
          shelf_no: shelfNo.trim(),
          total_copies: Number(totalCopies) || 1,
        }),
      });
      setBookCode('');
      setTitle('');
      setAuthor('');
      setShelfNo('');
      setTotalCopies('1');
      setMessage({ type: 'success', text: t(lang, 'বই সফলভাবে যোগ হয়েছে।', 'Book added to catalog.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to add book' });
    } finally {
      setSavingBook(false);
    }
  };

  const handleDeleteBook = async (id: number) => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/library/books/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to delete book' });
    }
  };

  const handleIssueBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStaff || !issueBookId || !borrowerId || !dueDate) return;
    setIssuing(true);
    setMessage(null);
    try {
      await apiFetch('/api/library/issues', {
        method: 'POST',
        body: JSON.stringify({
          book_id: Number(issueBookId),
          borrower_role: borrowerRole,
          borrower_id: Number(borrowerId),
          due_date: dueDate,
        }),
      });
      setIssueBookId('');
      setBorrowerId('');
      setMessage({ type: 'success', text: t(lang, 'বই ইস্যু করা হয়েছে।', 'Book issued successfully.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to issue book' });
    } finally {
      setIssuing(false);
    }
  };

  const handleConfirmReturn = async () => {
    if (!returnIssue) return;
    try {
      await apiFetch(`/api/library/issues/${returnIssue.id}/return`, {
        method: 'PUT',
        body: JSON.stringify({ fine_amount: Number(fineInput) || 0 }),
      });
      setReturnIssue(null);
      setFineInput('0');
      setMessage({ type: 'success', text: t(lang, 'বই জমা নেওয়া হয়েছে।', 'Book marked as returned.') });
      await loadData();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to return book' });
    }
  };

  const handleExport = () => {
    if (subTab === 'books') {
      exportRowsToExcel(
        filteredBooks.map((b) => ({
          Code: b.book_code,
          Title: b.title,
          Author: b.author,
          Category: b.category,
          Shelf: b.shelf_no,
          Total: b.total_copies,
          Available: b.available_copies,
        })),
        'Library_Books_Catalog.xlsx',
        'Books'
      );
    } else {
      exportRowsToExcel(
        issues.map((i) => ({
          Book: i.book_title || '',
          Code: i.book_code || '',
          Borrower: i.borrower_name,
          Role: i.borrower_role,
          'Issue Date': i.issue_date,
          'Due Date': i.due_date,
          'Return Date': i.return_date || '',
          Fine: i.fine_amount || 0,
          Status: i.status,
        })),
        'Library_Issue_Register.xlsx',
        'Issues'
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-amber-800" />
            {t(lang, 'লাইব্রেরি ম্যানেজমেন্ট', 'Library Management')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(lang, 'বইয়ের তালিকা, ইস্যু, রিটার্ন ও জরিমানার হিসাব।', 'Manage book catalog, issue/return logs, overdue alerts, and fines.')}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isStudent && (
            <div className="flex rounded-lg border border-slate-200 overflow-hidden">
              <button
                type="button"
                onClick={() => setSubTab('books')}
                className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  subTab === 'books' ? 'bg-amber-800 text-white' : 'bg-white text-slate-700'
                }`}
              >
                {t(lang, 'বইয়ের তালিকা', 'Books')}
              </button>
              <button
                type="button"
                onClick={() => setSubTab('issues')}
                className={`px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  subTab === 'issues' ? 'bg-amber-800 text-white' : 'bg-white text-slate-700'
                }`}
              >
                {t(lang, 'ইস্যু / রিটার্ন', 'Issue / Return')}
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={handleExport}
            className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
          <button
            type="button"
            onClick={() => handleSmartPrint(printRef.current, `Library_${subTab}.pdf`, 'portrait')}
            className="px-3 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092630] flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{t(lang, 'প্রিন্ট', 'Print')}</span>
          </button>
        </div>
      </div>

      {!isStudent && (
        <div className="no-print grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-amber-800">{t(lang, 'মোট বই (Titles)', 'Total Titles')}</div>
            <div className="text-2xl font-bold text-amber-950 mt-1">{stats.totalTitles}</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-600">{t(lang, 'মোট কপি', 'Total Copies')}</div>
            <div className="text-2xl font-bold text-slate-900 mt-1">{stats.totalCopiesSum}</div>
          </div>
          <div className="bg-sky-50 border border-sky-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-sky-800">{t(lang, 'ইস্যু করা বই', 'Currently Issued')}</div>
            <div className="text-2xl font-bold text-sky-950 mt-1">{stats.activeCount}</div>
          </div>
          <div className="bg-rose-50 border border-rose-200 rounded-xl p-4">
            <div className="text-xs font-semibold text-rose-800">{t(lang, 'মেয়াদোত্তীর্ণ (Overdue)', 'Overdue Books')}</div>
            <div className="text-2xl font-bold text-rose-950 mt-1">{stats.overdueCount}</div>
          </div>
        </div>
      )}

      {message && (
        <div className={`no-print px-4 py-3 rounded-lg border text-xs font-medium ${message.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-700'}`}>
          {message.text}
        </div>
      )}

      {subTab === 'books' && !isStudent ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleAddBook} className="no-print xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-1.5 border-b border-slate-100 pb-2">
              <Plus className="w-4 h-4 text-amber-800" />
              {t(lang, 'নতুন বই যোগ করুন', 'Add Book to Catalog')}
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <input type="text" value={bookCode} onChange={(e) => setBookCode(e.target.value)} placeholder="Code (BK-001) *" required className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="number" min={1} value={totalCopies} onChange={(e) => setTotalCopies(e.target.value)} placeholder="Copies" required className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t(lang, 'বইয়ের নাম *', 'Book Title *')} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <input type="text" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder={t(lang, 'লেখক', 'Author')} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            <div className="grid grid-cols-2 gap-2.5">
              <input type="text" value={category} onChange={(e) => setCategory(e.target.value)} placeholder={t(lang, 'বিভাগ', 'Category')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              <input type="text" value={shelfNo} onChange={(e) => setShelfNo(e.target.value)} placeholder={t(lang, 'শেল্ফ নং', 'Shelf No')} className="px-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <button type="submit" disabled={savingBook} className="w-full py-2.5 bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer">
              {savingBook ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'বই যোগ করুন', 'Save Book')}
            </button>
          </form>

          <div ref={printRef} className="xl:col-span-8 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
            <div className="hidden print:block mb-3">
              <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'লাইব্রেরি বইয়ের তালিকা', 'Library Book Catalog')} compact />
            </div>
            <div className="no-print relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t(lang, 'বইয়ের নাম, কোড বা লেখক খুঁজুন...', 'Search title, code, or author...')} className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg" />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-left text-slate-600">
                    <th className="py-2 px-3">{t(lang, 'কোড', 'Code')}</th>
                    <th className="py-2 px-3">{t(lang, 'বইয়ের নাম ও লেখক', 'Title & Author')}</th>
                    <th className="py-2 px-3">{t(lang, 'বিভাগ / শেল্ফ', 'Category / Shelf')}</th>
                    <th className="py-2 px-3 text-center">{t(lang, 'উপলব্ধ', 'Available')}</th>
                    {isAdmin && <th className="no-print py-2 px-3 text-right">{t(lang, 'অ্যাকশন', 'Action')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredBooks.length === 0 ? (
                    <tr><td colSpan={5} className="py-8 text-center text-slate-500">{t(lang, 'কোনো বই নেই।', 'No books found.')}</td></tr>
                  ) : (
                    filteredBooks.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono font-semibold">{b.book_code}</td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-900">{b.title}</div>
                          <div className="text-[11px] text-slate-500">{b.author || '—'}</div>
                        </td>
                        <td className="py-2 px-3 text-slate-600">{b.category}{b.shelf_no ? ` · ${b.shelf_no}` : ''}</td>
                        <td className="py-2 px-3 text-center font-mono font-bold">
                          <span className={b.available_copies > 0 ? 'text-emerald-700' : 'text-red-700'}>
                            {b.available_copies}/{b.total_copies}
                          </span>
                        </td>
                        {isAdmin && (
                          <td className="no-print py-2 px-3 text-right">
                            {confirmDeleteId === b.id ? (
                              <div className="inline-flex gap-1">
                                <button type="button" onClick={() => void handleDeleteBook(b.id)} className="px-2 py-1 bg-red-600 text-white rounded text-[11px] cursor-pointer">Confirm</button>
                                <button type="button" onClick={() => setConfirmDeleteId(null)} className="px-2 py-1 border border-slate-300 rounded text-[11px] cursor-pointer">Cancel</button>
                              </div>
                            ) : (
                              <button type="button" onClick={() => setConfirmDeleteId(b.id)} className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {isStaff && (
            <form onSubmit={handleIssueBook} className="no-print xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 border-b border-slate-100 pb-2">
                {t(lang, 'বই ইস্যু করুন', 'Issue Book')}
              </h3>
              <select value={issueBookId} onChange={(e) => setIssueBookId(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="">{t(lang, 'বই নির্বাচন করুন...', 'Select available book...')}</option>
                {books.filter((b) => b.available_copies > 0).map((b) => (
                  <option key={b.id} value={b.id}>{b.title} ({b.book_code}) · {b.available_copies} left</option>
                ))}
              </select>
              <div className="flex gap-2">
                <button type="button" onClick={() => { setBorrowerRole('student'); setBorrowerId(''); }} className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${borrowerRole === 'student' ? 'bg-amber-800 text-white border-amber-800' : 'bg-slate-50 text-slate-700 border-slate-200'}`}>{t(lang, 'ছাত্র', 'Student')}</button>
                <button type="button" onClick={() => { setBorrowerRole('teacher'); setBorrowerId(''); }} className={`flex-1 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${borrowerRole === 'teacher' ? 'bg-amber-800 text-white border-amber-800' : 'bg-slate-50 text-slate-700 border-slate-200'}`}>{t(lang, 'শিক্ষক', 'Teacher')}</button>
              </div>
              <select value={borrowerId} onChange={(e) => setBorrowerId(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white">
                <option value="">{t(lang, 'গ্রহীতা নির্বাচন করুন...', 'Select borrower...')}</option>
                {borrowerRole === 'student'
                  ? students.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.class_name} · Roll {s.roll_no})</option>)
                  : teachers.map((tr) => <option key={tr.id} value={tr.id}>{tr.name} ({tr.teacher_code})</option>)}
              </select>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">{t(lang, 'ফেরত দেওয়ার শেষ তারিখ *', 'Return Due Date *')}</label>
                <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg" />
              </div>
              <button type="submit" disabled={issuing} className="w-full py-2.5 bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer">
                {issuing ? t(lang, 'ইস্যু হচ্ছে...', 'Issuing...') : t(lang, 'ইস্যু কনফার্ম করুন', 'Confirm Issue')}
              </button>
            </form>
          )}

          <div ref={printRef} className={`${isStaff ? 'xl:col-span-8' : 'xl:col-span-12'} bg-white border border-slate-200 rounded-xl p-5`}>
            <div className="hidden print:block mb-3">
              <SchoolHeaderBlock settings={settings} documentTitle={t(lang, 'লাইব্রেরি ইস্যু ও রিটার্ন রেজিস্টার', 'Library Issue & Return Register')} compact />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-y border-slate-200 text-left text-slate-600">
                    <th className="py-2 px-3">{t(lang, 'বই', 'Book')}</th>
                    <th className="py-2 px-3">{t(lang, 'গ্রহীতা', 'Borrower')}</th>
                    <th className="py-2 px-3">{t(lang, 'ইস্যু / শেষ তারিখ', 'Issue / Due')}</th>
                    <th className="py-2 px-3">{t(lang, 'অবস্থা', 'Status')}</th>
                    {isStaff && <th className="no-print py-2 px-3 text-right">{t(lang, 'রিটার্ন', 'Action')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {issues.length === 0 ? (
                    <tr><td colSpan={5} className="py-8 text-center text-slate-500">{t(lang, 'কোনো ইস্যু রেকর্ড নেই।', 'No book issues recorded.')}</td></tr>
                  ) : (
                    issues.map((i) => {
                      const isOverdue = i.status === 'issued' && i.due_date < today;
                      return (
                        <tr key={i.id} className="hover:bg-slate-50">
                          <td className="py-2 px-3">
                            <div className="font-semibold text-slate-900">{i.book_title}</div>
                            <div className="text-[10px] font-mono text-slate-500">{i.book_code}</div>
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-medium text-slate-800">{i.borrower_name}</div>
                            <div className="text-[10px] uppercase text-slate-500">{i.borrower_role} · {i.borrower_code}</div>
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px]">
                            <div>{i.issue_date}</div>
                            <div className={isOverdue ? 'text-red-700 font-bold' : 'text-slate-500'}>Due: {i.due_date}</div>
                          </td>
                          <td className="py-2 px-3">
                            {i.status === 'returned' ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" /> Returned{i.fine_amount > 0 ? ` (₹${i.fine_amount})` : ''}
                              </span>
                            ) : isOverdue ? (
                              <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 text-[10px] font-bold">Overdue</span>
                            ) : (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[10px] font-bold">Issued</span>
                            )}
                          </td>
                          {isStaff && (
                            <td className="no-print py-2 px-3 text-right">
                              {i.status === 'issued' ? (
                                <button
                                  type="button"
                                  onClick={() => { setReturnIssue(i); setFineInput('0'); }}
                                  className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" /> Return
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-400">{i.return_date}</span>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {returnIssue && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/45 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 p-5 w-full max-w-sm space-y-4 shadow-xl">
            <h4 className="text-sm font-bold text-slate-950">{t(lang, 'বই রিটার্ন কনফার্ম করুন', 'Confirm Book Return')}</h4>
            <p className="text-xs text-slate-600">
              <strong>{returnIssue.book_title}</strong> — {returnIssue.borrower_name}
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'জরিমানা (ঐচ্ছিক, ₹)', 'Late Fine (Optional, ₹)')}</label>
              <input type="number" min={0} value={fineInput} onChange={(e) => setFineInput(e.target.value)} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnIssue(null)} className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg cursor-pointer">Cancel</button>
              <button type="button" onClick={() => void handleConfirmReturn()} className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg cursor-pointer">Confirm Return</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
