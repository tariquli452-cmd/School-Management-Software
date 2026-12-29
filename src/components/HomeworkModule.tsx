import { useCallback, useEffect, useState } from 'react';
import { BookMarked, Calendar, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CLASS_LABELS_BN, CLASS_LIST, t } from '../i18n';
import type { HomeworkItem, Language, Subject, UserRole } from '../types';

interface HomeworkModuleProps {
  subjects: Subject[];
  role: UserRole;
  defaultClass?: string;
  lang: Language;
}

export default function HomeworkModule({ subjects, role, defaultClass, lang }: HomeworkModuleProps) {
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
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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
    if (!window.confirm(t(lang, 'এই হোমওয়ার্কটি মুছে ফেলবেন?', 'Delete this homework assignment?'))) return;
    setMessage(null);
    try {
      await apiFetch(`/api/homework/${id}`, { method: 'DELETE' });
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
                ? t(lang, 'শ্রেণি অনুযায়ী বাড়ির কাজ ও জমার তারিখ প্রকাশ করুন।', 'Assign daily homework and track submission deadlines by class.')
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
          {items.map((item) => (
            <div key={item.id} className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-300 transition-colors">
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
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 cursor-pointer"
                      title={t(lang, 'মুছে ফেলুন', 'Delete')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <h3 className="text-sm font-bold text-slate-950">{item.title}</h3>
                {item.description && (
                  <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line">
                    {item.description}
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
