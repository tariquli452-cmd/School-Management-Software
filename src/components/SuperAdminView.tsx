import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  KeyRound,
  Lock,
  LogOut,
  Plus,
  Power,
  RefreshCw,
  School,
  ShieldCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, compressImageFile, setAuthToken } from '../lib/api';
import { t } from '../i18n';
import type { AuthUser, Language } from '../types';

interface SuperAdminSchoolItem {
  id: number;
  school_id: string;
  school_name: string;
  address: string;
  phone: string;
  email: string;
  logo_url: string;
  academic_session: string;
  principal_name: string;
  subscription_status: 'Active' | 'Inactive';
  subscription_plan?: 'paid' | 'trial';
  trial_started_at?: string;
  days_remaining?: number | null;
  expiry_date: string;
  is_effectively_active: boolean;
  students_count: number;
  teachers_count: number;
  fees_total: number;
  admins: Array<{ id: number; username: string; email: string; display_name: string }>;
  created_at: string;
}

interface OverviewStats {
  totalSchools: number;
  activeSchools: number;
  trialSchools?: number;
  inactiveSchools: number;
  expiredSchools: number;
  totalStudents: number;
  totalTeachers: number;
  totalFees: number;
  nextSchoolId: string;
}

interface SuperAdminViewProps {
  lang: Language;
  currentUser: AuthUser | null;
  onToggleLang: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onLogout: () => void;
  onBackToSchoolPortal: () => void;
}

const DEFAULT_CREATE_FORM = {
  school_id: '',
  school_name: '',
  address: '',
  phone: '',
  email: '',
  academic_session: `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`,
  principal_name: '',
  logo_url: '',
  subscription_status: 'Active' as 'Active' | 'Inactive',
  subscription_plan: 'paid' as 'paid' | 'trial',
  expiry_date: `${new Date().getFullYear() + 1}-12-31`,
  admin_name: '',
  admin_username: 'admin',
  admin_email: '',
  admin_password: '',
};

