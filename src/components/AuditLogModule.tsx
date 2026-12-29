import { useCallback, useEffect, useState } from 'react';
import { Download, History, RefreshCw, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportRowsToExcel } from '../lib/excel';
import { t } from '../i18n';
import type { AuditLogRecord, Language } from '../types';

interface AuditLogModuleProps {
  lang: Language;
}

const ACTION_BADGE: Record<string, string> = {
  CREATE: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  UPDATE: 'bg-blue-100 text-blue-800 border-blue-200',
  DELETE: 'bg-red-100 text-red-800 border-red-200',
};

const MODULE_OPTIONS = [
  'all',
  'students',
  'teachers',
  'marks',
  'fees',
  'payroll',
  'accounts',
  'attendance',
  'holidays',
  'exam-rooms',
  'admit-schedule',
  'notices',
  'settings',
  'leaves',
  'homework',
  'cloud',
  'database',
  'admin',
];

export default function AuditLogModule({ lang }: AuditLogModuleProps) {
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [moduleFilter, setModuleFilter] = useState('all');
  const [actionFilter, setActionFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (moduleFilter !== 'all') qs.set('module', moduleFilter);
      if (actionFilter !== 'ALL') qs.set('action', actionFilter);
      if (search.trim()) qs.set('q', search.trim());
      qs.set('limit', '250');
      const rows = await apiFetch<AuditLogRecord[]>(`/api/audit-logs?${qs.toString()}`);
      setLogs(rows);
    } catch (err) {
      setError(err instanceof Error ? err.message : t(lang, 'হিস্ট্রি লোড করা যায়নি', 'Failed to load audit logs'));
    } finally {
      setLoading(false);
    }
  }, [moduleFilter, actionFilter, search, lang]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleExport = () => {
    const rows = logs.map((l) => ({
      Timestamp: l.created_at,
      Actor: l.actor_name,
      Role: l.actor_role,
      Code: l.actor_code,
      Action: l.action,
      Module: l.module,
      Target: l.target_label,
      Details: l.details,
    }));
    exportRowsToExcel(rows, `Activity_History_${new Date().toISOString().slice(0, 10)}.xlsx`, 'AuditLogs');
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-950 flex items-center gap-2">
            <History className="w-4 h-4 text-slate-800" />
            {t(lang, 'অ্যাক্টিভিটি হিস্ট্রি (Audit Log)', 'Activity History (Audit Log)')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {t(
              lang,
              'কে কখন কোন স্টুডেন্ট, মার্কস, ফি বা সেটিংস পরিবর্তন করেছেন তার সম্পূর্ণ হিসাব।',
              'Track every create, update, and delete performed by admins and teachers.'
            )}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadLogs()}
            className="px-3 py-1.5 text-xs font-semibold border border-slate-300 rounded-lg hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t(lang, 'রিফ্রেশ', 'Refresh')}</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={logs.length === 0}
            className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-4 gap-3">
        <div className="sm:col-span-2 relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t(lang, 'নাম, আইডি বা বিবরণ খুঁজুন...', 'Search actor, target, or details...')}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-lg"
          />
        </div>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          {MODULE_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m === 'all' ? t(lang, 'সব মডিউল', 'All Modules') : m}
            </option>
          ))}
        </select>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
        >
          <option value="ALL">{t(lang, 'সব অ্যাকশন', 'All Actions')}</option>
          <option value="CREATE">CREATE</option>
          <option value="UPDATE">UPDATE</option>
          <option value="DELETE">DELETE</option>
        </select>
      </div>

      {error && (
        <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="py-12 text-center text-xs text-slate-500">{t(lang, 'লোড হচ্ছে...', 'Loading...')}</div>
        ) : logs.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">
            {t(lang, 'এখনো কোনো কার্যক্রমের রেকর্ড নেই।', 'No activity logs recorded yet.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                  <th className="py-2.5 px-3 font-semibold">{t(lang, 'সময়', 'Time')}</th>
                  <th className="py-2.5 px-3 font-semibold">{t(lang, 'ব্যবহারকারী', 'User')}</th>
                  <th className="py-2.5 px-3 font-semibold">{t(lang, 'অ্যাকশন', 'Action')}</th>
                  <th className="py-2.5 px-3 font-semibold">{t(lang, 'মডিউল', 'Module')}</th>
                  <th className="py-2.5 px-3 font-semibold">{t(lang, 'বিষয় / বিবরণ', 'Target & Details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((row) => {
                  const badge = ACTION_BADGE[row.action] || 'bg-slate-100 text-slate-700 border-slate-200';
                  const formattedTime = row.created_at
                    ? new Date(row.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '—';
                  return (
                    <tr key={row.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600">
                        {formattedTime}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{row.actor_name || '—'}</div>
                        <div className="text-[10px] text-slate-500 uppercase font-mono">
                          {row.actor_role} · {row.actor_code}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold ${badge}`}>
                          {row.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700">{row.module}</td>
                      <td className="py-2.5 px-3">
                        <div className="font-semibold text-slate-900">{row.target_label || '—'}</div>
                        {row.details && <div className="text-[11px] text-slate-500 truncate max-w-md">{row.details}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
