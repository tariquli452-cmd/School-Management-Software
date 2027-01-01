import { useState, type FormEvent } from 'react';
import { ArrowLeft, Download, Lock, LogIn, Phone, PlayCircle, School, ShieldCheck, Sparkles, UserCheck, UserPlus, Users, X } from 'lucide-react';
import { apiFetch, setAuthToken } from '../lib/api';
import { t } from '../i18n';
import OwnerContactModal, { type OwnerContactInfo } from './OwnerContactModal';
import PWAInstallButton from './PWAInstallButton';
import SubscriptionPaymentModal from './SubscriptionPaymentModal';
import type { AuthUser, Language, SchoolSettings } from '../types';

interface LoginViewProps {
  settings: SchoolSettings;
  ownerContact?: OwnerContactInfo;
  adminConfigured: boolean;
  usesEnvPasscode: boolean;
  defaultAdminUsername: string;
  initialSchoolId?: string;
  externalError?: string;
  lang: Language;
  onToggleLang: () => void;
  onAuthenticated: (user: AuthUser, school?: SchoolSettings | null) => void;
  onOpenOnlineAdmission?: () => void;
  onOpenSuperAdmin?: () => void;
}

export default function LoginView({
  settings,
  ownerContact = { name: '', phone: '', whatsapp: '', email: '', note: '' },
  adminConfigured,
  usesEnvPasscode,
  initialSchoolId = '',
  externalError = '',
  lang,
  onToggleLang,
  onAuthenticated,
  onOpenOnlineAdmission,
  onOpenSuperAdmin,
}: LoginViewProps) {
  const [role, setRole] = useState<'admin' | 'teacher' | 'student'>('admin');
  const [schoolId, setSchoolId] = useState(initialSchoolId);
  const [identifier, setIdentifier] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(externalError);
  const [setupDone, setSetupDone] = useState(adminConfigured);
  const [activeVideo, setActiveVideo] = useState<'tutorial' | 'promo' | null>(null);
  const [showOwnerContact, setShowOwnerContact] = useState(false);
  const [showSubPay, setShowSubPay] = useState(false);

  // 15-day free trial school self-registration state
  const [showSchoolSignup, setShowSchoolSignup] = useState(false);
  const [trialSchoolName, setTrialSchoolName] = useState('');
  const [trialPhone, setTrialPhone] = useState('');
  const [trialAddress, setTrialAddress] = useState('');
  const [trialSession, setTrialSession] = useState(
    `${new Date().getFullYear()}-${new Date().getFullYear() + 1}`
  );
  const [trialAdminName, setTrialAdminName] = useState('');
  const [trialAdminEmail, setTrialAdminEmail] = useState('');
  const [trialAdminUsername, setTrialAdminUsername] = useState('admin');
  const [trialPassword, setTrialPassword] = useState('');
  const [trialConfirmPassword, setTrialConfirmPassword] = useState('');

  const handleRoleChange = (nextRole: 'admin' | 'teacher' | 'student') => {
    setRole(nextRole);
    setShowSchoolSignup(false);
    setError('');
    setPassword('');
    setIdentifier('');
  };

  const handleSchoolTrialRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!trialSchoolName.trim()) {
      setError(t(lang, 'স্কুলের নাম দিন।', 'Please enter your school name.'));
      return;
    }
    if (trialPhone.replace(/\D/g, '').length < 8) {
      setError(t(lang, 'সঠিক মোবাইল নম্বর দিন।', 'Please enter a valid mobile number.'));
      return;
    }
    if (!trialAdminEmail.trim()) {
      setError(t(lang, 'অ্যাডমিন ইমেইল দিন।', 'Please enter an admin email address.'));
      return;
    }
    if (trialPassword.length < 6) {
      setError(t(lang, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.'));
      return;
    }
    if (trialPassword !== trialConfirmPassword) {
      setError(t(lang, 'পাসওয়ার্ড দুটি মিলছে না।', 'Passwords do not match.'));
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthUser; school?: SchoolSettings | null }>(
        '/api/public/schools/register',
        {
          method: 'POST',
          body: JSON.stringify({
            school_name: trialSchoolName.trim(),
            phone: trialPhone.trim(),
            address: trialAddress.trim(),
            academic_session: trialSession.trim(),
            admin_name: trialAdminName.trim() || 'School Admin',
            admin_email: trialAdminEmail.trim(),
            admin_username: trialAdminUsername.trim() || 'admin',
            admin_password: trialPassword,
          }),
        }
      );
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 6) {
      setError(t(lang, 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে।', 'Password must be at least 6 characters.'));
      return;
    }
    if (password !== confirmPassword) {
      setError(t(lang, 'পাসওয়ার্ড দুটি মিলছে না।', 'Passwords do not match.'));
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthUser; school?: SchoolSettings | null }>(
        '/api/auth/bootstrap-admin',
        {
          method: 'POST',
          body: JSON.stringify({
            username: identifier.trim(),
            email: adminEmail.trim(),
            displayName: displayName.trim(),
            password,
          }),
        }
      );
      setAuthToken(data.token);
      setSetupDone(true);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError(t(lang, 'আইডি এবং পাসওয়ার্ড দিন।', 'Please enter your ID and password.'));
      return;
    }
    setLoading(true);
    try {
      const data = await apiFetch<{ token: string; user: AuthUser; school?: SchoolSettings | null }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            role,
            school_id: schoolId.trim().toUpperCase(),
            identifier: identifier.trim(),
            password,
          }),
        }
      );
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const showFirstRunSetup = role === 'admin' && !setupDone && !usesEnvPasscode;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex items-center justify-center p-4 sm:p-8 lg:p-12">
      <main className="w-full max-w-[1220px] min-h-[660px] grid grid-cols-1 lg:grid-cols-[1.12fr_0.88fr] rounded-2xl overflow-hidden border border-slate-200 bg-white shadow-xl shadow-slate-900/5">
        {/* Left Institutional Showcase Column */}
        <section className="p-8 sm:p-12 lg:p-14 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-slate-200 bg-[#cef0f1]">
          <div>
            <div className="flex items-center justify-between gap-4 mb-10">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl border border-slate-200 bg-slate-50 p-1 shrink-0 flex items-center justify-center overflow-hidden">
                  {settings.logo_url ? (
                    <img
                      src={settings.logo_url}
                      alt={settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <School className="w-5 h-5 text-[#0D3440]" />
                  )}
                </div>
                {settings.academic_session && (
                  <span className="text-xs font-semibold text-[#0D3440] truncate">
                    {t(lang, `শিক্ষাবর্ষ ${settings.academic_session}`, `Academic Session · ${settings.academic_session}`)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <PWAInstallButton
                  lang={lang}
                  schoolName={settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
                  logoUrl={settings.logo_url}
                />
                <button
                  type="button"
                  onClick={onToggleLang}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-700 hover:border-slate-400 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
                >
                  {lang === 'bn' ? 'English' : 'বাংলা'}
                </button>
              </div>
            </div>

            <div className="w-12 h-0.5 bg-[#0D3440] mb-7" />

            <h1 className="font-['Cormorant_Garamond',Hind_Siliguri,Georgia,serif] font-bold text-4xl sm:text-5xl xl:text-[3.5rem] leading-[1.08] tracking-tight text-slate-950 [text-wrap:balance] bg-[#d3f4f4]">
              {settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
            </h1>
          </div>

          <div className="mt-10 pt-8 border-t border-slate-200 space-y-4">
            <p className="text-sm sm:text-base leading-relaxed text-slate-600 max-w-lg">
              {t(
                lang,
                'ভর্তি ফর্ম, শিক্ষার্থী ও শিক্ষক হাজিরা, ক্লাস প্রমোশন, হোমওয়ার্ক, ছুটি ব্যবস্থাপনা, হিসাব-নিকাশ, ফি রিসিপ্ট, হল টিকিট, মার্কশিট, সার্টিফিকেট ও আইডি কার্ড — সম্পূর্ণ স্কুল ব্যবস্থাপনা একত্রে।',
                'Complete school management: admissions, student & staff attendance, promotions, homework, leave tracking, accounts ledger, fee receipts, hall tickets, marksheets, certificates, and ID cards.'
              )}
            </p>
            {(settings.phone || settings.email) && (
              <div className="text-xs font-medium text-[#0D3440] tabular-nums">
                {[settings.phone, settings.email].filter(Boolean).join(' · ')}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setActiveVideo('tutorial')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0D3440] hover:bg-[#092630] text-white text-xs font-semibold transition-colors cursor-pointer shadow-sm"
              >
                <PlayCircle className="w-4 h-4 shrink-0 text-amber-300" />
                <span>{t(lang, 'ভয়েসসহ টিউটোরিয়াল ভিডিও দেখুন', 'Watch Demo Tutorial (with Voice)')}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveVideo('promo')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#0D3440]/20 bg-[#0D3440]/5 hover:bg-[#0D3440]/10 text-[#0D3440] text-xs font-semibold transition-colors cursor-pointer"
              >
                <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                <span>{t(lang, 'সংক্ষিপ্ত বিজ্ঞাপন (৩৪ সেকেন্ড)', 'Promo Ad (34s)')}</span>
              </button>
              <a
                href="/tutorial-demo.mp4"
                download="school-software-tutorial-demo.mp4"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:border-slate-400 text-slate-700 text-xs font-semibold transition-colors"
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{t(lang, 'MP4 ডাউনলোড', 'Download MP4')}</span>
              </a>
              <button
                type="button"
                onClick={() => setShowOwnerContact(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors cursor-pointer"
              >
                <Phone className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {ownerContact.phone
                    ? t(lang, `সাবস্ক্রিপশন / ওনার (${ownerContact.phone})`, `Owner Contact (${ownerContact.phone})`)
                    : t(lang, 'ওনারের সাথে যোগাযোগ', 'Contact Owner')}
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Right Auth Column */}
        <section className="p-8 sm:p-12 lg:p-14 bg-[#9bdce4] flex flex-col justify-between">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-950 mb-1.5">
              {showSchoolSignup
                ? t(lang, '১৫ দিনের ফ্রি ট্রায়াল শুরু করুন', 'Start 15-Day Free Trial')
                : showFirstRunSetup
                ? t(lang, 'প্রথমবার এডমিন সেটআপ', 'Admin Initialization')
                : t(lang, 'পোর্টাল লগইন', 'Portal Sign In')}
            </h2>
            <p className="text-sm text-slate-600 mb-7">
              {showSchoolSignup
                ? t(
                    lang,
                    'নিজের স্কুলের আইডি ও পাসওয়ার্ড তৈরি করে সাথে সাথেই ১৫ দিন বিনামূল্যে ব্যবহার করুন।',
                    'Register your school to get instant access for 15 days free — no upfront approval needed.'
                  )
                : showFirstRunSetup
                ? t(
                    lang,
                    'সফটওয়্যার শুরু করতে এডমিন ইউজারনেম ও পাসওয়ার্ড তৈরি করুন।',
                    'Create your administrator credentials to initialize the portal.'
                  )
                : t(lang, 'আপনার ভূমিকা নির্বাচন করে প্রবেশ করুন।', 'Select your role and enter your credentials.')}
            </p>

            {/* Segmented Role Tabs */}
            {!showSchoolSignup && (
              <div className="grid grid-cols-3 gap-1 p-1 bg-slate-200/70 rounded-xl mb-8">
                <button
                  type="button"
                  onClick={() => handleRoleChange('admin')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    role === 'admin'
                      ? 'bg-[#0D3440] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'এডমিন', 'Admin')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRoleChange('teacher')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    role === 'teacher'
                      ? 'bg-[#0D3440] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <UserCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'টিচার', 'Teacher')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRoleChange('student')}
                  className={`flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    role === 'student'
                      ? 'bg-[#0D3440] text-white shadow-sm'
                      : 'text-slate-600 hover:text-slate-950'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0" />
                  <span>{t(lang, 'স্টুডেন্ট', 'Student')}</span>
                </button>
              </div>
            )}

            {error && (
              <div className="mb-5 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-xs font-medium text-red-700 space-y-2">
                <div>{error}</div>
                <button
                  type="button"
                  onClick={() => setShowOwnerContact(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-red-200 text-red-800 hover:bg-red-100 text-[11px] font-bold cursor-pointer"
                >
                  <Phone className="w-3 h-3" />
                  <span>{t(lang, 'ওনারের সাথে যোগাযোগ করুন (সাবস্ক্রিপশন / সহায়তা)', 'Contact Owner (Subscription / Help)')}</span>
                </button>
              </div>
            )}

            {showSchoolSignup ? (
              <form onSubmit={handleSchoolTrialRegister} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'স্কুলের নাম *', 'School Name *')}
                  </label>
                  <input
                    type="text"
                    value={trialSchoolName}
                    onChange={(e) => setTrialSchoolName(e.target.value)}
                    required
                    placeholder={t(lang, 'উদা: মডেল হাই স্কুল', 'e.g. Sunrise Public School')}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'মোবাইল নম্বর *', 'Mobile Number *')}
                    </label>
                    <input
                      type="tel"
                      value={trialPhone}
                      onChange={(e) => setTrialPhone(e.target.value)}
                      required
                      placeholder="+91 9876543210"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'শিক্ষাবর্ষ', 'Academic Session')}
                    </label>
                    <input
                      type="text"
                      value={trialSession}
                      onChange={(e) => setTrialSession(e.target.value)}
                      placeholder="2026-2027"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'ঠিকানা', 'School Address')}
                  </label>
                  <input
                    type="text"
                    value={trialAddress}
                    onChange={(e) => setTrialAddress(e.target.value)}
                    placeholder={t(lang, 'গ্রাম/শহর, জেলা', 'Village/City, District')}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'অ্যাডমিনের নাম', 'Admin Full Name')}
                    </label>
                    <input
                      type="text"
                      value={trialAdminName}
                      onChange={(e) => setTrialAdminName(e.target.value)}
                      placeholder={t(lang, 'প্রধান শিক্ষক / অ্যাডমিন', 'Principal / Admin')}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'ইউজারনেম (ঐচ্ছিক)', 'Username (Optional)')}
                    </label>
                    <input
                      type="text"
                      value={trialAdminUsername}
                      onChange={(e) => setTrialAdminUsername(e.target.value)}
                      placeholder="admin"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {t(lang, 'লগইন ইমেইল আইডি *', 'Admin Login Email *')}
                  </label>
                  <input
                    type="email"
                    value={trialAdminEmail}
                    onChange={(e) => setTrialAdminEmail(e.target.value)}
                    required
                    placeholder="principal@school.com"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'পাসওয়ার্ড (কমপক্ষে ৬) *', 'Password (min 6) *')}
                    </label>
                    <input
                      type="password"
                      value={trialPassword}
                      onChange={(e) => setTrialPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {t(lang, 'পাসওয়ার্ড নিশ্চিত করুন *', 'Confirm Password *')}
                    </label>
                    <input
                      type="password"
                      value={trialConfirmPassword}
                      onChange={(e) => setTrialConfirmPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-indigo-600 hover:bg-indigo-700 text-white py-3.5 px-6 rounded-xl text-sm font-semibold disabled:opacity-50 transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {loading
                      ? t(lang, 'অ্যাকাউন্ট তৈরি হচ্ছে...', 'Creating Trial Account...')
                      : t(lang, '১৫ দিনের ফ্রি ট্রায়াল চালু করুন', 'Create School & Start 15-Day Trial')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowSchoolSignup(false);
                    setError('');
                  }}
                  className="w-full py-2.5 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t(lang, 'লগইন পেজে ফিরে যান', 'Back to Sign In')}</span>
                </button>
              </form>
            ) : showFirstRunSetup ? (
              <form onSubmit={handleBootstrapAdmin} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {t(lang, 'এডমিন ইউজারনেম', 'Admin Username')}
                    </label>
                    <input
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      required
                      placeholder="admin"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {t(lang, 'এডমিন ইমেইল (যেকোনো মেল)', 'Admin Email (Any Mail)')}
                    </label>
                    <input
                      type="email"
                      value={adminEmail}
                      onChange={(e) => setAdminEmail(e.target.value)}
                      placeholder="admin@gmail.com"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {t(lang, 'এডমিনের পূর্ণ নাম', 'Display Name')}
                  </label>
                  <input
                    type="text"
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    required
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {t(lang, 'নতুন পাসওয়ার্ড (৬+ অক্ষর)', 'New Password (6+ chars)')}
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {t(lang, 'নিশ্চিত করুন', 'Confirm Password')}
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={6}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440]"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full mt-2 bg-[#0D3440] hover:bg-[#092630] text-white py-3.5 px-6 rounded-xl text-sm font-semibold disabled:opacity-50 transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Lock className="w-4 h-4" />
                  <span>
                    {loading
                      ? t(lang, 'সেভ হচ্ছে...', 'Initializing...')
                      : t(lang, 'এডমিন সেটআপ সম্পন্ন করুন', 'Complete Setup')}
                  </span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {t(lang, 'স্কুল আইডি (একাধিক স্কুল থাকলে)', 'School ID (if multiple schools)')}
                  </label>
                  <input
                    type="text"
                    value={schoolId}
                    onChange={(e) => setSchoolId(e.target.value.toUpperCase())}
                    placeholder={t(lang, 'যেমন: SCH-001 (খালিও রাখতে পারেন)', 'e.g. SCH-001 (optional for single school)')}
                    className="w-full px-4 py-2.5 text-sm font-mono uppercase rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {role === 'admin'
                      ? t(lang, 'এডমিন ইউজারনেম বা ইমেইল', 'Admin Username or Email')
                      : role === 'teacher'
                      ? t(lang, 'টিচার ইমেইল আইডি অথবা টিচার কোড', 'Teacher Email ID or Code')
                      : t(lang, 'স্টুডেন্ট ইমেইল আইডি অথবা স্টুডেন্ট কোড', 'Student Email ID or Code')}
                  </label>
                  <input
                    type="text"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    required
                    placeholder={
                      role === 'admin'
                        ? t(lang, 'admin বা yourmail@gmail.com', 'admin or yourmail@gmail.com')
                        : role === 'teacher'
                        ? t(lang, 'teacher@school.com বা TCH-2026-001', 'teacher@school.com or TCH-2026-001')
                        : t(lang, 'student@school.com বা VN-2026-001', 'student@school.com or VN-2026-001')
                    }
                    className="w-full px-4 py-3 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440] transition-colors"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    {t(lang, 'পাসওয়ার্ড', 'Password')}
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    placeholder="••••••••"
                    className="w-full px-4 py-3 text-sm rounded-xl border border-slate-300 bg-white text-slate-950 focus:outline-none focus:border-[#0D3440] transition-colors"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full bg-[#0D3440] hover:bg-[#092630] text-white py-3.5 px-6 rounded-xl text-sm font-semibold disabled:opacity-50 transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-sm"
                >
                  <LogIn className="w-4 h-4" />
                  <span>
                    {loading
                      ? t(lang, 'প্রবেশ করা হচ্ছে...', 'Signing in...')
                      : t(lang, 'পোর্টালে প্রবেশ করুন', 'Sign In')}
                  </span>
                </button>
              </form>
            )}

            {!showSchoolSignup && (
              <div className="mt-6 pt-5 border-t border-slate-200/80 space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setShowSchoolSignup(true);
                    setError('');
                  }}
                  className="w-full py-3 px-4 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 shrink-0" />
                  <span>
                    {t(
                      lang,
                      'নতুন স্কুল? ১৫ দিনের ফ্রি ট্রায়াল শুরু করুন',
                      'New School? Register for 15-Day Free Trial'
                    )}
                  </span>
                </button>
                {onOpenOnlineAdmission && (
                  <button
                    type="button"
                    onClick={onOpenOnlineAdmission}
                    className={`w-full py-3 px-4 rounded-xl border text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                      settings.online_admission_enabled === 0
                        ? 'border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-700'
                        : 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900'
                    }`}
                  >
                    <UserPlus className="w-4 h-4 shrink-0" />
                    <span>
                      {settings.online_admission_enabled === 0
                        ? t(
                            lang,
                            'অনলাইন ভর্তি বর্তমানে বন্ধ (পূর্বের ফর্ম দেখুন)',
                            'Online Admission Closed (View Existing Form)'
                          )
                        : t(
                            lang,
                            'নতুন শিক্ষার্থী? অনলাইন ভর্তি আবেদন করুন',
                            'New Student? Apply for Online Admission'
                          )}
                    </span>
                  </button>
                )}
              </div>
            )}
          </div>

          <footer className="mt-8 pt-5 border-t border-slate-200 text-xs leading-relaxed text-slate-500 space-y-1">
            <p className="font-medium text-slate-700">{settings.address}</p>
            <p>
              {role === 'admin' &&
                t(
                  lang,
                  'কন্ট্রোলার অ্যাক্সেস — যেকোনো ডেস্কটপ থেকে ইমেইল ও পাসওয়ার্ড দিয়ে সম্পূর্ণ নিয়ন্ত্রণ',
                  'Controller access — full system management from any desktop via email & password'
                )}
              {role === 'teacher' &&
                t(
                  lang,
                  'টিচার অ্যাক্সেস — মার্কস এন্ট্রি, রুটিন দেখা, রেজাল্ট, হল টিকিট স্ক্যানার ও নতুন ভর্তি',
                  'Teacher access — marks entry, routine, results, QR scanner & new admissions'
                )}
              {role === 'student' &&
                t(
                  lang,
                  'স্টুডেন্ট অ্যাক্সেস — রুটিন, বেতন বকেয়া, রেজাল্ট ও অ্যাডমিট (বকেয়া থাকলে রেজাল্ট/অ্যাডমিট বন্ধ)',
                  'Student access — routine, fee dues, marksheet & admit card (locked if fees due)'
                )}
            </p>
            {onOpenSuperAdmin && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onOpenSuperAdmin}
                  className="text-[11px] font-semibold text-indigo-700 hover:text-indigo-900 underline underline-offset-2 cursor-pointer"
                >
                  {t(lang, 'সুপার অ্যাডমিন প্যানেল (/super-admin)', 'Super Admin Panel (/super-admin)')}
                </button>
              </div>
            )}
          </footer>
        </section>
      </main>

      {activeVideo && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setActiveVideo(null)}
        >
          <div
            className="w-full max-w-4xl bg-slate-950 rounded-2xl border border-slate-800 overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800 text-white">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveVideo('tutorial')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    activeVideo === 'tutorial'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {t(lang, 'টিউটোরিয়াল (ভয়েসসহ)', 'Demo Tutorial (Voice)')}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveVideo('promo')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    activeVideo === 'promo'
                      ? 'bg-amber-400 text-slate-950'
                      : 'bg-slate-800 text-slate-300 hover:text-white'
                  }`}
                >
                  {t(lang, 'বিজ্ঞাপন (৩৪ সেকেন্ড)', 'Promo Ad (34s)')}
                </button>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={activeVideo === 'tutorial' ? '/tutorial-demo.mp4' : '/promo-ad.mp4'}
                  download={
                    activeVideo === 'tutorial'
                      ? 'school-software-tutorial-demo.mp4'
                      : 'school-management-promo-ad.mp4'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>{t(lang, 'MP4 ডাউনলোড', 'Download')}</span>
                </a>
                <button
                  type="button"
                  onClick={() => setActiveVideo(null)}
                  aria-label="Close"
                  className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-black aspect-video">
              <video
                key={activeVideo}
                src={activeVideo === 'tutorial' ? '/tutorial-demo.mp4' : '/promo-ad.mp4'}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
      {showOwnerContact && (
        <OwnerContactModal
          contact={ownerContact}
          schoolId={schoolId.trim().toUpperCase() || settings.school_id}
          schoolName={settings.school_name}
          lang={lang}
          onOpenPayQr={() => setShowSubPay(true)}
          onClose={() => setShowOwnerContact(false)}
        />
      )}
      {showSubPay && (
        <SubscriptionPaymentModal
          lang={lang}
          ownerContact={ownerContact}
          schoolId={schoolId.trim().toUpperCase() || settings.school_id}
          schoolName={settings.school_name}
          isSchoolAdmin={false}
          onClose={() => setShowSubPay(false)}
        />
      )}
    </div>
  );
}
