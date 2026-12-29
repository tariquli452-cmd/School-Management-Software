import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Layers, Plus, Trash2, UserCheck, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CLASS_LABELS_BN, CLASS_LIST, t } from '../i18n';
import type { ClassSection, Language, Student, Teacher, UserRole } from '../types';

interface ClassSectionModuleProps {
  students: Student[];
  teachers: Teacher[];
  role?: UserRole;
  lang: Language;
}

const SECTION_PRESETS = ['A', 'B', 'C', 'D', 'E'];

export default function ClassSectionModule({
  students,
  teachers,
  role = 'admin',
  lang,
}: ClassSectionModuleProps) {
  const isAdmin = role === 'admin';
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [className, setClassName] = useState<string>('Class 9');
  const [sectionName, setSectionName] = useState<string>('A');
  const [classTeacherId, setClassTeacherId] = useState<string>('');
  const [roomNo, setRoomNo] = useState<string>('');
  const [filterClass, setFilterClass] = useState<string>('ALL');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSections = async () => {
    setLoading(true);
    try {
      const rows = await apiFetch<ClassSection[]>('/api/class-sections');
      setSections(rows);
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to load sections' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSections();
  }, []);

  const classStudentSummary = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of students) {
      map.set(s.class_name, (map.get(s.class_name) || 0) + 1);
    }
    return map;
  }, [students]);

  const filteredSections = useMemo(() => {
    if (filterClass === 'ALL') return sections;
    return sections.filter((sec) => sec.class_name === filterClass);
  }, [sections, filterClass]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanSection = sectionName.trim().toUpperCase().slice(0, 10) || 'A';
    setSaving(true);
    setMessage(null);
    try {
      await apiFetch<ClassSection>('/api/class-sections', {
        method: 'POST',
        body: JSON.stringify({
          class_name: className,
          section_name: cleanSection,
          class_teacher_id: classTeacherId ? Number(classTeacherId) : null,
          room_no: roomNo.trim(),
        }),
      });
      setMessage({
        type: 'success',
        text: t(
          lang,
          `${className} - Section ${cleanSection} সফলভাবে সেভ হয়েছে।`,
          `${className} - Section ${cleanSection} saved successfully.`
        ),
      });
      setRoomNo('');
      await loadSections();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Save failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/class-sections/${id}`, { method: 'DELETE' });
      setSections((prev) => prev.filter((item) => item.id !== id));
      setMessage({
        type: 'success',
        text: t(lang, 'সেকশন মুছে ফেলা হয়েছে।', 'Section removed.'),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  };

  const handleEdit = (item: ClassSection) => {
    setClassName(item.class_name);
    setSectionName(item.section_name);
    setClassTeacherId(item.class_teacher_id ? String(item.class_teacher_id) : '');
    setRoomNo(item.room_no || '');
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Layers className="w-5 h-5 text-sky-600" />
          <div>
            <h2 className="text-base font-bold text-slate-950">
              {t(lang, 'ক্লাস ও সেকশন ম্যানেজমেন্ট (Nursery – Class 12)', 'Class & Section Management (Nursery – Class 12)')}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                lang,
                'প্রতিটি ক্লাসে A/B/C সেকশন, রুম নম্বর ও ক্লাস টিচার নির্ধারণ করুন।',
                'Configure sections (A/B/C), room numbers, and assign class teachers for every class.'
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs font-semibold text-slate-700 bg-sky-50 border border-sky-200 px-3 py-2 rounded-lg">
          <Users className="w-4 h-4 text-sky-600" />
          <span>
            {t(lang, 'মোট ক্লাস:', 'Classes:')} {CLASS_LIST.length} · {t(lang, 'সেকশন:', 'Sections:')} {sections.length}
          </span>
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

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {isAdmin && (
          <form onSubmit={handleSave} className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-950 border-b border-slate-100 pb-2.5 flex items-center gap-2">
              <Plus className="w-4 h-4 text-sky-600" />
              <span>{t(lang, 'সেকশন ও ক্লাস টিচার যোগ / আপডেট', 'Add or Update Section')}</span>
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'শ্রেণি (Class) *', 'Class *')}
              </label>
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
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'সেকশন (A / B / C) *', 'Section *')}
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {SECTION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setSectionName(preset)}
                    className={`px-2.5 py-1 text-xs font-semibold rounded-md border ${
                      sectionName.toUpperCase() === preset
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                type="text"
                value={sectionName}
                onChange={(e) => setSectionName(e.target.value.toUpperCase())}
                maxLength={10}
                required
                placeholder="A"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg uppercase"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'ক্লাস টিচার (ঐচ্ছিক)', 'Class Teacher (Optional)')}
              </label>
              <select
                value={classTeacherId}
                onChange={(e) => setClassTeacherId(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{t(lang, '-- নির্ধারণ করা হয়নি --', '-- Unassigned --')}</option>
                {teachers.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.name} ({tr.teacher_code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'রুম নম্বর (ঐচ্ছিক)', 'Room No (Optional)')}
              </label>
              <input
                type="text"
                value={roomNo}
                onChange={(e) => setRoomNo(e.target.value)}
                placeholder={t(lang, 'যেমন: Room 101', 'e.g. Room 101')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full py-2.5 text-sm font-semibold bg-sky-600 text-white rounded-lg hover:bg-sky-700 disabled:opacity-50"
            >
              {saving ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save')}
            </button>
          </form>
        )}

        <div className={`${isAdmin ? 'xl:col-span-8' : 'xl:col-span-12'} space-y-4`}>
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-bold text-slate-950">
              {t(lang, 'সেকশন তালিকা', 'Configured Sections')}
            </h3>
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">{t(lang, 'সকল শ্রেণি', 'All Classes')}</option>
              {CLASS_LIST.map((cls) => (
                <option key={cls} value={cls}>
                  {cls} ({classStudentSummary.get(cls) || 0})
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">{t(lang, 'শ্রেণি', 'Class')}</th>
                    <th className="text-center px-3 py-3 font-semibold">{t(lang, 'সেকশন', 'Section')}</th>
                    <th className="text-left px-3 py-3 font-semibold">{t(lang, 'ক্লাস টিচার', 'Class Teacher')}</th>
                    <th className="text-center px-3 py-3 font-semibold">{t(lang, 'রুম', 'Room')}</th>
                    <th className="text-center px-3 py-3 font-semibold">{t(lang, 'ছাত্র সংখ্যা', 'Students')}</th>
                    {isAdmin && <th className="text-right px-4 py-3 font-semibold">{t(lang, 'অ্যাকশন', 'Action')}</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                        {t(lang, 'লোড হচ্ছে...', 'Loading...')}
                      </td>
                    </tr>
                  ) : filteredSections.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 6 : 5} className="px-4 py-8 text-center text-slate-500">
                        {t(
                          lang,
                          'এখনও কোনো সেকশন যুক্ত করা হয়নি। বাম দিকের ফর্ম থেকে সেকশন ও ক্লাস টিচার সেভ করুন।',
                          'No sections configured yet. Use the form to add sections and assign class teachers.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredSections.map((sec) => (
                      <tr key={sec.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {lang === 'bn' ? CLASS_LABELS_BN[sec.class_name] || sec.class_name : sec.class_name}
                        </td>
                        <td className="px-3 py-3 text-center">
                          <span className="inline-flex px-2.5 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-800 font-bold">
                            {sec.section_name}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-slate-700">
                          {sec.class_teacher_name ? (
                            <span className="inline-flex items-center gap-1.5">
                              <UserCheck className="w-3.5 h-3.5 text-emerald-600" />
                              <span className="font-medium">{sec.class_teacher_name}</span>
                            </span>
                          ) : (
                            <span className="text-slate-400">{t(lang, 'নির্ধারিত নয়', 'Unassigned')}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-center text-slate-600">{sec.room_no || '—'}</td>
                        <td className="px-3 py-3 text-center font-bold text-slate-900">{sec.student_count ?? 0}</td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => handleEdit(sec)}
                              className="px-2.5 py-1 text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-800 rounded"
                            >
                              {t(lang, 'এডিট', 'Edit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(sec.id)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded inline-flex align-middle"
                              title={t(lang, 'মুছে ফেলুন', 'Delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* All Classes Quick Overview */}
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <h4 className="text-xs font-bold text-slate-700 mb-3 uppercase tracking-wide">
              {t(lang, 'সকল ক্লাসের ছাত্র সংখ্যা (Nursery – Class 12)', 'Students Across All Classes (Nursery – Class 12)')}
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {CLASS_LIST.map((cls) => {
                const count = classStudentSummary.get(cls) || 0;
                return (
                  <button
                    key={cls}
                    type="button"
                    onClick={() => {
                      setFilterClass(filterClass === cls ? 'ALL' : cls);
                      if (isAdmin) setClassName(cls);
                    }}
                    className={`p-2.5 rounded-lg border text-left transition ${
                      filterClass === cls
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-slate-50 border-slate-200 hover:border-sky-400 text-slate-800'
                    }`}
                  >
                    <div className="text-[11px] font-semibold truncate">{cls}</div>
                    <div className={`text-sm font-bold ${filterClass === cls ? 'text-white' : 'text-sky-700'}`}>
                      {count}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
