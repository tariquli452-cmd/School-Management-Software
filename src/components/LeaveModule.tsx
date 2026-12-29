import { useCallback, useEffect, useState } from 'react';
import { CalendarOff, Check, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { t } from '../i18n';
import type { Language, LeaveRequest, LeaveStatus, UserRole } from '../types';

interface LeaveModuleProps {
  role: UserRole;
  lang: Language;
}

const LEAVE_TYPES = ['Sick', 'Personal', 'Family Emergency', 'Casual', 'Other'];

export default function LeaveModule({ role, lang }: LeaveModuleProps) {
  const isAdmin = role === 'admin';
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveStatus>('all');
  const [showForm, setShowForm] = useState(!isAdmin);

  const [leaveType, setLeaveType] = useState('Sick');
  const [fromDate, setFromDate] = useState(new Date().toISOString().slice(0, 10));
  const [toDate, setToDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState('');
  const [adminNotes, setAdminNotes] = useState<Record<number, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadLeaves = useCallback(async () => {
    setLoading(true);
    try {
      const qs = isAdmin && statusFilter !== 'all' ? `?status=${statusFilter}` : '';
      const rows = await apiFetch<LeaveRequest[]>(`/api/leaves${qs}`);
      setRequests(Array.isArray(rows) ? rows : []);
    } catch {
      setRequests([]);
    } finally {
      setLoading(false);
    }
  }, [isAdmin, statusFilter]);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  const handleApply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setMessage({ type: 'error', text: t(lang, 'ছুটির কারণ লিখুন।', 'Please enter a reason for leave.') });
      return;
    }
    setSubmitting(true);
    setMessage(null);
    try {
      await apiFetch('/api/leaves', {
        method: 'POST',
        body: JSON.stringify({
          leave_type: leaveType,
          from_date: fromDate,
          to_date: toDate,
          reason: reason.trim(),
        }),
      });
      setReason('');
      await loadLeaves();
      setMessage({
        type: 'success',
        text: t(lang, 'ছুটির আবেদন সফলভাবে জমা হয়েছে!', 'Leave request submitted successfully!'),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'আবেদন জমা ব্যর্থ হয়েছে।', 'Failed to submit leave request.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReview = async (id: number, status: LeaveStatus) => {
    setMessage(null);
    try {
      await apiFetch(`/api/leaves/${id}/review`, {
        method: 'PUT',
        body: JSON.stringify({ status, admin_note: adminNotes[id] || '' }),
      });
      await loadLeaves();
      setMessage({
        type: 'success',
        text:
          status === 'approved'
            ? t(lang, 'ছুটির আবেদন অনুমোদন করা হয়েছে।', 'Leave request approved.')
            : t(lang, 'ছুটির আবেদন বাতিল করা হয়েছে।', 'Leave request rejected.'),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'আপডেট ব্যর্থ হয়েছে।', 'Failed to update leave status.'),
      });
    }
  };

  const handleDelete = async (id: number) => {
    if (!window.confirm(t(lang, 'এই ছুটির আবেদনটি মুছে ফেলবেন?', 'Delete this leave request?'))) return;
    setMessage(null);
    try {
      await apiFetch(`/api/leaves/${id}`, { method: 'DELETE' });
      await loadLeaves();
      setMessage({ type: 'success', text: t(lang, 'আবেদন মুছে ফেলা হয়েছে।', 'Leave request deleted.') });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'মুছে ফেলা যায়নি।', 'Failed to delete leave request.'),
      });
    }
  };

  const statusBadge = (status: LeaveStatus) => {
    if (status === 'approved') {
      return (
        <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
          {t(lang, 'অনুমোদিত', 'Approved')}
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
          {t(lang, 'বাতিল', 'Rejected')}
        </span>
      );
    }
    return (
      <span className="px-2.5 py-0.5 rounded text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
        {t(lang, 'অপেক্ষমাণ', 'Pending')}
      </span>
    );
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-600 text-white flex items-center justify-center shrink-0">
            <CalendarOff className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-slate-950">
              {t(lang, 'ছুটি ব্যবস্থাপনা', 'Leave Management')}
            </h2>
            <p className="text-xs text-slate-500">
              {isAdmin
                ? t(lang, 'শিক্ষক ও শিক্ষার্থীদের ছুটির আবেদন অনুমোদন বা বাতিল করুন।', 'Review, approve, or reject leave requests from teachers and students.')
                : t(lang, 'অনলাইনে ছুটির আবেদন করুন এবং আবেদনের অবস্থা দেখুন।', 'Submit leave applications and track approval status.')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin ? (
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md capitalize cursor-pointer ${
                    statusFilter === st ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {st === 'all'
                    ? t(lang, 'সব', 'All')
                    : st === 'pending'
                      ? t(lang, 'অপেক্ষমাণ', 'Pending')
                      : st === 'approved'
                        ? t(lang, 'অনুমোদিত', 'Approved')
                        : t(lang, 'বাতিল', 'Rejected')}
                </button>
              ))}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="px-4 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{showForm ? t(lang, 'ফর্ম লুকান', 'Hide Form') : t(lang, 'নতুন ছুটির আবেদন', 'Apply Leave')}</span>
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

      {!isAdmin && showForm && (
        <form onSubmit={handleApply} className="bg-white border border-amber-200 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-amber-950">
            {t(lang, 'ছুটির আবেদন ফর্ম', 'Apply for Leave')}
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'ছুটির ধরন', 'Leave Type')}</span>
              <select
                value={leaveType}
                onChange={(e) => setLeaveType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {LEAVE_TYPES.map((lt) => (
                  <option key={lt} value={lt}>
                    {lt}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'শুরুর তারিখ', 'From Date')}</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
            <label className="space-y-1 text-xs font-semibold text-slate-700">
              <span>{t(lang, 'শেষ তারিখ', 'To Date')}</span>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                onChange={(e) => setToDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </label>
          </div>
          <label className="block space-y-1 text-xs font-semibold text-slate-700">
            <span>{t(lang, 'ছুটির কারণ', 'Reason')}</span>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              required
              placeholder={t(lang, 'সংক্ষেপে ছুটির কারণ লিখুন...', 'Briefly describe the reason for leave...')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </label>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white rounded-lg disabled:opacity-50 cursor-pointer"
            >
              {submitting ? t(lang, 'জমা হচ্ছে...', 'Submitting...') : t(lang, 'সাবমিট করুন', 'Submit')}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <p className="p-10 text-center text-xs text-slate-500">{t(lang, 'লোড হচ্ছে...', 'Loading...')}</p>
        ) : requests.length === 0 ? (
          <p className="p-10 text-center text-xs text-slate-400">
            {t(lang, 'কোনো ছুটির আবেদন পাওয়া যায়নি।', 'No leave requests found.')}
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {requests.map((req) => (
              <div key={req.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-950">{req.applicant_name}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono uppercase">
                      {req.applicant_role} · {req.applicant_code}
                    </span>
                    {req.class_name && (
                      <span className="text-xs text-slate-500">{req.class_name}</span>
                    )}
                    {statusBadge(req.status)}
                  </div>

                  <p className="text-xs text-slate-600">
                    <strong className="text-slate-800">{req.leave_type}</strong> ·{' '}
                    <span className="font-mono">{req.from_date}</span> → <span className="font-mono">{req.to_date}</span>
                  </p>
                  <p className="text-xs text-slate-700 leading-relaxed">{req.reason}</p>
                  {req.admin_note && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded inline-block">
                      {t(lang, 'মন্তব্য:', 'Admin note:')} {req.admin_note}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {isAdmin && req.status === 'pending' && (
                    <>
                      <input
                        type="text"
                        value={adminNotes[req.id] || ''}
                        onChange={(e) => setAdminNotes((prev) => ({ ...prev, [req.id]: e.target.value }))}
                        placeholder={t(lang, 'মন্তব্য (ঐচ্ছিক)', 'Remark (optional)')}
                        className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg w-44"
                      />
                      <button
                        type="button"
                        onClick={() => handleReview(req.id, 'approved')}
                        className="px-3 py-1.5 text-xs font-bold bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t(lang, 'অনুমোদন', 'Approve')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleReview(req.id, 'rejected')}
                        className="px-3 py-1.5 text-xs font-bold bg-red-700 hover:bg-red-800 text-white rounded-lg flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{t(lang, 'বাতিল', 'Reject')}</span>
                      </button>
                    </>
                  )}
                  {(isAdmin || req.status === 'pending') && (
                    <button
                      type="button"
                      onClick={() => handleDelete(req.id)}
                      className="p-2 rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                      title={t(lang, 'মুছে ফেলুন', 'Delete')}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