export default function SuperAdminView({
  lang,
  currentUser,
  onToggleLang,
  onAuthenticated,
  onLogout,
  onBackToSchoolPortal,
}: SuperAdminViewProps) {
  const isSuperAuthed = currentUser?.role === 'super_admin';

  const [statusLoaded, setStatusLoaded] = useState(false);
  const [configured, setConfigured] = useState(true);
  const [usesEnvPasscode, setUsesEnvPasscode] = useState(false);

  // Auth form state
  const [identifier, setIdentifier] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState('');

  // Dashboard state
  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [schools, setSchools] = useState<SuperAdminSchoolItem[]>([]);
  const [nextSchoolId, setNextSchoolId] = useState('SCH-002');
  const [dataLoading, setDataLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [schoolFilter, setSchoolFilter] = useState<'all' | 'trial' | 'paid' | 'inactive'>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Create School Modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createForm, setCreateForm] = useState(DEFAULT_CREATE_FORM);
  const [savingCreate, setSavingCreate] = useState(false);

  // Edit School Modal
  const [editingSchool, setEditingSchool] = useState<SuperAdminSchoolItem | null>(null);
  const [editForm, setEditForm] = useState({
    school_name: '',
    address: '',
    phone: '',
    email: '',
    academic_session: '',
    principal_name: '',
    logo_url: '',
    subscription_status: 'Active' as 'Active' | 'Inactive',
    subscription_plan: 'paid' as 'paid' | 'trial',
    expiry_date: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset Admin Password Modal
  const [resetSchool, setResetSchool] = useState<SuperAdminSchoolItem | null>(null);
  const [resetUsername, setResetUsername] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  useEffect(() => {
    fetch('/api/super-admin/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setConfigured(Boolean(data.configured));
          setUsesEnvPasscode(Boolean(data.usesEnvPasscode));
        }
      })
      .catch(() => {})
      .finally(() => setStatusLoaded(true));
  }, []);

  const loadDashboard = useCallback(async () => {
    if (!isSuperAuthed) return;
    setDataLoading(true);
    setError('');
    try {
      const [ov, list] = await Promise.all([
        apiFetch<OverviewStats>('/api/super-admin/overview'),
        apiFetch<{ schools: SuperAdminSchoolItem[]; nextSchoolId: string }>('/api/super-admin/schools'),
      ]);
      setOverview(ov);
      setSchools(list.schools || []);
      setNextSchoolId(list.nextSchoolId || ov.nextSchoolId || 'SCH-002');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load schools.');
    } finally {
      setDataLoading(false);
    }
  }, [isSuperAuthed]);

  useEffect(() => {
    if (isSuperAuthed) {
      loadDashboard();
    }
  }, [isSuperAuthed, loadDashboard]);

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (password.length < 8) {
      setAuthError(t(lang, 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।', 'Password must be at least 8 characters.'));
      return;
    }
    if (password !== confirmPassword) {
      setAuthError(t(lang, 'পাসওয়ার্ড দুটি মিলছে না।', 'Passwords do not match.'));
      return;
    }
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/super-admin/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          username: identifier.trim() || 'superadmin',
          email: setupEmail.trim(),
          displayName: displayName.trim() || 'Platform Super Admin',
          password,
        }),
      });
      setAuthToken(res.token);
      setConfigured(true);
      onAuthenticated(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (!identifier.trim() || !password) {
      setAuthError(t(lang, 'ইউজারনেম/ইমেইল ও পাসওয়ার্ড দিন।', 'Enter username/email and password.'));
      return;
    }
    setAuthLoading(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/super-admin/login', {
        method: 'POST',
        body: JSON.stringify({ identifier: identifier.trim(), password }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  };

  const openCreateModal = () => {
    setCreateForm({
      ...DEFAULT_CREATE_FORM,
      school_id: nextSchoolId,
    });
    setError('');
    setMessage('');
    setShowCreateModal(true);
  };

  const handleCreateSchool = async (e: FormEvent) => {
    e.preventDefault();
    setSavingCreate(true);
    setError('');
    setMessage('');
    try {
      await apiFetch('/api/super-admin/schools', {
        method: 'POST',
        body: JSON.stringify(createForm),
      });
      setShowCreateModal(false);
      setMessage(
        t(
          lang,
          `নতুন স্কুল "${createForm.school_name}" (${createForm.school_id}) এবং প্রথম অ্যাডমিন অ্যাকাউন্ট তৈরি হয়েছে।`,
          `Created school "${createForm.school_name}" (${createForm.school_id}) and its first admin account.`
        )
      );
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create school.');
    } finally {
      setSavingCreate(false);
    }
  };

  const handleToggleStatus = async (school: SuperAdminSchoolItem) => {
    const nextStatus = school.subscription_status === 'Active' ? 'Inactive' : 'Active';
    setTogglingId(school.school_id);
    setError('');
    setMessage('');
    try {
      await apiFetch(`/api/super-admin/schools/${encodeURIComponent(school.school_id)}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ subscription_status: nextStatus }),
      });
      setMessage(
        nextStatus === 'Active'
          ? t(lang, `${school.school_name} চালু (Active) করা হয়েছে।`, `${school.school_name} activated.`)
          : t(
              lang,
              `${school.school_name} বন্ধ (Inactive) করা হয়েছে — এই স্কুলের কেউ এখন লগইন করতে পারবে না।`,
              `${school.school_name} deactivated — logins are now blocked.`
            )
      );
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleExtendOrApprove = async (
    school: SuperAdminSchoolItem,
    action: 'approve_paid' | 'extend_trial' | 'extend_days',
    days: number
  ) => {
    setTogglingId(school.school_id);
    setError('');
    setMessage('');
    try {
      await apiFetch(`/api/super-admin/schools/${encodeURIComponent(school.school_id)}/extend`, {
        method: 'POST',
        body: JSON.stringify({ action, days }),
      });
      setMessage(
        action === 'approve_paid'
          ? t(
              lang,
              `${school.school_name} পূর্ণ অনুমোদন (Paid · +${days} দিন) দেওয়া হয়েছে।`,
              `${school.school_name} approved on Paid plan (+${days} days).`
            )
          : t(
              lang,
              `${school.school_name}-এর মেয়াদ আরও ${days} দিন বাড়ানো হয়েছে।`,
              `${school.school_name} extended by +${days} days.`
            )
      );
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to extend subscription.');
    } finally {
      setTogglingId(null);
    }
  };

  const openEditModal = (school: SuperAdminSchoolItem) => {
    setEditingSchool(school);
    setEditForm({
      school_name: school.school_name,
      address: school.address,
      phone: school.phone,
      email: school.email,
      academic_session: school.academic_session,
      principal_name: school.principal_name,
      logo_url: school.logo_url,
      subscription_status: school.subscription_status,
      subscription_plan: school.subscription_plan === 'trial' ? 'trial' : 'paid',
      expiry_date: school.expiry_date,
    });
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingSchool) return;
    setSavingEdit(true);
    setError('');
    setMessage('');
    try {
      await apiFetch(`/api/super-admin/schools/${encodeURIComponent(editingSchool.school_id)}`, {
        method: 'PUT',
        body: JSON.stringify(editForm),
      });
      setEditingSchool(null);
      setMessage(t(lang, 'স্কুলের তথ্য ও সাবস্ক্রিপশন আপডেট হয়েছে।', 'School details and subscription updated.'));
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update school.');
    } finally {
      setSavingEdit(false);
    }
  };

  const openResetModal = (school: SuperAdminSchoolItem) => {
    const firstAdmin = school.admins[0];
    setResetSchool(school);
    setResetUsername(firstAdmin?.username || 'admin');
    setResetEmail(firstAdmin?.email || '');
    setResetPassword('');
  };

  const handleResetAdminPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!resetSchool) return;
    setSavingReset(true);
    setError('');
    setMessage('');
    try {
      await apiFetch(`/api/super-admin/schools/${encodeURIComponent(resetSchool.school_id)}/reset-admin-password`, {
        method: 'POST',
        body: JSON.stringify({
          username: resetUsername.trim(),
          email: resetEmail.trim(),
          new_password: resetPassword,
        }),
      });
      setResetSchool(null);
      setMessage(
        t(
          lang,
          `${resetSchool.school_id}-এর অ্যাডমিন পাসওয়ার্ড আপডেট হয়েছে।`,
          `Admin password reset for ${resetSchool.school_id}.`
        )
      );
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reset admin password.');
    } finally {
      setSavingReset(false);
    }
  };

  const copyLink = async (key: string, path: string) => {
    try {
      const origin = window.location.origin;
      await navigator.clipboard.writeText(`${origin}${path}`);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  if (!statusLoaded) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center text-sm">
        Loading Super Admin...
      </div>
    );
  }

  if (!isSuperAuthed) {
    const showSetup = !configured && !usesEnvPasscode;
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl shadow-2xl p-7 sm:p-8">
          <div className="flex items-center justify-between gap-3 mb-6">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-indigo-600/20 border border-indigo-500/40 flex items-center justify-center text-indigo-400">
                <ShieldCheck className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-lg font-bold text-white leading-tight">
                  {t(lang, 'সুপার অ্যাডমিন প্যানেল', 'Super Admin Panel')}
                </h1>
                <p className="text-xs text-slate-400">
                  {t(lang, 'মাল্টি-স্কুল সাবস্ক্রিপশন কন্ট্রোল', 'Multi-School Subscription Control')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleLang}
              className="px-2.5 py-1 text-xs font-semibold rounded-lg border border-slate-700 text-slate-300 hover:bg-slate-800"
            >
              {lang === 'bn' ? 'EN' : 'বাংলা'}
            </button>
          </div>

          {authError && (
            <div className="mb-4 px-3.5 py-2.5 rounded-xl bg-red-950/70 border border-red-800 text-xs text-red-200">
              {authError}
            </div>
          )}

          {showSetup ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <p className="text-xs text-amber-200 bg-amber-950/50 border border-amber-800/60 rounded-xl p-3">
                {t(
                  lang,
                  'প্রথমবার সেটআপ: আপনার ব্যক্তিগত সুপার অ্যাডমিন ইউজারনেম, ইমেইল ও শক্তিশালী পাসওয়ার্ড (৮+ অক্ষর) তৈরি করুন।',
                  'First-run setup: create your platform owner Super Admin credentials (password min 8 chars).'
                )}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {t(lang, 'ইউজারনেম', 'Username')}
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="superadmin"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {t(lang, 'ইমেইল', 'Email')}
                  </label>
                  <input
                    type="email"
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    placeholder="owner@example.com"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t(lang, 'নাম', 'Display Name')}
                </label>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Platform Owner"
                  className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {t(lang, 'পাসওয়ার্ড', 'Password')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    {t(lang, 'পাসওয়ার্ড নিশ্চিত', 'Confirm')}
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                <span>{authLoading ? t(lang, 'সেভ হচ্ছে...', 'Setting up...') : t(lang, 'সুপার অ্যাডমিন তৈরি করুন', 'Create Super Admin')}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t(lang, 'ইউজারনেম বা ইমেইল', 'Username or Email')}
                </label>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="superadmin"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  {t(lang, 'পাসওয়ার্ড', 'Password')}
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl bg-slate-950 border border-slate-700 text-white focus:outline-none focus:border-indigo-500"
                />
              </div>
              <button
                type="submit"
                disabled={authLoading}
                className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{authLoading ? t(lang, 'প্রবেশ হচ্ছে...', 'Signing in...') : t(lang, 'সুপার অ্যাডমিন লগইন', 'Sign In')}</span>
              </button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-slate-800 flex justify-start">
            <button
              type="button"
              onClick={onBackToSchoolPortal}
              className="px-3.5 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যারে ফিরে যান', 'Back to School Management Software')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6FA] text-slate-900">
      {/* Top Bar */}
      <header className="bg-slate-950 text-white px-4 sm:px-6 py-3.5 sticky top-0 z-30 border-b border-slate-800">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-base font-bold leading-tight">
                {t(lang, 'সুপার অ্যাডমিন কন্ট্রোল প্যানেল', 'Super Admin Control Panel')}
              </h1>
              <p className="text-[11px] text-slate-400">
                {currentUser?.name} · {currentUser?.code}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/tutorial-demo.mp4"
              download="school-software-tutorial-demo.mp4"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-400/50 text-emerald-300 hover:bg-emerald-400/10 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t(lang, 'টিউটোরিয়াল ভিডিও', 'Demo Video')}</span>
            </a>
            <a
              href="/promo-ad.mp4"
              download="school-management-promo-ad.mp4"
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-400/50 text-amber-300 hover:bg-amber-400/10 flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t(lang, 'বিজ্ঞাপন ভিডিও', 'Ad Video')}</span>
            </a>
            <button
              type="button"
              onClick={loadDashboard}
              disabled={dataLoading}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-700 text-slate-200 hover:bg-slate-800 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
              <span>{t(lang, 'রিফ্রেশ', 'Refresh')}</span>
            </button>
            <button
              type="button"
              onClick={onToggleLang}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-700 text-slate-200 hover:bg-slate-800 cursor-pointer"
            >
              {lang === 'bn' ? 'English' : 'বাংলা'}
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-red-600/90 hover:bg-red-600 text-white flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t(lang, 'লগআউট', 'Logout')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
        {message && (
          <div className="px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs font-medium text-emerald-800 flex items-center justify-between">
            <span>{message}</span>
            <button type="button" onClick={() => setMessage('')} className="text-emerald-700 hover:text-emerald-950">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {error && (
          <div className="px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-xs font-medium text-red-700 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="text-red-600 hover:text-red-900">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500">{t(lang, 'মোট স্কুল', 'Total Schools')}</span>
              <Building2 className="w-4 h-4 text-indigo-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-950 tabular-nums">{overview?.totalSchools ?? 0}</p>
          </div>
          <div className="bg-white border border-emerald-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-700">{t(lang, 'চালু (Active)', 'Active Schools')}</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-emerald-700 tabular-nums">{overview?.activeSchools ?? 0}</p>
          </div>
          <div className="bg-white border border-amber-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-amber-700">{t(lang, 'ফ্রি ট্রায়াল', 'Free Trial')}</span>
              <Clock className="w-4 h-4 text-amber-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-amber-700 tabular-nums">{overview?.trialSchools ?? 0}</p>
          </div>
          <div className="bg-white border border-rose-200 rounded-xl p-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-rose-700">
                {t(lang, 'বন্ধ / মেয়াদোত্তীর্ণ', 'Inactive / Expired')}
              </span>
              <XCircle className="w-4 h-4 text-rose-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-rose-700 tabular-nums">
              {(overview?.inactiveSchools ?? 0) + (overview?.expiredSchools ?? 0)}
            </p>
          </div>
          <div className="bg-white border border-sky-200 rounded-xl p-4 col-span-2 lg:col-span-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-sky-700">{t(lang, 'মোট শিক্ষার্থী', 'Total Students')}</span>
              <Users className="w-4 h-4 text-sky-600" />
            </div>
            <p className="mt-2 text-2xl font-bold text-slate-950 tabular-nums">{overview?.totalStudents ?? 0}</p>
          </div>
        </div>

        {/* Action Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-950">
              {t(lang, 'নিবন্ধিত স্কুলসমূহ', 'Registered Schools')}
            </h2>
            <p className="text-xs text-slate-500">
              {t(
                lang,
                'ফ্রি ট্রায়াল স্কুলগুলো দেখুন, মেয়াদ বাড়ান, এক ক্লিকে পূর্ণ অনুমোদন দিন বা বন্ধ/চালু করুন।',
                'Review free-trial schools, extend validity, approve paid plans, or toggle school access.'
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-sm cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t(lang, 'নতুন স্কুল ও অ্যাডমিন তৈরি', 'Add New School & Admin')}</span>
          </button>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'all', label: t(lang, 'সব স্কুল', 'All Schools') },
              { id: 'trial', label: t(lang, 'ফ্রি ট্রায়াল', 'Free Trial') },
              { id: 'paid', label: t(lang, 'পেইড (Active)', 'Paid Active') },
              { id: 'inactive', label: t(lang, 'বন্ধ / মেয়াদোত্তীর্ণ', 'Inactive / Expired') },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setSchoolFilter(f.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                schoolFilter === f.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Schools List */}
        <div className="grid grid-cols-1 gap-4">
          {schools
            .filter((school) => {
              const todayStr = new Date().toISOString().slice(0, 10);
              const isExp =
                school.subscription_status === 'Active' &&
                Boolean(school.expiry_date) &&
                school.expiry_date < todayStr;
              if (schoolFilter === 'trial') return school.subscription_plan === 'trial';
              if (schoolFilter === 'paid')
                return school.subscription_plan !== 'trial' && school.subscription_status === 'Active' && !isExp;
              if (schoolFilter === 'inactive') return school.subscription_status !== 'Active' || isExp;
              return true;
            })
            .map((school) => {
            const firstAdmin = school.admins[0];
            const isTrial = school.subscription_plan === 'trial';
            const isExpired =
              school.subscription_status === 'Active' &&
              Boolean(school.expiry_date) &&
              school.expiry_date < new Date().toISOString().slice(0, 10);
            const loginPath = `/?school=${encodeURIComponent(school.school_id)}`;
            const admPath = `/?admission=online&school=${encodeURIComponent(school.school_id)}`;

            return (
              <div
                key={school.school_id}
                className={`bg-white rounded-2xl border p-4 sm:p-5 transition-colors ${
                  !school.is_effectively_active
                    ? 'border-rose-300 bg-rose-50/30'
                    : isTrial
                    ? 'border-amber-300 bg-amber-50/20'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* School Identity */}
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div className="w-12 h-12 rounded-xl border border-slate-200 bg-slate-50 p-1 flex items-center justify-center shrink-0 overflow-hidden">
                      {school.logo_url ? (
                        <img
                          src={school.logo_url}
                          alt={school.school_name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <School className="w-6 h-6 text-slate-500" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-[11px] font-bold">
                          {school.school_id}
                        </span>
                        <h3 className="text-base font-bold text-slate-950 truncate">
                          {school.school_name || t(lang, '(নাম দেওয়া হয়নি)', '(Unnamed School)')}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                            school.subscription_status !== 'Active'
                              ? 'bg-rose-100 text-rose-700'
                              : isExpired
                              ? 'bg-rose-100 text-rose-700'
                              : isTrial
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-700'
                          }`}
                        >
                          {school.subscription_status !== 'Active'
                            ? t(lang, 'বন্ধ (Inactive)', 'Inactive')
                            : isExpired
                            ? isTrial
                              ? t(lang, 'ট্রায়াল শেষ', 'Trial Expired')
                              : t(lang, 'মেয়াদোত্তীর্ণ', 'Expired')
                            : isTrial
                            ? t(
                                lang,
                                `ফ্রি ট্রায়াল · ${Math.max(0, school.days_remaining ?? 0)} দিন বাকি`,
                                `Free Trial · ${Math.max(0, school.days_remaining ?? 0)}d left`
                              )
                            : t(lang, 'চালু (Paid)', 'Active (Paid)')}
                        </span>
                      </div>

                      <p className="text-xs text-slate-600 mt-1 truncate">{school.address || '-'}</p>

                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
                        <span className="flex items-center gap-1 tabular-nums">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {t(lang, 'মেয়াদ:', 'Expiry:')} <strong>{school.expiry_date || t(lang, 'সীমাহীন', 'Unlimited')}</strong>
                        </span>
                        <span className="tabular-nums">
                          {t(lang, 'ছাত্র:', 'Students:')} <strong>{school.students_count}</strong>
                        </span>
                        <span className="tabular-nums">
                          {t(lang, 'টিচার:', 'Teachers:')} <strong>{school.teachers_count}</strong>
                        </span>
                        <span className="tabular-nums">
                          {t(lang, 'আদায়:', 'Fees:')} <strong>₹{school.fees_total.toLocaleString('en-IN')}</strong>
                        </span>
                        <span>
                          {t(lang, 'অ্যাডমিন:', 'Admin:')}{' '}
                          <strong className="font-mono">{firstAdmin ? firstAdmin.email || firstAdmin.username : '-'}</strong>
                        </span>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyLink(`login-${school.school_id}`, loginPath)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                        >
                          {copiedKey === `login-${school.school_id}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{t(lang, 'লগইন লিংক কপি', 'Copy Login Link')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => copyLink(`adm-${school.school_id}`, admPath)}
                          className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                        >
                          {copiedKey === `adm-${school.school_id}` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>{t(lang, 'অনলাইন ভর্তি লিংক কপি', 'Copy Admission Link')}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(isTrial || isExpired || school.subscription_status !== 'Active') && (
                      <>
                        <button
                          type="button"
                          disabled={togglingId === school.school_id}
                          onClick={() => handleExtendOrApprove(school, 'approve_paid', 365)}
                          className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t(lang, 'পূর্ণ অনুমোদন (+১ বছর)', 'Approve Paid (+1 Yr)')}</span>
                        </button>
                        <button
                          type="button"
                          disabled={togglingId === school.school_id}
                          onClick={() => handleExtendOrApprove(school, 'extend_trial', 15)}
                          className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer disabled:opacity-50"
                        >
                          {t(lang, '+১৫ দিন ট্রায়াল', '+15d Trial')}
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={togglingId === school.school_id}
                      onClick={() => handleToggleStatus(school)}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50 ${
                        school.subscription_status === 'Active'
                          ? 'bg-rose-600 hover:bg-rose-700 text-white'
                          : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>
                        {school.subscription_status === 'Active'
                          ? t(lang, 'বন্ধ করুন', 'Deactivate')
                          : t(lang, 'চালু করুন', 'Activate')}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditModal(school)}
                      className="px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      <span>{t(lang, 'সম্পাদনা', 'Edit')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openResetModal(school)}
                      className="px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-900 flex items-center gap-1.5 cursor-pointer"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>{t(lang, 'অ্যাডমিন পাসওয়ার্ড', 'Reset Password')}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Back Button */}
        <div className="pt-5 border-t border-slate-200 flex justify-start">
          <button
            type="button"
            onClick={onBackToSchoolPortal}
            className="px-6 py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white flex items-center gap-2.5 text-sm font-bold shadow-md hover:shadow-lg transition-all cursor-pointer"
          >
            <ArrowLeft className="w-4.5 h-4.5" />
            <span>{t(lang, 'ফিরে যান (Back)', 'Back')}</span>
          </button>
        </div>
      </main>

      {/* Create School Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-950">
                {t(lang, 'নতুন স্কুল ও প্রথম অ্যাডমিন তৈরি', 'Create New School & First Admin')}
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSchool} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">School ID *</label>
                  <input
                    type="text"
                    required
                    value={createForm.school_id}
                    onChange={(e) => setCreateForm({ ...createForm, school_id: e.target.value.toUpperCase() })}
                    placeholder="SCH-002"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'স্কুলের নাম *', 'School Name *')}
                  </label>
                  <input
                    type="text"
                    required
                    value={createForm.school_name}
                    onChange={(e) => setCreateForm({ ...createForm, school_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'ঠিকানা', 'Address')}</label>
                  <input
                    type="text"
                    value={createForm.address}
                    onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'ফোন নম্বর', 'Phone')}</label>
                  <input
                    type="text"
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'শিক্ষাবর্ষ', 'Session')}</label>
                  <input
                    type="text"
                    value={createForm.academic_session}
                    onChange={(e) => setCreateForm({ ...createForm, academic_session: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'প্ল্যান', 'Plan Type')}
                  </label>
                  <select
                    value={createForm.subscription_plan}
                    onChange={(e) => {
                      const nextPlan = e.target.value as 'paid' | 'trial';
                      const nextExpiry =
                        nextPlan === 'trial'
                          ? new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
                          : `${new Date().getFullYear() + 1}-12-31`;
                      setCreateForm({ ...createForm, subscription_plan: nextPlan, expiry_date: nextExpiry });
                    }}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="paid">{t(lang, 'পেইড (Paid)', 'Paid')}</option>
                    <option value="trial">{t(lang, '১৫ দিন ফ্রি ট্রায়াল', '15-Day Free Trial')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'সাবস্ক্রিপশন স্ট্যাটাস', 'Subscription Status')}
                  </label>
                  <select
                    value={createForm.subscription_status}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, subscription_status: e.target.value as 'Active' | 'Inactive' })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'মেয়াদ উত্তীর্ণের তারিখ', 'Expiry Date')}
                  </label>
                  <input
                    type="date"
                    value={createForm.expiry_date}
                    onChange={(e) => setCreateForm({ ...createForm, expiry_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'স্কুল লোগো (ঐচ্ছিক)', 'School Logo (Optional)')}
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const dataUrl = await compressImageFile(file, 260);
                      setCreateForm((prev) => ({ ...prev, logo_url: dataUrl }));
                    } catch {
                      setError('Invalid logo image.');
                    }
                  }}
                  className="text-xs"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 space-y-3">
                <p className="text-xs font-bold text-indigo-700 uppercase tracking-wide">
                  {t(lang, 'প্রথম স্কুল অ্যাডমিন অ্যাকাউন্ট', 'First School Admin Account')}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'অ্যাডমিনের নাম', 'Admin Name')}
                    </label>
                    <input
                      type="text"
                      value={createForm.admin_name}
                      onChange={(e) => setCreateForm({ ...createForm, admin_name: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'ইউজারনেম *', 'Admin Username *')}
                    </label>
                    <input
                      type="text"
                      required
                      value={createForm.admin_username}
                      onChange={(e) => setCreateForm({ ...createForm, admin_username: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'অ্যাডমিন ইমেইল', 'Admin Email')}
                    </label>
                    <input
                      type="email"
                      value={createForm.admin_email}
                      onChange={(e) => setCreateForm({ ...createForm, admin_email: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'পাসওয়ার্ড (৬+ অক্ষর) *', 'Password (6+ chars) *')}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={createForm.admin_password}
                      onChange={(e) => setCreateForm({ ...createForm, admin_password: e.target.value })}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingCreate}
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingCreate ? t(lang, 'তৈরি হচ্ছে...', 'Creating...') : t(lang, 'সেভ করুন', 'Save School')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit School Modal */}
      {editingSchool && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-950">
                {t(lang, `স্কুল আপডেট (${editingSchool.school_id})`, `Edit School (${editingSchool.school_id})`)}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSchool(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'স্কুলের নাম *', 'School Name *')}</label>
                <input
                  type="text"
                  required
                  value={editForm.school_name}
                  onChange={(e) => setEditForm({ ...editForm, school_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'ঠিকানা', 'Address')}</label>
                  <input
                    type="text"
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'ফোন', 'Phone')}</label>
                  <input
                    type="text"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'প্ল্যান', 'Plan Type')}
                  </label>
                  <select
                    value={editForm.subscription_plan}
                    onChange={(e) =>
                      setEditForm({ ...editForm, subscription_plan: e.target.value as 'paid' | 'trial' })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="paid">{t(lang, 'পেইড (Paid)', 'Paid')}</option>
                    <option value="trial">{t(lang, 'ফ্রি ট্রায়াল', 'Free Trial')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'সাবস্ক্রিপশন স্ট্যাটাস', 'Subscription Status')}
                  </label>
                  <select
                    value={editForm.subscription_status}
                    onChange={(e) =>
                      setEditForm({ ...editForm, subscription_status: e.target.value as 'Active' | 'Inactive' })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="Active">Active</option>
                    <option value="Inactive">Inactive</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'মেয়াদ উত্তীর্ণের তারিখ', 'Expiry Date')}
                  </label>
                  <input
                    type="date"
                    value={editForm.expiry_date}
                    onChange={(e) => setEditForm({ ...editForm, expiry_date: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingSchool(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save Changes')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Admin Password Modal */}
      {resetSchool && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-bold text-slate-950">
                {t(lang, `অ্যাডমিন পাসওয়ার্ড রিসেট (${resetSchool.school_id})`, `Reset Admin Password (${resetSchool.school_id})`)}
              </h3>
              <button
                type="button"
                onClick={() => setResetSchool(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleResetAdminPassword} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'নতুন পাসওয়ার্ড (৬+ অক্ষর) *', 'New Password (6+ chars) *')}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setResetSchool(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingReset}
                  className="px-5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingReset ? t(lang, 'আপডেট হচ্ছে...', 'Updating...') : t(lang, 'পাসওয়ার্ড পরিবর্তন', 'Reset Password')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
