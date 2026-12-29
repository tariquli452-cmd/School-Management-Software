import { useMemo, useState } from 'react';
import { ArrowRight, CheckSquare, GraduationCap, Square, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { CLASS_LABELS_BN, CLASS_LIST, t } from '../i18n';
import type { Language, Student } from '../types';

interface PromotionModuleProps {
  students: Student[];
  lang: Language;
  onRefreshStudents: () => Promise<void> | void;
}

const TARGET_CLASSES = [...CLASS_LIST, 'Graduated'] as const;

export default function PromotionModule({ students, lang, onRefreshStudents }: PromotionModuleProps) {
  const [fromClass, setFromClass] = useState<string>(CLASS_LIST[0]);
  const [toClass, setToClass] = useState<string>(CLASS_LIST[1]);
  const [autoRenumber, setAutoRenumber] = useState(true);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [promoting, setPromoting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const classStudents = useMemo(
    () =>
      students
        .filter((s) => s.class_name === fromClass)
        .sort((a, b) => Number(a.roll_no || 0) - Number(b.roll_no || 0)),
    [students, fromClass]
  );

  const allSelected = classStudents.length > 0 && classStudents.every((s) => selectedIds.includes(s.id));

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(classStudents.map((s) => s.id));
    }
  };

  const toggleStudent = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleFromClassChange = (cls: string) => {
    setFromClass(cls);
    setSelectedIds([]);
    setMessage(null);
    const idx = CLASS_LIST.indexOf(cls as (typeof CLASS_LIST)[number]);
    if (idx >= 0 && idx < CLASS_LIST.length - 1) {
      setToClass(CLASS_LIST[idx + 1]);
    } else if (idx === CLASS_LIST.length - 1) {
      setToClass('Graduated');
    }
  };

  const handlePromote = async () => {
    if (selectedIds.length === 0) {
      setMessage({
        type: 'error',
        text: t(lang, 'প্রমোশন করার জন্য অন্তত একজন শিক্ষার্থী নির্বাচন করুন।', 'Please select at least one student to promote.'),
      });
      return;
    }
    if (fromClass === toClass) {
      setMessage({
        type: 'error',
        text: t(lang, 'বর্তমান শ্রেণি ও পরবর্তী শ্রেণি একই হতে পারে না।', 'Target class must be different from current class.'),
      });
      return;
    }
    const targetLabel =
      toClass === 'Graduated'
        ? t(lang, 'পাস আউট / প্রাক্তন', 'Graduated / Alumni')
        : lang === 'bn'
          ? CLASS_LABELS_BN[toClass] || toClass
          : toClass;
    const confirmed = window.confirm(
      t(
        lang,
        `${selectedIds.length} জন শিক্ষার্থীকে "${fromClass}" থেকে "${targetLabel}"-এ প্রমোশন করবেন?`,
        `Promote ${selectedIds.length} student(s) from ${fromClass} to ${targetLabel}?`
      )
    );
    if (!confirmed) return;

    setPromoting(true);
    setMessage(null);
    try {
      const res = await apiFetch<{ success: boolean; promoted: number; target_class: string }>('/api/students/promote', {
        method: 'POST',
        body: JSON.stringify({
          student_ids: selectedIds,
          target_class: toClass,
          auto_renumber: autoRenumber,
        }),
      });
      setSelectedIds([]);
      await onRefreshStudents();
      setMessage({
        type: 'success',
        text: t(
          lang,
          `${res.promoted} জন শিক্ষার্থী সফলভাবে ${targetLabel}-এ প্রমোশন হয়েছে!`,
          `Successfully promoted ${res.promoted} student(s) to ${targetLabel}!`
        ),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'প্রমোশন ব্যর্থ হয়েছে।', 'Promotion failed.'),
      });
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-fuchsia-700 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-950">
                {t(lang, 'শিক্ষার্থী প্রমোশন ও শ্রেণি পরিবর্তন', 'Student Promotion & Class Transfer')}
              </h2>
              <p className="text-xs text-slate-500">
                {t(
                  lang,
                  'শিক্ষাবর্ষ শেষে এক ক্লিকে নির্বাচিত শিক্ষার্থীদের পরবর্তী শ্রেণিতে বা পাস আউট তালিকায় স্থানান্তর করুন।',
                  'Bulk promote selected students to the next class or mark them as graduated at session end.'
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={promoting || selectedIds.length === 0 || fromClass === toClass}
            onClick={handlePromote}
            className="px-4 py-2.5 bg-fuchsia-700 hover:bg-fuchsia-800 text-white text-xs font-bold rounded-lg disabled:opacity-50 flex items-center gap-2 cursor-pointer"
          >
            <ArrowRight className="w-4 h-4" />
            <span>
              {promoting
                ? t(lang, 'প্রমোশন হচ্ছে...', 'Promoting...')
                : t(lang, `প্রমোশন করুন (${selectedIds.length})`, `Promote Selected (${selectedIds.length})`)}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100">
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            <span>{t(lang, 'বর্তমান শ্রেণি (From Class)', 'From Class')}</span>
            <select
              value={fromClass}
              onChange={(e) => handleFromClassChange(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {TARGET_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {cls === 'Graduated'
                    ? t(lang, 'পাস আউট / প্রাক্তন (Graduated)', 'Graduated / Alumni')
                    : lang === 'bn'
                      ? CLASS_LABELS_BN[cls] || cls
                      : cls}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            <span>{t(lang, 'পরবর্তী শ্রেণি (To Class)', 'To Class')}</span>
            <select
              value={toClass}
              onChange={(e) => setToClass(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
            >
              {TARGET_CLASSES.map((cls) => (
                <option key={cls} value={cls}>
                  {cls === 'Graduated'
                    ? t(lang, 'পাস আউট / প্রাক্তন (Graduated)', 'Graduated / Alumni')
                    : lang === 'bn'
                      ? CLASS_LABELS_BN[cls] || cls
                      : cls}
                </option>
              ))}
            </select>
          </label>

          <div className="flex items-end">
            <label className="flex items-center gap-2.5 px-3 py-2.5 w-full rounded-lg border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={autoRenumber}
                onChange={(e) => setAutoRenumber(e.target.checked)}
                disabled={toClass === 'Graduated'}
                className="w-4 h-4 accent-fuchsia-700"
              />
              <span>{t(lang, 'নতুন শ্রেণিতে রোল নম্বর অটো সাজান', 'Auto-assign new sequential roll numbers')}</span>
            </label>
          </div>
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Users className="w-4 h-4 text-fuchsia-700" />
            <span>
              {t(
                lang,
                `${fromClass} শ্রেণিতে মোট ${classStudents.length} জন শিক্ষার্থী`,
                `${classStudents.length} student(s) in ${fromClass}`
              )}
            </span>
          </div>
          {classStudents.length > 0 && (
            <button
              type="button"
              onClick={toggleAll}
              className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              {allSelected ? <CheckSquare className="w-3.5 h-3.5 text-fuchsia-700" /> : <Square className="w-3.5 h-3.5" />}
              <span>{allSelected ? t(lang, 'সব বাতিল করুন', 'Deselect All') : t(lang, 'সবাই নির্বাচন করুন', 'Select All')}</span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-semibold">
                <th className="py-3 px-4 w-12 text-center">#</th>
                <th className="py-3 px-4 w-20">{t(lang, 'রোল', 'Roll')}</th>
                <th className="py-3 px-4">{t(lang, 'আইডি', 'Student ID')}</th>
                <th className="py-3 px-4">{t(lang, 'নাম', 'Name')}</th>
                <th className="py-3 px-4">{t(lang, 'পিতার নাম', 'Father Name')}</th>
                <th className="py-3 px-4">{t(lang, 'ফোন', 'Phone')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {classStudents.map((stu) => {
                const checked = selectedIds.includes(stu.id);
                return (
                  <tr
                    key={stu.id}
                    onClick={() => toggleStudent(stu.id)}
                    className={`cursor-pointer transition-colors ${checked ? 'bg-fuchsia-50/70' : 'hover:bg-slate-50'}`}
                  >
                    <td className="py-3 px-4 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleStudent(stu.id)}
                        onClick={(e) => e.stopPropagation()}
                        className="w-4 h-4 accent-fuchsia-700"
                      />
                    </td>
                    <td className="py-3 px-4 font-mono font-bold text-slate-900">{stu.roll_no}</td>
                    <td className="py-3 px-4 font-mono text-fuchsia-700">{stu.student_code}</td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{stu.name}</td>
                    <td className="py-3 px-4 text-slate-600">{stu.father_name}</td>
                    <td className="py-3 px-4 font-mono text-slate-600">{stu.phone}</td>
                  </tr>
                );
              })}
              {classStudents.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    {t(lang, 'এই শ্রেণিতে কোনো শিক্ষার্থী নেই।', 'No students found in this class.')}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
