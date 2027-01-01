import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CalendarMinus,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  KeyRound,
  Lock,
  LogOut,
  MessageCircle,
  MessageSquare,
  Phone,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  School,
  ShieldCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch, compressImageFile, setAuthToken } from '../lib/api';
import { t } from '../i18n';
import type {
  AuthUser,
  Language,
  SubscriptionBillingConfig,
  SubscriptionPaymentRequest,
} from '../types';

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
  subscription_fee?: number;
  billing_cycle?: 'monthly' | 'half_yearly' | 'yearly';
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
  subscription_fee: 0,
  billing_cycle: 'yearly' as 'monthly' | 'half_yearly' | 'yearly',
  expiry_date: `${new Date().getFullYear() + 1}-12-31`,
  admin_name: '',
  admin_username: 'admin',
  admin_email: '',
  admin_password: '',
};

function normalizePhoneDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

function getSafeTelUrl(raw: string): string {
  const digits = normalizePhoneDigits(raw);
  if (digits.length < 6 || digits.length > 15) return '';
  const hasPlus = String(raw || '').trim().startsWith('+');
  return `tel:${hasPlus ? '+' : ''}${digits}`;
}

function getSafeSmsUrl(raw: string, message: string): string {
  const digits = normalizePhoneDigits(raw);
  if (digits.length < 6 || digits.length > 15) return '';
  return `sms:${digits}?body=${encodeURIComponent(message)}`;
}

