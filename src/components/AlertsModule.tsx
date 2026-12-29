import { useEffect, useState } from 'react';
import { BellRing, Check, Copy, MessageCircle, Send, Smartphone } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { t } from '../i18n';
import type { AlertsCenterData, Language, SchoolSettings } from '../types';

interface AlertsModuleProps {
  settings: SchoolSettings;
  lang: Language;
}

function normalizePhoneForWhatsApp(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

function normalizePhoneForSms(raw: string): string {
  return String(raw || '').replace(/[^\d+]/g, '');
}

export default function AlertsModule({ settings, lang }: AlertsModuleProps) {
  const [tab, setTab] = useState<'absent' | 'fees' | 'notice'>('absent');
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [data, setData] = useState<AlertsCenterData | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [selectedNoticeId, setSelectedNoticeId] = useState<string>('');
  const [customNoticeText, setCustomNoticeText] = useState<string>('');
  const [noticeClassFilter, setNoticeClassFilter] = useState<string>('ALL');

  const schoolLabel = settings.school_name || t(lang, 'বিদ্যালয়', 'School');

  const loadData = async (targetDate = date) => {
    setLoading(true);
    try {
      const res = await apiFetch<AlertsCenterData>(`/api/alerts/data?date=${encodeURIComponent(targetDate)}`);
      setData(res);
      if (res.recentNotices.length > 0 && !selectedNoticeId) {
        const first = res.recentNotices[0];
        setSelectedNoticeId(String(first.id));
        setCustomNoticeText(`${schoolLabel}\nনোটিশ (${first.notice_date}): ${first.title}\n${first.body}`);
      }
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(date);
  }, [date]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 2000);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  const buildAbsentMsg = (s: AlertsCenterData['absentStudents'][number]) =>
    `${schoolLabel}: সম্মানিত অভিভাবক, আপনার সন্তান ${s.name} (শ্রেণি: ${s.class_name}${s.section ? `-${s.section}` : ''}, রোল: ${s.roll_no}) আজ (${date}) বিদ্যালয়ে অনুপস্থিত। অনুগ্রহ করে যোগাযোগ করুন।`;

  const buildDueMsg = (s: AlertsCenterData['dueStudents'][number]) =>
    `${schoolLabel}: সম্মানিত অভিভাবক, আপনার সন্তান ${s.name} (শ্রেণি: ${s.class_name}${s.section ? `-${s.section}` : ''}, রোল: ${s.roll_no})-এর বকেয়া ফি ₹${Number(s.fee_due).toLocaleString('en-IN')}${s.fee_due_note ? ` (${s.fee_due_note})` : ''}। অনুগ্রহ করে দ্রুত পরিশোধ করুন।`;

  const noticeRecipients = (data?.allStudentsWithPhone || []).filter(
    (s) => noticeClassFilter === 'ALL' || s.class_name === noticeClassFilter
  );

  const uniqueClasses = Array.from(new Set((data?.allStudentsWithPhone || []).map((s) => s.class_name)));

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <BellRing className="w-5 h-5 text-green-600" />
          <div>
            <h2 className="text-base font-bold text-slate-950">
              {t(lang, 'WhatsApp ও SMS অ্যালার্ট সেন্টার', 'WhatsApp & SMS Alerts Center')}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                lang,
                'অনুপস্থিত ছাত্র, বকেয়া ফি ও নোটিশ এক ক্লিকে সরাসরি WhatsApp বা SMS অ্যাপে পাঠান।',
                'Send real WhatsApp or SMS messages for absences, fee dues, and notices directly to guardians.'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
          />
          <button
            type="button"
            onClick={() => loadData(date)}
            className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800"
          >
            {t(lang, 'রিফ্রেশ', 'Refresh')}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('absent')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg border transition ${
            tab === 'absent'
              ? 'bg-red-600 text-white border-red-600'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {t(lang, 'আজ অনুপস্থিত', 'Absent Today')} ({data?.absentStudents.length || 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('fees')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg border transition ${
            tab === 'fees'
              ? 'bg-amber-600 text-white border-amber-600'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {t(lang, 'বকেয়া ফি তাগাদা', 'Fee Dues Reminder')} ({data?.dueStudents.length || 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('notice')}
          className={`px-4 py-2 text-xs font-semibold rounded-lg border transition ${
            tab === 'notice'
              ? 'bg-green-600 text-white border-green-600'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          {t(lang, 'নোটিশ ব্রডকাস্ট', 'Notice Broadcast')}
        </button>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
          {t(lang, 'তথ্য লোড হচ্ছে...', 'Loading alerts data...')}
        </div>
      ) : tab === 'absent' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {(data?.absentStudents || []).length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {t(lang, `${date} তারিখে কোনো অনুপস্থিত ছাত্রের তথ্য নেই।`, `No absent students recorded on ${date}.`)}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data!.absentStudents.map((s) => {
                const msg = buildAbsentMsg(s);
                const waPhone = normalizePhoneForWhatsApp(s.phone);
                const smsPhone = normalizePhoneForSms(s.phone);
                const copyKey = `abs-${s.id}`;
                return (
                  <div key={s.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-950">{s.name}</span>
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-red-50 border border-red-200 text-red-700 rounded">
                          {s.class_name}{s.section ? `-${s.section}` : ''} · Roll {s.roll_no}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {t(lang, 'অভিভাবক:', 'Guardian:')} {s.father_name} · {t(lang, 'ফোন:', 'Phone:')} {s.phone || t(lang, 'নেই', 'N/A')}
                      </div>
                      <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 max-w-2xl">
                        {msg}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 text-xs font-semibold bg-green-600 text-white rounded-lg hover:bg-green-700 inline-flex items-center gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      {smsPhone && (
                        <a
                          href={`sms:${smsPhone}?body=${encodeURIComponent(msg)}`}
                          className="px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 inline-flex items-center gap-1.5"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>SMS</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => copyText(copyKey, msg)}
                        className="px-3 py-2 text-xs font-semibold border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        {copiedKey === copyKey ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === copyKey ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কপি', 'Copy')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : tab === 'fees' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {(data?.dueStudents || []).length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {t(lang, 'কোনো ছাত্রের বকেয়া ফি নেই।', 'No pending fee dues found.')}
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data!.dueStudents.map((s) => {
                const msg = buildDueMsg(s);
                const waPhone = normalizePhoneForWhatsApp(s.phone);
                const smsPhone = normalizePhoneForSms(s.phone);
                const copyKey = `due-${s.id}`;
                return (
                  <div key={s.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-950">{s.name}</span>
                        <span className="px-2 py-0.5 text-[11px] font-semibold bg-amber-50 border border-amber-200 text-amber-800 rounded">
                          ₹{Number(s.fee_due).toLocaleString('en-IN')} {t(lang, 'বকেয়া', 'Due')}
                        </span>
                        <span className="text-xs text-slate-500">
                          {s.class_name}{s.section ? `-${s.section}` : ''} · Roll {s.roll_no}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500">
                        {t(lang, 'অভিভাবক:', 'Guardian:')} {s.father_name} · {t(lang, 'ফোন:', 'Phone:')} {s.phone || t(lang, 'নেই', 'N/A')}
                      </div>
                      <div className="text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 max-w-2xl">
                        {msg}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {waPhone && (
                        <a
                          href={`https://wa.me/${waPhone}?text=${encodeURIComponent(msg)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-3 py-2 text-xs font-semibold bg-green-600 text-white rounded-lg hover:bg-green-700 inline-flex items-center gap-1.5"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </a>
                      )}
                      {smsPhone && (
                        <a
                          href={`sms:${smsPhone}?body=${encodeURIComponent(msg)}`}
                          className="px-3 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 inline-flex items-center gap-1.5"
                        >
                          <Smartphone className="w-3.5 h-3.5" />
                          <span>SMS</span>
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => copyText(copyKey, msg)}
                        className="px-3 py-2 text-xs font-semibold border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        {copiedKey === copyKey ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === copyKey ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কপি', 'Copy')}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
              <Send className="w-4 h-4 text-green-600" />
              <span>{t(lang, 'নোটিশ মেসেজ প্রস্তুত করুন', 'Compose Notice Message')}</span>
            </h3>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'প্রকাশিত নোটিশ থেকে নির্বাচন করুন', 'Pick From Published Notices')}
              </label>
              <select
                value={selectedNoticeId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedNoticeId(id);
                  const found = (data?.recentNotices || []).find((n) => String(n.id) === id);
                  if (found) {
                    setCustomNoticeText(`${schoolLabel}\nনোটিশ (${found.notice_date}): ${found.title}\n${found.body}`);
                  }
                }}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="">{t(lang, '-- কাস্টম মেসেজ লিখুন --', '-- Custom Message --')}</option>
                {(data?.recentNotices || []).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.notice_date} — {n.title}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {t(lang, 'মেসেজ টেক্সট', 'Message Text')}
              </label>
              <textarea
                rows={5}
                value={customNoticeText}
                onChange={(e) => setCustomNoticeText(e.target.value)}
                placeholder={t(lang, 'এখানে মেসেজ লিখুন...', 'Write your message here...')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText('notice-msg', customNoticeText)}
                disabled={!customNoticeText.trim()}
                className="px-3 py-2 text-xs font-semibold border border-slate-200 bg-slate-50 rounded-lg hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {copiedKey === 'notice-msg' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'notice-msg' ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'মেসেজ কপি করুন', 'Copy Message')}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  copyText(
                    'all-phones',
                    noticeRecipients.map((s) => normalizePhoneForSms(s.phone)).filter(Boolean).join(', ')
                  )
                }
                disabled={noticeRecipients.length === 0}
                className="px-3 py-2 text-xs font-semibold border border-slate-200 bg-slate-50 rounded-lg hover:bg-slate-100 disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {copiedKey === 'all-phones' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'all-phones' ? t(lang, 'নম্বর কপি হয়েছে', 'Numbers Copied') : t(lang, 'সব ফোন নম্বর কপি করুন', 'Copy All Numbers')}</span>
              </button>
            </div>
          </div>

          <div className="xl:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-bold text-slate-900">
                {t(lang, 'প্রাপক তালিকা', 'Recipients')} ({noticeRecipients.length})
              </span>
              <select
                value={noticeClassFilter}
                onChange={(e) => setNoticeClassFilter(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">{t(lang, 'সকল শ্রেণি', 'All Classes')}</option>
                {uniqueClasses.map((cls) => (
                  <option key={cls} value={cls}>{cls}</option>
                ))}
              </select>
            </div>
            <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
              {noticeRecipients.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  {t(lang, 'ফোন নম্বরসহ কোনো ছাত্র পাওয়া যায়নি।', 'No students with phone numbers found.')}
                </div>
              ) : (
                noticeRecipients.map((s) => {
                  const waPhone = normalizePhoneForWhatsApp(s.phone);
                  const smsPhone = normalizePhoneForSms(s.phone);
                  return (
                    <div key={s.id} className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/70">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{s.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {s.class_name}{s.section ? `-${s.section}` : ''} · Roll {s.roll_no} · {s.phone}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {waPhone && (
                          <a
                            href={`https://wa.me/${waPhone}?text=${encodeURIComponent(customNoticeText)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-green-600 text-white rounded hover:bg-green-700"
                          >
                            WhatsApp
                          </a>
                        )}
                        {smsPhone && (
                          <a
                            href={`sms:${smsPhone}?body=${encodeURIComponent(customNoticeText)}`}
                            className="px-2.5 py-1.5 text-[11px] font-semibold bg-blue-600 text-white rounded hover:bg-blue-700"
                          >
                            SMS
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
