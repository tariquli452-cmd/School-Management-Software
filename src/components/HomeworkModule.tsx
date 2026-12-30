import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookMarked,
  Calendar,
  Check,
  Copy,
  MessageCircle,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { buildWhatsAppUrl } from '../lib/whatsapp';
import { CLASS_LABELS_BN, CLASS_LIST, t } from '../i18n';
import type { HomeworkItem, Language, SchoolSettings, Student, Subject, UserRole } from '../types';

interface HomeworkModuleProps {
  settings: SchoolSettings;
  students: Student[];
  subjects: Subject[];
  role: UserRole;
  defaultClass?: string;
  lang: Language;
}

function buildHomeworkMessage(
  item: HomeworkItem,
  settings: SchoolSettings,
  lang: Language
): string {
  const classLabel = lang === 'bn' ? CLASS_LABELS_BN[item.class_name] || item.class_name : item.class_name;
  const lines: string[] = [];
  if (settings.school_name) {
    lines.push(`*${settings.school_name}*`);
  }
  lines.push(lang === 'bn' ? '📚 *হোমওয়ার্ক / বাড়ির কাজ*' : '📚 *Homework Assignment*');
  lines.push(`${lang === 'bn' ? 'শ্রেণি' : 'Class'}: ${classLabel}`);
  lines.push(`${lang === 'bn' ? 'বিষয়' : 'Subject'}: ${item.subject_name}`);
  lines.push(`${lang === 'bn' ? 'শিরোনাম' : 'Title'}: ${item.title}`);
  if (item.description?.trim()) {
    lines.push('');
    lines.push(item.description.trim());
  }
  if (item.due_date) {
    lines.push('');
    lines.push(`${lang === 'bn' ? 'জমার শেষ তারিখ' : 'Due Date'}: ${item.due_date}`);
  }
  if (item.assigned_by) {
    lines.push(`${lang === 'bn' ? 'শিক্ষক' : 'Assigned By'}: ${item.assigned_by}`);
  }
  return lines.join('\n');
}