function getSafeWhatsAppUrl(raw: string, message: string): string {
  let digits = normalizePhoneDigits(raw);
  if (digits.length < 6 || digits.length > 15) return '';
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith('01')) {
    digits = `880${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

function shiftDateDays(baseDateStr: string, deltaDays: number): string {
  const todayStr = new Date().toISOString().slice(0, 10);
  const validBase =
    /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr) &&
    !Number.isNaN(new Date(`${baseDateStr}T00:00:00Z`).getTime())
      ? baseDateStr
      : todayStr;
  return new Date(new Date(`${validBase}T00:00:00Z`).getTime() + deltaDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
}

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
  const [envUsernameSet, setEnvUsernameSet] = useState(false);
  const [hasDbAccount, setHasDbAccount] = useState(true);
  const [syncBlocked, setSyncBlocked] = useState(false);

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
    subscription_fee: 0,
    billing_cycle: 'yearly' as 'monthly' | 'half_yearly' | 'yearly',
    expiry_date: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Reset Admin Password Modal
  const [resetSchool, setResetSchool] = useState<SuperAdminSchoolItem | null>(null);
  const [resetUsername, setResetUsername] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [savingReset, setSavingReset] = useState(false);

  // Adjust / Reduce Validity Modal
  const [validitySchool, setValiditySchool] = useState<SuperAdminSchoolItem | null>(null);
  const [validityMode, setValidityMode] = useState<'reduce' | 'extend' | 'exact'>('reduce');
  const [validityDays, setValidityDays] = useState('15');
  const [validityDate, setValidityDate] = useState('');
  const [savingValidity, setSavingValidity] = useState(false);

  // Platform Owner Contact Settings Modal
  const [showOwnerSettings, setShowOwnerSettings] = useState(false);
  const [ownerForm, setOwnerForm] = useState({
    name: '',
    phone: '',
    whatsapp: '',
    email: '',
    note: '',
  });
  const [savingOwner, setSavingOwner] = useState(false);

  // Global Subscription Billing & QR Settings + Payment Requests
  const [showBillingModal, setShowBillingModal] = useState(false);
  const [billingForm, setBillingForm] = useState<SubscriptionBillingConfig>({
    currency: 'INR',
    monthly_fee: 0,
    half_yearly_fee: 0,
    yearly_fee: 0,
    upi_id: '',
    upi_payee_name: '',
    qr_image_url: '',
    payment_note: '',
  });
  const [savingBilling, setSavingBilling] = useState(false);
  const [showPaymentsModal, setShowPaymentsModal] = useState(false);
  const [paymentRequests, setPaymentRequests] = useState<SubscriptionPaymentRequest[]>([]);
  const [pendingPaymentsCount, setPendingPaymentsCount] = useState(0);
  const [approvedPaymentsTotal, setApprovedPaymentsTotal] = useState(0);
  const [reviewingPaymentId, setReviewingPaymentId] = useState<number | null>(null);
  const [reviewNoteById, setReviewNoteById] = useState<Record<number, string>>({});

  useEffect(() => {
    fetch('/api/super-admin/status', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) {
          setConfigured(Boolean(data.configured));
          setUsesEnvPasscode(Boolean(data.usesEnvPasscode));
          setEnvUsernameSet(Boolean(data.envUsernameSet));
          setHasDbAccount(data.hasDbAccount !== false);
          setSyncBlocked(Boolean(data.syncBlocked));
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
      const [ov, list, contact, payRes] = await Promise.all([
        apiFetch<OverviewStats>('/api/super-admin/overview'),
        apiFetch<{ schools: SuperAdminSchoolItem[]; nextSchoolId: string }>('/api/super-admin/schools'),
        fetch('/api/public/owner-contact', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        apiFetch<{
          payments: SubscriptionPaymentRequest[];
          pendingCount: number;
          approvedTotal: number;
          billing: SubscriptionBillingConfig;
        }>('/api/super-admin/subscription-payments').catch(() => null),
      ]);
      setOverview(ov);
      setSchools(list.schools || []);
      setNextSchoolId(list.nextSchoolId || ov.nextSchoolId || 'SCH-002');
      if (contact && typeof contact === 'object') {
        setOwnerForm({
          name: String(contact.name || ''),
          phone: String(contact.phone || ''),
          whatsapp: String(contact.whatsapp || ''),
          email: String(contact.email || ''),
          note: String(contact.note || ''),
        });
      }
      if (payRes) {
        setPaymentRequests(payRes.payments || []);
        setPendingPaymentsCount(payRes.pendingCount || 0);
        setApprovedPaymentsTotal(payRes.approvedTotal || 0);
        if (payRes.billing) setBillingForm(payRes.billing);
      }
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
      subscription_fee: Number(school.subscription_fee) || 0,
      billing_cycle:
        school.billing_cycle === 'monthly' || school.billing_cycle === 'half_yearly'
          ? school.billing_cycle
          : 'yearly',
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

  const openValidityModal = (school: SuperAdminSchoolItem) => {
    const todayStr = new Date().toISOString().slice(0, 10);
    setValiditySchool(school);
    setValidityMode('reduce');
    setValidityDays('15');
    setValidityDate(school.expiry_date || todayStr);
  };

  const handleSaveValidity = async (e: FormEvent) => {
    e.preventDefault();
    if (!validitySchool) return;
    setSavingValidity(true);
    setError('');
    setMessage('');
    try {
      const daysNum = Math.min(3650, Math.max(1, Math.round(Number(validityDays) || 0)));
      const payload =
        validityMode === 'exact'
          ? { action: 'set_expiry', expiry_date: validityDate }
          : validityMode === 'reduce'
          ? { action: 'reduce_days', days: daysNum }
          : { action: 'extend_days', days: daysNum };

      const updated = await apiFetch<{ expiry_date?: string }>(
        `/api/super-admin/schools/${encodeURIComponent(validitySchool.school_id)}/extend`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      const nextExp = updated?.expiry_date || validityDate;
      setValiditySchool(null);
      setMessage(
        validityMode === 'reduce'
          ? t(
              lang,
              `${validitySchool.school_name}-এর মেয়াদ ${daysNum} দিন কমানো হয়েছে (নতুন মেয়াদ: ${nextExp})।`,
              `Reduced ${validitySchool.school_name} validity by ${daysNum} days (New expiry: ${nextExp}).`
            )
          : validityMode === 'extend'
          ? t(
              lang,
              `${validitySchool.school_name}-এর মেয়াদ ${daysNum} দিন বাড়ানো হয়েছে (নতুন মেয়াদ: ${nextExp})।`,
              `Extended ${validitySchool.school_name} validity by ${daysNum} days (New expiry: ${nextExp}).`
            )
          : t(
              lang,
              `${validitySchool.school_name}-এর নতুন মেয়াদ সেট করা হয়েছে: ${nextExp}।`,
              `Updated ${validitySchool.school_name} expiry date to ${nextExp}.`
            )
      );
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to adjust validity.');
    } finally {
      setSavingValidity(false);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const copyLink = async (key: string, path: string) => {
    await copyText(key, `${window.location.origin}${path}`);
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
              {syncBlocked && (
                <div className="px-3.5 py-2.5 rounded-xl bg-amber-950/60 border border-amber-700/70 text-xs text-amber-200 leading-relaxed">
                  {t(
                    lang,
                    'ডাটাবেস সাময়িকভাবে কানেক্ট হচ্ছে না। আপনার DATABASE_URL (Supabase Session Pooler) যাচাই করে সার্ভার রিস্টার্ট করুন।',
                    'Database is temporarily unreachable. Verify DATABASE_URL (Supabase Session Pooler) and restart the server.'
                  )}
                </div>
              )}
              {!syncBlocked && usesEnvPasscode && !hasDbAccount && (
                <div className="px-3.5 py-2.5 rounded-xl bg-indigo-950/60 border border-indigo-700/70 text-xs text-indigo-100 leading-relaxed">
                  {envUsernameSet
                    ? t(
                        lang,
                        'সার্ভারে এনভায়রনমেন্ট লগইন চালু আছে। আপনার সেট করা SUPER_ADMIN_USERNAME ও SUPER_ADMIN_PASSWORD (বা SUPER_ADMIN_PASSCODE) দিয়ে লগইন করুন।',
                        'Environment login mode is active. Sign in with your configured SUPER_ADMIN_USERNAME and SUPER_ADMIN_PASSWORD (or SUPER_ADMIN_PASSCODE).'
                      )
                    : t(
                        lang,
                        'সার্ভারে এনভায়রনমেন্ট লগইন চালু আছে। Username ঘরে "superadmin" এবং Password ঘরে হুবহু SUPER_ADMIN_PASSCODE বা SUPER_ADMIN_PASSWORD-এর মান দিন।',
                        'Environment login mode is active. Use Username "superadmin" and the exact SUPER_ADMIN_PASSCODE or SUPER_ADMIN_PASSWORD value from your environment secrets.'
                      )}
                </div>
              )}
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
            <button
              type="button"
              onClick={() => setShowBillingModal(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-400/60 text-emerald-200 hover:bg-emerald-400/10 flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{t(lang, 'ফি ও QR সেটিংস', 'Pricing & QR')}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPaymentsModal(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-amber-400/60 text-amber-200 hover:bg-amber-400/10 flex items-center gap-1.5 cursor-pointer relative"
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>{t(lang, 'পেমেন্ট রিকোয়েস্ট', 'Payments')}</span>
              {pendingPaymentsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-extrabold leading-none">
                  {pendingPaymentsCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowOwnerSettings(true)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-sky-400/50 text-sky-200 hover:bg-sky-400/10 flex items-center gap-1.5 cursor-pointer"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>{t(lang, 'ওনার কন্টাক্ট নম্বর', 'Owner Contact')}</span>
            </button>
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
                        <span className="tabular-nums text-emerald-800">
                          {t(lang, 'সাবস্ক্রিপশন ফি:', 'Plan Fee:')}{' '}
                          <strong>
                            {Number(school.subscription_fee) > 0
                              ? `${billingForm.currency === 'BDT' ? '৳' : '₹'}${Number(school.subscription_fee).toLocaleString('en-IN')}`
                              : t(lang, 'ডিফল্ট', 'Default')}
                            {' / '}
                            {school.billing_cycle === 'monthly'
                              ? t(lang, 'মাস', 'mo')
                              : school.billing_cycle === 'half_yearly'
                              ? t(lang, '৬ মাস', '6m')
                              : t(lang, 'বছর', 'yr')}
                          </strong>
                        </span>
                        <span>
                          {t(lang, 'অ্যাডমিন:', 'Admin:')}{' '}
                          <strong className="font-mono">{firstAdmin ? firstAdmin.email || firstAdmin.username : '-'}</strong>
                        </span>
                        <span className="flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5 text-slate-400" />
                          {t(lang, 'ওনার:', 'Owner:')}{' '}
                          <strong>
                            {school.principal_name || firstAdmin?.display_name || '-'}
                          </strong>
                          {school.phone ? (
                            <span className="font-mono font-bold text-slate-900 ml-1">{school.phone}</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditModal(school)}
                              className="ml-1 text-indigo-600 hover:underline font-semibold cursor-pointer"
                            >
                              {t(lang, '(মোবাইল যোগ করুন)', '(Add phone)')}
                            </button>
                          )}
                        </span>
                      </div>

                      {(() => {
                        const contactMsg = t(
                          lang,
                          `আসসালামু আলাইকুম / নমস্কার, "${school.school_name || school.school_id}" স্কুলের সফটওয়্যার সাবস্ক্রিপশন (মেয়াদ: ${school.expiry_date || 'সীমাহীন'}) সম্পর্কে যোগাযোগ করছি।`,
                          `Hello, reaching out regarding "${school.school_name || school.school_id}" subscription (Expiry: ${school.expiry_date || 'Unlimited'}).`
                        );
                        const telUrl = getSafeTelUrl(school.phone);
                        const waUrl = getSafeWhatsAppUrl(school.phone, contactMsg);
                        const smsUrl = getSafeSmsUrl(school.phone, contactMsg);
                        return (
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            {telUrl && (
                              <a
                                href={telUrl}
                                className="px-2.5 py-1 rounded-md border border-sky-200 bg-sky-50 hover:bg-sky-100 text-[11px] font-semibold text-sky-800 flex items-center gap-1"
                              >
                                <Phone className="w-3 h-3" />
                                <span>{t(lang, 'কল করুন', 'Call')}</span>
                              </a>
                            )}
                            {waUrl && (
                              <a
                                href={waUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-[11px] font-semibold text-emerald-800 flex items-center gap-1"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>WhatsApp</span>
                              </a>
                            )}
                            {smsUrl && (
                              <a
                                href={smsUrl}
                                className="px-2.5 py-1 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-800 flex items-center gap-1"
                              >
                                <MessageSquare className="w-3 h-3" />
                                <span>SMS</span>
                              </a>
                            )}
                            {school.phone && (
                              <button
                                type="button"
                                onClick={() => copyText(`phone-${school.school_id}`, school.phone)}
                                className="px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1 cursor-pointer"
                              >
                                {copiedKey === `phone-${school.school_id}` ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>{t(lang, 'নম্বর কপি', 'Copy Phone')}</span>
                              </button>
                            )}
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
                        );
                      })()}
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
                      disabled={togglingId === school.school_id}
                      onClick={() => openValidityModal(school)}
                      className="px-3 py-2 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-xs font-semibold text-indigo-900 flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CalendarMinus className="w-3.5 h-3.5" />
                      <span>{t(lang, 'মেয়াদ কমান/বাড়ান', 'Adjust Validity')}</span>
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

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'ওনার / প্রধান শিক্ষকের নাম', 'Owner / Principal Name')}
                  </label>
                  <input
                    type="text"
                    value={createForm.principal_name}
                    onChange={(e) => setCreateForm({ ...createForm, principal_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'ওনার / স্কুলের মোবাইল', 'Owner / School Mobile')}
                  </label>
                  <input
                    type="tel"
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                    placeholder="01XXXXXXXXX / +91..."
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'ঠিকানা', 'Address')}</label>
                  <input
                    type="text"
                    value={createForm.address}
                    onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })}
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

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(
                      lang,
                      `নির্ধারিত সাবস্ক্রিপশন ফি (${billingForm.currency === 'BDT' ? '৳' : '₹'})`,
                      `Fixed Subscription Fee (${billingForm.currency === 'BDT' ? '৳' : '₹'})`
                    )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={createForm.subscription_fee}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, subscription_fee: Number(e.target.value) || 0 })
                    }
                    placeholder="0 = Default plan fee"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'বিলিং সাইকেল', 'Billing Cycle')}
                  </label>
                  <select
                    value={createForm.billing_cycle}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        billing_cycle: e.target.value as 'monthly' | 'half_yearly' | 'yearly',
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="monthly">{t(lang, 'মাসিক (৩০ দিন)', 'Monthly (30d)')}</option>
                    <option value="half_yearly">{t(lang, '৬ মাস (১৮০ দিন)', 'Half-Yearly (180d)')}</option>
                    <option value="yearly">{t(lang, 'বার্ষিক (৩৬৫ দিন)', 'Yearly (365d)')}</option>
                  </select>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'ওনার / প্রধান শিক্ষকের নাম', 'Owner / Principal Name')}
                  </label>
                  <input
                    type="text"
                    value={editForm.principal_name}
                    onChange={(e) => setEditForm({ ...editForm, principal_name: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'ওনার / স্কুলের মোবাইল নম্বর', 'Owner / School Mobile')}
                  </label>
                  <input
                    type="tel"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    placeholder="01XXXXXXXXX / +91..."
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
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
                  <label className="block text-xs font-semibold text-slate-700 mb-1">{t(lang, 'ইমেইল', 'Email')}</label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(
                      lang,
                      `এই স্কুলের নির্ধারিত ফি (${billingForm.currency === 'BDT' ? '৳' : '₹'})`,
                      `School Fixed Fee (${billingForm.currency === 'BDT' ? '৳' : '₹'})`
                    )}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={editForm.subscription_fee}
                    onChange={(e) =>
                      setEditForm({ ...editForm, subscription_fee: Number(e.target.value) || 0 })
                    }
                    placeholder="0 = Use global plan price"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'বিলিং সাইকেল', 'Billing Cycle')}
                  </label>
                  <select
                    value={editForm.billing_cycle}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        billing_cycle: e.target.value as 'monthly' | 'half_yearly' | 'yearly',
                      })
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="monthly">{t(lang, 'মাসিক (৩০ দিন)', 'Monthly (30d)')}</option>
                    <option value="half_yearly">{t(lang, '৬ মাস (১৮০ দিন)', 'Half-Yearly (180d)')}</option>
                    <option value="yearly">{t(lang, 'বার্ষিক (৩৬৫ দিন)', 'Yearly (365d)')}</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 mr-1">
                  {t(lang, 'দ্রুত মেয়াদ পরিবর্তন:', 'Quick Adjust:')}
                </span>
                {[
                  { label: t(lang, '-১ বছর', '-1 Yr'), days: -365, reduce: true },
                  { label: t(lang, '-৩০ দিন', '-30d'), days: -30, reduce: true },
                  { label: t(lang, '-১৫ দিন', '-15d'), days: -15, reduce: true },
                  { label: t(lang, '+১৫ দিন', '+15d'), days: 15, reduce: false },
                  { label: t(lang, '+৩০ দিন', '+30d'), days: 30, reduce: false },
                  { label: t(lang, '+১ বছর', '+1 Yr'), days: 365, reduce: false },
                ].map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() =>
                      setEditForm((prev) => ({
                        ...prev,
                        expiry_date: shiftDateDays(prev.expiry_date, chip.days),
                      }))
                    }
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                      chip.reduce
                        ? 'border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    setEditForm((prev) => ({
                      ...prev,
                      expiry_date: new Date().toISOString().slice(0, 10),
                    }))
                  }
                  className="px-2 py-1 rounded-md text-[11px] font-semibold border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  {t(lang, 'আজকের তারিখ', 'Today')}
                </button>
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

      {/* Adjust / Reduce Validity Modal */}
      {validitySchool && (() => {
        const todayStr = new Date().toISOString().slice(0, 10);
        const daysNum = Math.min(3650, Math.max(1, Math.round(Number(validityDays) || 0)));
        const currentExp = validitySchool.expiry_date || '';
        const previewDate =
          validityMode === 'exact'
            ? validityDate
            : validityMode === 'reduce'
            ? shiftDateDays(currentExp || todayStr, -daysNum)
            : shiftDateDays(currentExp && currentExp >= todayStr ? currentExp : todayStr, daysNum);
        const willExpire = Boolean(previewDate) && previewDate < todayStr;

        return (
          <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6 shadow-2xl">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h3 className="text-base font-bold text-slate-950">
                    {t(lang, 'মেয়াদ কমান / পরিবর্তন করুন', 'Adjust School Validity')}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {validitySchool.school_name} ({validitySchool.school_id})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setValiditySchool(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSaveValidity} className="space-y-4">
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  {(
                    [
                      { id: 'reduce', label: t(lang, 'মেয়াদ কমান (-)', 'Reduce (-)') },
                      { id: 'extend', label: t(lang, 'মেয়াদ বাড়ান (+)', 'Extend (+)') },
                      { id: 'exact', label: t(lang, 'তারিখ দিন', 'Exact Date') },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setValidityMode(tab.id)}
                      className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                        validityMode === tab.id
                          ? tab.id === 'reduce'
                            ? 'bg-rose-600 text-white shadow-sm'
                            : tab.id === 'extend'
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-slate-900 text-white shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {validityMode === 'exact' ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'নতুন মেয়াদ উত্তীর্ণের তারিখ *', 'New Expiry Date *')}
                    </label>
                    <input
                      type="date"
                      required
                      value={validityDate}
                      onChange={(e) => setValidityDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                    />
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        {validityMode === 'reduce'
                          ? t(lang, 'কত দিন কমাতে চান?', 'How many days to reduce?')
                          : t(lang, 'কত দিন বাড়াতে চান?', 'How many days to extend?')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        required
                        value={validityDays}
                        onChange={(e) => setValidityDays(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[7, 15, 30, 90, 180, 365].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setValidityDays(String(d))}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer ${
                            Number(validityDays) === d
                              ? validityMode === 'reduce'
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {validityMode === 'reduce' ? `-${d}` : `+${d}`} {t(lang, 'দিন', 'd')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">{t(lang, 'বর্তমান মেয়াদ:', 'Current Expiry:')}</span>
                    <strong className="font-mono text-slate-900">
                      {currentExp || t(lang, 'সীমাহীন', 'Unlimited')}
                    </strong>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">{t(lang, 'নতুন মেয়াদ:', 'New Expiry:')}</span>
                    <strong
                      className={`font-mono ${
                        willExpire ? 'text-rose-700' : 'text-emerald-700'
                      }`}
                    >
                      {previewDate || '-'}
                    </strong>
                  </div>
                </div>

                {willExpire && (
                  <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-xl px-3 py-2">
                    {t(
                      lang,
                      'সতর্কতা: নতুন তারিখটি আজকের আগের — সেভ করলে এই স্কুলটির লগইন তাৎক্ষণিকভাবে বন্ধ হয়ে যাবে।',
                      'Notice: This date is in the past — saving will immediately block logins for this school.'
                    )}
                  </p>
                )}

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setValiditySchool(null)}
                    className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    {t(lang, 'বাতিল', 'Cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={savingValidity || (validityMode === 'exact' && !validityDate)}
                    className={`px-5 py-2 rounded-lg text-white text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                      validityMode === 'reduce'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : validityMode === 'extend'
                        ? 'bg-emerald-600 hover:bg-emerald-700'
                        : 'bg-slate-900 hover:bg-slate-800'
                    }`}
                  >
                    {savingValidity
                      ? t(lang, 'আপডেট হচ্ছে...', 'Saving...')
                      : validityMode === 'reduce'
                      ? t(lang, 'মেয়াদ কমান', 'Reduce Expiry')
                      : validityMode === 'extend'
                      ? t(lang, 'মেয়াদ বাড়ান', 'Extend Expiry')
                      : t(lang, 'তারিখ সেভ করুন', 'Save Expiry Date')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* Platform Owner Contact Settings Modal */}
      {showOwnerSettings && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-950">
                  {t(lang, 'ওয়েবসাইট ওনার কন্টাক্ট তথ্য', 'Platform Owner Contact Settings')}
                </h3>
                <p className="text-xs text-slate-500">
                  {t(
                    lang,
                    'এই নম্বর ও তথ্য প্রতিটি স্কুল প্যানেলে ও লগইন পেজে সাবস্ক্রিপশন নেওয়ার জন্য দেখা যাবে।',
                    'Shown in every school panel and login page for subscription & support requests.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowOwnerSettings(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingOwner(true);
                setError('');
                setMessage('');
                try {
                  const saved = await apiFetch<typeof ownerForm>('/api/super-admin/owner-contact', {
                    method: 'PUT',
                    body: JSON.stringify(ownerForm),
                  });
                  setOwnerForm(saved);
                  setShowOwnerSettings(false);
                  setMessage(
                    t(
                      lang,
                      'ওনারের কন্টাক্ট নম্বর ও তথ্য সেভ হয়েছে — এখন সব স্কুল প্যানেলে দেখা যাবে।',
                      'Owner contact details saved — now visible across all school panels.'
                    )
                  );
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to save owner contact.');
                } finally {
                  setSavingOwner(false);
                }
              }}
              className="space-y-3.5"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'ওনার / সাপোর্ট নাম', 'Owner / Support Name')}
                </label>
                <input
                  type="text"
                  value={ownerForm.name}
                  onChange={(e) => setOwnerForm({ ...ownerForm, name: e.target.value })}
                  placeholder={t(lang, 'যেমন: তরিকুল ইসলাম', 'e.g. Support Desk')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'মোবাইল নম্বর *', 'Mobile Number *')}
                  </label>
                  <input
                    type="tel"
                    required
                    value={ownerForm.phone}
                    onChange={(e) => setOwnerForm({ ...ownerForm, phone: e.target.value })}
                    placeholder="+91... / 01..."
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'WhatsApp নম্বর (ঐচ্ছিক)', 'WhatsApp (Optional)')}
                  </label>
                  <input
                    type="tel"
                    value={ownerForm.whatsapp}
                    onChange={(e) => setOwnerForm({ ...ownerForm, whatsapp: e.target.value })}
                    placeholder={t(lang, 'খালি থাকলে মোবাইল নম্বর', 'Same as mobile')}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'সাপোর্ট ইমেইল (ঐচ্ছিক)', 'Support Email (Optional)')}
                </label>
                <input
                  type="email"
                  value={ownerForm.email}
                  onChange={(e) => setOwnerForm({ ...ownerForm, email: e.target.value })}
                  placeholder="support@example.com"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'সাবস্ক্রিপশন / যোগাযোগের নোট (ঐচ্ছিক)', 'Subscription / Timing Note (Optional)')}
                </label>
                <textarea
                  rows={3}
                  maxLength={300}
                  value={ownerForm.note}
                  onChange={(e) => setOwnerForm({ ...ownerForm, note: e.target.value })}
                  placeholder={t(
                    lang,
                    'যেমন: সকাল ৯টা – রাত ৯টা কল করুন। বার্ষিক সাবস্ক্রিপশন চালু করতে WhatsApp করুন।',
                    'e.g. Call 9 AM - 9 PM. WhatsApp for annual plans.'
                  )}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowOwnerSettings(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingOwner}
                  className="px-5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingOwner ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'সেভ করুন', 'Save Contact')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Global Subscription Pricing & QR Settings Modal */}
      {showBillingModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-xl max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold text-slate-950">
                  {t(lang, 'সাবস্ক্রিপশন ফি ও পেমেন্ট QR সেটিংস', 'Subscription Pricing & QR Code')}
                </h3>
                <p className="text-xs text-slate-500">
                  {t(
                    lang,
                    'সকল স্কুলের জন্য ডিফল্ট ফি নির্ধারণ করুন এবং পেমেন্ট নেওয়ার জন্য UPI আইডি বা QR কোড আপলোড করুন।',
                    'Set default plan fees and configure your UPI ID or custom payment QR code.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBillingModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setSavingBilling(true);
                setError('');
                setMessage('');
                try {
                  const saved = await apiFetch<SubscriptionBillingConfig>('/api/super-admin/subscription-billing', {
                    method: 'PUT',
                    body: JSON.stringify(billingForm),
                  });
                  setBillingForm(saved);
                  setShowBillingModal(false);
                  setMessage(
                    t(
                      lang,
                      'সাবস্ক্রিপশন ফি ও পেমেন্ট QR সেটিংস সেভ হয়েছে।',
                      'Subscription pricing and QR settings saved.'
                    )
                  );
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Failed to save billing settings.');
                } finally {
                  setSavingBilling(false);
                }
              }}
              className="space-y-4"
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'মুদ্রা', 'Currency')}
                  </label>
                  <select
                    value={billingForm.currency}
                    onChange={(e) =>
                      setBillingForm({ ...billingForm, currency: e.target.value === 'BDT' ? 'BDT' : 'INR' })
                    }
                    className="w-full px-2.5 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    <option value="INR">₹ INR</option>
                    <option value="BDT">৳ BDT</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'মাসিক ফি', 'Monthly Fee')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={billingForm.monthly_fee}
                    onChange={(e) => setBillingForm({ ...billingForm, monthly_fee: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, '৬ মাসের ফি', 'Half-Yearly')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={billingForm.half_yearly_fee}
                    onChange={(e) => setBillingForm({ ...billingForm, half_yearly_fee: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'বার্ষিক ফি', 'Yearly Fee')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    value={billingForm.yearly_fee}
                    onChange={(e) => setBillingForm({ ...billingForm, yearly_fee: Number(e.target.value) || 0 })}
                    className="w-full px-2.5 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'UPI ID (অটো QR কোডের জন্য)', 'UPI ID (Auto Dynamic QR)')}
                  </label>
                  <input
                    type="text"
                    value={billingForm.upi_id}
                    onChange={(e) => setBillingForm({ ...billingForm, upi_id: e.target.value })}
                    placeholder="yourname@okaxis / @ybl"
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-300"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'প্রাপকের নাম (Payee Name)', 'Payee Name')}
                  </label>
                  <input
                    type="text"
                    value={billingForm.upi_payee_name}
                    onChange={(e) => setBillingForm({ ...billingForm, upi_payee_name: e.target.value })}
                    placeholder="Platform Name"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <label className="block text-xs font-semibold text-slate-700">
                  {t(lang, 'পেমেন্ট QR কোড ছবি আপলোড (UPI / PhonePe / bKash / Nagad / Bank)', 'Upload Payment QR Code Image (Optional)')}
                </label>
                <div className="flex flex-wrap items-center gap-4">
                  {billingForm.qr_image_url ? (
                    <img
                      src={billingForm.qr_image_url}
                      alt="Uploaded QR"
                      className="w-28 h-28 object-contain bg-white border border-slate-200 rounded-lg p-1"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-lg border border-dashed border-slate-300 bg-white flex items-center justify-center text-slate-300">
                      <QrCode className="w-8 h-8" />
                    </div>
                  )}
                  <div className="space-y-2 flex-1 min-w-[180px]">
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        try {
                          const dataUrl = await compressImageFile(file, 480);
                          setBillingForm((prev) => ({ ...prev, qr_image_url: dataUrl }));
                        } catch {
                          setError('Invalid QR image file.');
                        }
                      }}
                      className="text-xs block w-full"
                    />
                    {billingForm.qr_image_url && (
                      <button
                        type="button"
                        onClick={() => setBillingForm((prev) => ({ ...prev, qr_image_url: '' }))}
                        className="text-xs font-semibold text-rose-600 hover:underline cursor-pointer"
                      >
                        {t(lang, 'QR ছবি সরিয়ে ফেলুন', 'Remove QR Image')}
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t(lang, 'পেমেন্ট নির্দেশনা (ঐচ্ছিক)', 'Payment Instructions (Optional)')}
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={billingForm.payment_note}
                  onChange={(e) => setBillingForm({ ...billingForm, payment_note: e.target.value })}
                  placeholder={t(
                    lang,
                    'যেমন: QR কোডে পেমেন্ট করে মাস বেছে রিসিট তৈরি করুন।',
                    'e.g. Pay via QR, choose the payment month, and generate your receipt.'
                  )}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowBillingModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                >
                  {t(lang, 'বাতিল', 'Cancel')}
                </button>
                <button
                  type="submit"
                  disabled={savingBilling}
                  className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {savingBilling ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'ফি ও QR সেভ করুন', 'Save Pricing & QR')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Subscription Payment Requests Review Modal */}
      {showPaymentsModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-3xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-950">
                  {t(lang, 'স্কুল সাবস্ক্রিপশন পেমেন্ট রিকোয়েস্ট', 'Subscription Payment Requests')}
                </h3>
                <p className="text-xs text-slate-500">
                  {t(lang, 'মোট অনুমোদিত আয়:', 'Total Approved:')}{' '}
                  <strong className="font-mono text-emerald-700">
                    {billingForm.currency === 'BDT' ? '৳' : '₹'}{approvedPaymentsTotal.toLocaleString('en-IN')}
                  </strong>
                  {' · '}
                  {t(lang, 'যাচাই বাকি:', 'Pending:')} <strong>{pendingPaymentsCount}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPaymentsModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3">
              {paymentRequests.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-500">
                  {t(lang, 'এখনো কোনো পেমেন্ট রিকোয়েস্ট আসেনি।', 'No subscription payment requests yet.')}
                </p>
              ) : (
                paymentRequests.map((p) => {
                  const sym = billingForm.currency === 'BDT' ? '৳' : '₹';
                  const handleReview = async (action: 'approve' | 'reject') => {
                    setReviewingPaymentId(p.id);
                    setError('');
                    setMessage('');
                    try {
                      await apiFetch(`/api/super-admin/subscription-payments/${p.id}/review`, {
                        method: 'POST',
                        body: JSON.stringify({
                          action,
                          admin_note: (reviewNoteById[p.id] || '').trim(),
                        }),
                      });
                      setMessage(
                        action === 'approve'
                          ? t(
                              lang,
                              `${p.school_name}-এর পেমেন্ট অনুমোদিত হয়েছে ও +${p.days_requested} দিন মেয়াদ যুক্ত হয়েছে।`,
                              `Approved payment for ${p.school_name} (+${p.days_requested} days added).`
                            )
                          : t(lang, `${p.school_name}-এর পেমেন্ট বাতিল করা হয়েছে।`, `Rejected payment for ${p.school_name}.`)
                      );
                      await loadDashboard();
                    } catch (err) {
                      setError(err instanceof Error ? err.message : 'Failed to review payment.');
                    } finally {
                      setReviewingPaymentId(null);
                    }
                  };

                  return (
                    <div
                      key={p.id}
                      className={`rounded-xl border p-4 space-y-2.5 text-xs ${
                        p.status === 'pending'
                          ? 'border-amber-300 bg-amber-50/40'
                          : p.status === 'approved'
                          ? 'border-emerald-200 bg-emerald-50/30'
                          : 'border-slate-200 bg-slate-50'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-950 text-sm">
                            {p.school_name}{' '}
                            <span className="font-mono text-[11px] text-slate-500">({p.school_id})</span>
                          </div>
                          <div className="text-slate-600 mt-0.5">
                            {p.plan_label}
                            {p.payment_month ? ` · ${t(lang, 'মাস:', 'Month:')} ${p.payment_month}` : ''}
                            {' · '}
                            <strong className="font-mono text-emerald-800">{sym}{Number(p.amount).toLocaleString('en-IN')}</strong>
                            {' · '}
                            <span className="font-mono">{t(lang, 'রিসিট:', 'Receipt:')} {p.receipt_no || p.transaction_ref}</span>
                          </div>
                          {p.payer_note && <div className="text-[11px] text-slate-500 mt-0.5">{p.payer_note}</div>}
                          <div className="text-[10px] text-slate-400 mt-0.5">
                            {new Date(p.created_at).toLocaleString()}
                          </div>
                        </div>
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                            p.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : p.status === 'rejected'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-200 text-amber-900'
                          }`}
                        >
                          {p.status === 'approved'
                            ? t(lang, 'অনুমোদিত', 'Approved')
                            : p.status === 'rejected'
                            ? t(lang, 'বাতিল', 'Rejected')
                            : t(lang, 'অপেক্ষমাণ', 'Pending')}
                        </span>
                      </div>

                      {p.status === 'pending' ? (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-amber-200/70">
                          <input
                            type="text"
                            value={reviewNoteById[p.id] || ''}
                            onChange={(e) =>
                              setReviewNoteById((prev) => ({ ...prev, [p.id]: e.target.value }))
                            }
                            placeholder={t(lang, 'মন্তব্য / নোট (ঐচ্ছিক)', 'Admin note (optional)')}
                            className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                          <button
                            type="button"
                            disabled={reviewingPaymentId === p.id}
                            onClick={() => void handleReview('approve')}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                          >
                            {t(lang, `অনুমোদন (+${p.days_requested} দিন)`, `Approve (+${p.days_requested}d)`)}
                          </button>
                          <button
                            type="button"
                            disabled={reviewingPaymentId === p.id}
                            onClick={() => void handleReview('reject')}
                            className="px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {t(lang, 'বাতিল', 'Reject')}
                          </button>
                        </div>
                      ) : (
                        p.admin_note && <div className="text-[11px] text-slate-600">Note: {p.admin_note}</div>
                      )}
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