export default function HomeworkModule({
  settings,
  students,
  subjects,
  role,
  defaultClass,
  lang,
}: HomeworkModuleProps) {
  const canManage = role === 'admin' || role === 'teacher';
  const [filterClass, setFilterClass] = useState<string>(role === 'student' ? defaultClass || '' : 'ALL');
  const [items, setItems] = useState<HomeworkItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [className, setClassName] = useState<string>(CLASS_LIST[0]);
  const [subjectName, setSubjectName] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // WhatsApp Share Modal State
  const [shareItem, setShareItem] = useState<HomeworkItem | null>(null);
  const [shareText, setShareText] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [sentStudentIds, setSentStudentIds] = useState<Record<number, boolean>>({});
  const [copiedMsg, setCopiedMsg] = useState(false);

  const loadHomework = useCallback(async () => {
    setLoading(true);
    try {
      const qs =
        role !== 'student' && filterClass && filterClass !== 'ALL'
          ? `?className=${encodeURIComponent(filterClass)}`
          : '';
      const rows = await apiFetch<HomeworkItem[]>(`/api/homework${qs}`);
      setItems(Array.isArray(rows) ? rows : []);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [filterClass, role]);

  useEffect(() => {
    loadHomework();
  }, [loadHomework]);

  const classStudents = useMemo(() => {
    if (!shareItem) return [];
    const q = studentSearch.trim().toLowerCase();
    return students
      .filter((s) => s.class_name === shareItem.class_name)
      .filter((s) => {
        if (!q) return true;
        return (
          s.name.toLowerCase().includes(q) ||
          (s.roll_no || '').toLowerCase().includes(q) ||
          (s.phone || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => String(a.roll_no || '').localeCompare(String(b.roll_no || ''), undefined, { numeric: true }));
  }, [shareItem, students, studentSearch]);

  const openShareModal = (item: HomeworkItem) => {
    setShareItem(item);
    setShareText(buildHomeworkMessage(item, settings, lang));
    setStudentSearch('');
    setSentStudentIds({});
    setCopiedMsg(false);
  };

  const handleCopyShareText = async () => {
    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedMsg(true);
      window.setTimeout(() => setCopiedMsg(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !subjectName.trim()) {
      setMessage({
        type: 'error',
        text: t(lang, 'বিষয় ও শিরোনাম আবশ্যিক।', 'Subject and title are required.'),
      });
      return;
    }
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch('/api/homework', {
        method: 'POST',
        body: JSON.stringify({
          class_name: className,
          subject_name: subjectName.trim(),
          title: title.trim(),
          description: description.trim(),
          due_date: dueDate,
        }),
      });
      setTitle('');
      setDescription('');
      setDueDate('');
      setShowForm(false);
      await loadHomework();
      setMessage({
        type: 'success',
        text: t(lang, 'হোমওয়ার্ক সফলভাবে প্রকাশ করা হয়েছে!', 'Homework posted successfully!'),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'সংরক্ষণ ব্যর্থ হয়েছে।', 'Failed to post homework.'),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    setMessage(null);
    try {
      await apiFetch(`/api/homework/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      await loadHomework();
      setMessage({
        type: 'success',
        text: t(lang, 'হোমওয়ার্ক মুছে ফেলা হয়েছে।', 'Homework deleted.'),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'মুছে ফেলা যায়নি।', 'Failed to delete homework.'),
      });
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-700 text-white flex items-center justify-center shrink-0">
            <BookMarked className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-950">
              {t(lang, 'হোমওয়ার্ক ও অ্যাসাইনমেন্ট', 'Homework & Assignments')}
            </h2>
            <p className="text-xs text-slate-500">
              {canManage
                ? t(
                    lang,
                    'শ্রেণি অনুযায়ী বাড়ির কাজ প্রকাশ করুন ও এক ক্লিকে হোয়াটসঅ্যাপে ছাত্রদের পাঠান।',
                    'Assign daily homework and share directly to students or class WhatsApp groups.'
                  )
                : t(lang, 'আপনার শ্রেণির সকল হোমওয়ার্ক ও অ্যাসাইনমেন্ট দেখুন।', 'View assigned homework and due dates for your class.')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {role !== 'student' && (
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="px-3 py-2 text-xs font-medium border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">{t(lang, 'সকল শ্রেণি', 'All Classes')}</option>
              {CLASS_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {lang === 'bn' ? CLASS_LABELS_BN[cls] || cls : cls}
                </option>
              ))}
            </select>
          )}
          {canManage && (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="px-4 py-2 text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? t(lang, 'ফর্ম বন্ধ করুন', 'Close Form') : t(lang, 'নতুন হোমওয়ার্ক', 'Add Homework')}</span>
            </button>
          )}
        </div>
      </div>

      {message && (
        <div
          className={`px-4 py-3 rounded-lg border text-xs font-medium ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {canManage && showForm && (
        <form onSubmit={handleSubmit} className="bg-white border border-blue-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-blue-950">
            {t(lang, 'নতুন হোমওয়ার্ক প্রকাশ করুন', 'Post New Homework')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'শ্রেণি', 'Class')}</span>
              <select
                value={className}
                onChange={(e) => setClassName(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {lang === 'bn' ? CLASS_LABELS_BN[cls] || cls : cls}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'বিষয়', 'Subject')}</span>
              <input
                type="text"
                list="homework-subject-list"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                required
                placeholder={t(lang, 'যেমন: বাংলা, গণিত...', 'e.g. Mathematics, English')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
              <datalist id="homework-subject-list">
                {subjects.map((sub) => (
                  <option key={sub.code} value={sub.name} />
                ))}
              </datalist>
            </label>

            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'জমার শেষ তারিখ (ঐচ্ছিক)', 'Due Date (Optional)')}</span>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
          </div>

          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            <span>{t(lang, 'শিরোনাম', 'Title')}</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              placeholder={t(lang, 'যেমন: অধ্যায় ৩ অনুশীলনী ১–৫', 'e.g. Chapter 3 Exercises 1–5')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </label>

          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            <span>{t(lang, 'বিস্তারিত নির্দেশনা', 'Instructions / Details')}</span>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t(lang, 'শিক্ষার্থীদের জন্য নির্দেশনা লিখুন...', 'Write detailed homework instructions...')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </label>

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
              className="px-5 py-2 text-xs font-bold bg-blue-700 hover:bg-blue-800 text-white rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save')}
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          {t(lang, 'লোড হচ্ছে...', 'Loading homework...')}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-400">
          {t(lang, 'এখনো কোনো হোমওয়ার্ক দেওয়া হয়নি।', 'No homework assignments posted yet.')}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {items.map((item) => {
            const groupShareUrl = `https://wa.me/?text=${encodeURIComponent(
              buildHomeworkMessage(item, settings, lang)
            )}`;
            return (
              <div
                key={item.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-300 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="px-2.5 py-0.5 rounded bg-blue-50 text-blue-800 border border-blue-200">
                        {lang === 'bn' ? CLASS_LABELS_BN[item.class_name] || item.class_name : item.class_name}
                      </span>
                      <span className="px-2.5 py-0.5 rounded bg-slate-100 text-slate-700">
                        {item.subject_name}
                      </span>
                    </div>
                    {canManage && (
                      confirmDeleteId === item.id ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleDelete(item.id)}
                            className="px-2 py-1 text-[10px] font-bold bg-red-600 text-white rounded hover:bg-red-700 cursor-pointer"
                          >
                            {t(lang, 'মুছুন', 'Delete')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 text-[10px] font-semibold border border-slate-200 rounded text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            {t(lang, 'না', 'No')}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                          title={t(lang, 'মুছে ফেলুন', 'Delete')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )
                    )}
                  </div>

                  <h3 className="text-sm font-bold text-slate-950">{item.title}</h3>
                  {item.description && (
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                      {item.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-100 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span>
                      {t(lang, 'দিয়েছেন:', 'By:')} <strong className="text-slate-700">{item.assigned_by}</strong>
                    </span>
                    {item.due_date && (
                      <span className="flex items-center gap-1 font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded">
                        <Calendar className="w-3 h-3" />
                        <span>{t(lang, 'শেষ:', 'Due:')} {item.due_date}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canManage ? (
                      <button
                        type="button"
                        onClick={() => openShareModal(item)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{t(lang, 'ছাত্রদের WhatsApp-এ পাঠান', 'Send via WhatsApp')}</span>
                      </button>
                    ) : (
                      <a
                        href={groupShareUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[11px] font-bold inline-flex items-center gap-1.5"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>{t(lang, 'WhatsApp-এ শেয়ার করুন', 'Share on WhatsApp')}</span>
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* WhatsApp Share Modal for Teachers & Admin */}
      {shareItem && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center">
                  <MessageCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-950">
                    {t(lang, 'হোমওয়ার্ক WhatsApp-এ পাঠান', 'Send Homework via WhatsApp')}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {lang === 'bn' ? CLASS_LABELS_BN[shareItem.class_name] || shareItem.class_name : shareItem.class_name} · {shareItem.subject_name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShareItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, 'বার্তা (পাঠানোর আগে চাইলে সম্পাদনা করতে পারেন)', 'Message Preview (Editable)')}
                </label>
                <textarea
                  rows={6}
                  value={shareText}
                  onChange={(e) => setShareText(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl leading-relaxed font-sans"
                />
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(shareText)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t(lang, 'ক্লাস গ্রুপ / যেকোনো নম্বরে পাঠান', 'Share to Group / Any Number')}</span>
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyShareText}
                    className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedMsg ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedMsg ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'বার্তা কপি করুন', 'Copy Message')}</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-bold text-slate-900">
                    {t(
                      lang,
                      `${CLASS_LABELS_BN[shareItem.class_name] || shareItem.class_name}-এর ছাত্রছাত্রীদের আলাদা করে পাঠান`,
                      `Send Individually to ${shareItem.class_name} Students`
                    )}{' '}
                    ({classStudents.length})
                  </h4>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={studentSearch}
                      onChange={(e) => setStudentSearch(e.target.value)}
                      placeholder={t(lang, 'নাম / রোল / নম্বর...', 'Search name, roll...')}
                      className="pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg w-48"
                    />
                  </div>
                </div>

                {classStudents.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center bg-slate-50 rounded-xl border border-slate-200">
                    {t(lang, 'এই শ্রেণিতে কোনো ছাত্রছাত্রী পাওয়া যায়নি।', 'No students found in this class.')}
                  </p>
                ) : (
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {classStudents.map((stu) => {
                      const waUrl = buildWhatsAppUrl(stu.phone || '', shareText);
                      const isSent = Boolean(sentStudentIds[stu.id]);
                      return (
                        <div
                          key={stu.id}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">
                              {stu.name}{' '}
                              <span className="text-[11px] font-mono text-slate-500">
                                ({t(lang, 'রোল', 'Roll')}: {stu.roll_no || '-'})
                              </span>
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {stu.phone || t(lang, 'মোবাইল নম্বর নেই', 'No phone number')}
                            </p>
                          </div>
                          {waUrl ? (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                setSentStudentIds((prev) => ({ ...prev, [stu.id]: true }))
                              }
                              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shrink-0 ${
                                isSent
                                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                  : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              }`}
                            >
                              {isSent ? <Check className="w-3 h-3" /> : <MessageCircle className="w-3 h-3" />}
                              <span>{isSent ? t(lang, 'পাঠানো হয়েছে', 'Opened') : t(lang, 'পাঠান', 'Send')}</span>
                            </a>
                          ) : (
                            <span className="text-[10px] font-semibold text-slate-400 shrink-0">
                              {t(lang, 'নম্বর নেই', 'No Phone')}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
