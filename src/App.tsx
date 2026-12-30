import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Award,
  Banknote,
  BellRing,
  BookMarked,
  BookOpen,
  Building2,
  Bus,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarOff,
  ChevronDown,
  ClipboardCheck,
  FileSpreadsheet,
  GraduationCap,
  History,
  IdCard,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Phone,
  QrCode,
  Receipt,
  School,
  Settings,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import AccountsModule from './components/AccountsModule';
import AdmissionModule from './components/AdmissionModule';
import AdmitCardModule from './components/AdmitCardModule';
import AlertsModule from './components/AlertsModule';
import AttendanceModule from './components/AttendanceModule';
import AuditLogModule from './components/AuditLogModule';
import CertificateModule from './components/CertificateModule';
import ClassSectionModule from './components/ClassSectionModule';
import DashboardOverview from './components/DashboardOverview';
import ExamRoutineModule from './components/ExamRoutineModule';
import FeeModule from './components/FeeModule';
import GoogleSheetsModule from './components/GoogleSheetsModule';
import HolidayCalendarModule from './components/HolidayCalendarModule';
import HomeworkModule from './components/HomeworkModule';
import HostelModule from './components/HostelModule';
import IdCardModule from './components/IdCardModule';
import LeaveModule from './components/LeaveModule';
import LibraryModule from './components/LibraryModule';
import LoginView from './components/LoginView';
import MarksEntryModule from './components/MarksEntryModule';
import MarksheetModule from './components/MarksheetModule';
import NoticeModule from './components/NoticeModule';
import OfflineIndicator from './components/OfflineIndicator';
import OnlineAdmissionView from './components/OnlineAdmissionView';
import OwnerContactModal, { type OwnerContactInfo } from './components/OwnerContactModal';
import PayrollModule from './components/PayrollModule';
import PromotionModule from './components/PromotionModule';
import PWAInstallButton from './components/PWAInstallButton';
import QRScannerModule from './components/QRScannerModule';
import RoutineModule from './components/RoutineModule';
import SettingsModule from './components/SettingsModule';
import StudentListModule from './components/StudentListModule';
import SubjectManagerModule from './components/SubjectManagerModule';
import SubscriptionPaymentModal from './components/SubscriptionPaymentModal';
import SuperAdminView from './components/SuperAdminView';
import TeacherModule from './components/TeacherModule';
import TransportModule from './components/TransportModule';
import { NAV_LABELS, t } from './i18n';
import { ApiError, apiFetch, setAuthToken } from './lib/api';
import { TAB_THEME } from './lib/navTheme';
import type {
  AuthUser,
  Language,
  NavTab,
  SchoolSettings,
  Student,
  Subject,
  Teacher,
} from './types';

const DEFAULT_SETTINGS: SchoolSettings = {
  school_name: '',
  address: '',
  phone: '',
  email: '',
  logo_url: '',
  academic_session: '',
  principal_name: '',
  registration_no: '',
  headmaster_signature_url: '',
  upi_id: '',
  upi_payee_name: '',
  payment_qr_url: '',
  admission_fee_amount: 0,
  admission_fee_note: '',
  online_admission_enabled: 1,
  online_admission_closed_note: '',
};

type NavGroupId = 'students' | 'academics' | 'finance' | 'communication' | 'campus' | 'system';

const NAV_GROUPS: Array<{ id: NavGroupId; bn: string; en: string }> = [
  { id: 'students', bn: 'ছাত্র ও ভর্তি', en: 'Overview & Students' },
  { id: 'academics', bn: 'একাডেমিক ও পরীক্ষা', en: 'Academics & Exams' },
  { id: 'finance', bn: 'স্টাফ ও হিসাব', en: 'Staff & Finance' },
  { id: 'communication', bn: 'যোগাযোগ ও ছুটি', en: 'Communication' },
  { id: 'campus', bn: 'ক্যাম্পাস / অতিরিক্ত', en: 'Campus Modules' },
  { id: 'system', bn: 'সেটিংস ও ডাটা', en: 'Settings & Sync' },
];

const NAV_ITEMS: Array<{
  id: NavTab;
  group: NavGroupId;
  icon: typeof LayoutDashboard;
  roles: Array<'admin' | 'teacher' | 'student'>;
}> = [
  { id: 'dashboard', group: 'students', icon: LayoutDashboard, roles: ['admin', 'teacher'] },
  { id: 'admission', group: 'students', icon: UserPlus, roles: ['admin', 'teacher'] },
  { id: 'students', group: 'students', icon: Users, roles: ['admin', 'teacher'] },
  { id: 'sections', group: 'students', icon: Layers, roles: ['admin', 'teacher'] },
  { id: 'promotion', group: 'students', icon: ArrowUpRight, roles: ['admin'] },
  { id: 'idcard', group: 'students', icon: IdCard, roles: ['admin', 'teacher'] },
  { id: 'certificates', group: 'students', icon: Award, roles: ['admin', 'teacher'] },

  { id: 'attendance', group: 'academics', icon: CalendarCheck, roles: ['admin', 'teacher', 'student'] },
  { id: 'holidays', group: 'academics', icon: CalendarOff, roles: ['admin', 'teacher', 'student'] },
  { id: 'subjects', group: 'academics', icon: BookOpen, roles: ['admin', 'teacher'] },
  { id: 'marks', group: 'academics', icon: FileSpreadsheet, roles: ['admin', 'teacher'] },
  { id: 'marksheet', group: 'academics', icon: GraduationCap, roles: ['admin', 'teacher', 'student'] },
  { id: 'examroutine', group: 'academics', icon: CalendarClock, roles: ['admin', 'teacher', 'student'] },
  { id: 'admit', group: 'academics', icon: ClipboardCheck, roles: ['admin', 'teacher', 'student'] },
  { id: 'qrscanner', group: 'academics', icon: QrCode, roles: ['admin', 'teacher'] },
  { id: 'routine', group: 'academics', icon: CalendarDays, roles: ['admin', 'teacher', 'student'] },
  { id: 'homework', group: 'academics', icon: BookMarked, roles: ['admin', 'teacher', 'student'] },

  { id: 'teachers', group: 'finance', icon: UserCheck, roles: ['admin', 'teacher'] },
  { id: 'payroll', group: 'finance', icon: Banknote, roles: ['admin', 'teacher'] },
  { id: 'fees', group: 'finance', icon: Receipt, roles: ['admin', 'teacher', 'student'] },
  { id: 'accounts', group: 'finance', icon: Wallet, roles: ['admin'] },

  { id: 'notices', group: 'communication', icon: Megaphone, roles: ['admin', 'teacher', 'student'] },
  { id: 'alerts', group: 'communication', icon: BellRing, roles: ['admin', 'teacher'] },
  { id: 'leaves', group: 'communication', icon: CalendarOff, roles: ['admin', 'teacher', 'student'] },

  { id: 'library', group: 'campus', icon: BookOpen, roles: ['admin', 'teacher', 'student'] },
  { id: 'transport', group: 'campus', icon: Bus, roles: ['admin', 'teacher', 'student'] },
  { id: 'hostel', group: 'campus', icon: Building2, roles: ['admin', 'teacher', 'student'] },

  { id: 'settings', group: 'system', icon: Settings, roles: ['admin'] },
  { id: 'auditlogs', group: 'system', icon: History, roles: ['admin'] },
  { id: 'sheets', group: 'system', icon: FileSpreadsheet, roles: ['admin', 'teacher'] },
];

function getDefaultTabForRole(role: AuthUser['role']): NavTab {
  if (role === 'student') return 'routine';
  return 'dashboard';
}

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [navHistory, setNavHistory] = useState<NavTab[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({ campus: true });
  const [loginBannerError, setLoginBannerError] = useState('');
  const [isSuperAdminRoute, setIsSuperAdminRoute] = useState<boolean>(() => {
    try {
      return window.location.pathname.replace(/\/+$/, '') === '/super-admin';
    } catch {
      return false;
    }
  });
  const [initialSchoolId] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('school') || params.get('school_id') || '').trim().toUpperCase();
    } catch {
      return '';
    }
  });
  const [showOnlineAdmission, setShowOnlineAdmission] = useState<boolean>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('admission') === 'online';
    } catch {
      return false;
    }
  });

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SETTINGS);
  const [authStatus, setAuthStatus] = useState({
    loaded: false,
    adminConfigured: true,
    usesEnvPasscode: false,
    adminUsername: 'admin',
  });

  const [students, setStudents] = useState<Student[]>([]);
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);

  const [focusedStudentId, setFocusedStudentId] = useState<number | null>(null);
  const [previewAdmissionStudent, setPreviewAdmissionStudent] = useState<Student | null>(null);
  const [ownerContact, setOwnerContact] = useState<OwnerContactInfo>({
    name: '',
    phone: '',
    whatsapp: '',
    email: '',
    note: '',
  });
  const [showOwnerContact, setShowOwnerContact] = useState(false);
  const [showSubPay, setShowSubPay] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setIsSuperAdminRoute(window.location.pathname.replace(/\/+$/, '') === '/super-admin');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigateRoute = (toSuperAdmin: boolean) => {
    setIsSuperAdminRoute(toSuperAdmin);
    try {
      if (toSuperAdmin) {
        window.history.pushState({}, '', '/super-admin');
      } else {
        const search = initialSchoolId ? `?school=${encodeURIComponent(initialSchoolId)}` : '';
        window.history.pushState({}, '', `/${search}`);
      }
    } catch {
      // ignore history errors inside restricted iframes
    }
  };

  useEffect(() => {
    let active = true;
    let retryTimer: number | null = null;
    const schoolQs = initialSchoolId ? `?school_id=${encodeURIComponent(initialSchoolId)}` : '';

    const bootstrapPortal = () => {
      Promise.all([
        fetch(`/api/public/school-info${schoolQs}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        fetch(`/api/auth/status${schoolQs}`, { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
        apiFetch<{ user: AuthUser; school?: SchoolSettings | null }>('/api/auth/me').catch((err) => {
          if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
            setAuthToken(null);
            if (err.status === 403 && active) {
              setLoginBannerError(err.message);
            }
          }
          return null;
        }),
        fetch('/api/public/owner-contact', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]).then(([info, status, me, contact]) => {
        if (!active) return;
        if (contact && typeof contact === 'object') {
          setOwnerContact({
            name: String((contact as OwnerContactInfo).name || ''),
            phone: String((contact as OwnerContactInfo).phone || ''),
            whatsapp: String((contact as OwnerContactInfo).whatsapp || ''),
            email: String((contact as OwnerContactInfo).email || ''),
            note: String((contact as OwnerContactInfo).note || ''),
          });
        }
        if (info && Object.keys(info).length > 0) {
          setSettings(info);
        }
        if (me && me.user) {
          setUser(me.user);
          if (me.school && me.user.role !== 'super_admin') {
            setSettings(me.school);
          }
          if (me.user.role === 'super_admin') {
            setIsSuperAdminRoute(true);
          } else {
            setActiveTab(getDefaultTabForRole(me.user.role));
          }
        }
        if (status) {
          setAuthStatus({
            loaded: true,
            adminConfigured: Boolean(status.adminConfigured),
            usesEnvPasscode: Boolean(status.usesEnvPasscode),
            adminUsername: status.adminUsername || '',
          });
        } else {
          setAuthStatus((prev) => ({ ...prev, loaded: true }));
          retryTimer = window.setTimeout(bootstrapPortal, 3000);
        }
      });
    };

    bootstrapPortal();
    return () => {
      active = false;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [initialSchoolId]);

  const refreshStudents = useCallback(async () => {
    const data = await apiFetch<Student[]>('/api/students');
    setStudents(data);
  }, []);

  const refreshTeachers = useCallback(async () => {
    if (!user || user.role === 'student') {
      setTeachers([]);
      return;
    }
    const data = await apiFetch<Teacher[]>('/api/teachers');
    setTeachers(data);
  }, [user]);

  const refreshSubjects = useCallback(async () => {
    const data = await apiFetch<Subject[]>('/api/subjects');
    setSubjects(data);
  }, []);

  const refreshAll = useCallback(async () => {
    if (!user || user.role === 'super_admin') return;
    try {
      const [latestSettings] = await Promise.all([
        apiFetch<SchoolSettings>('/api/settings'),
        refreshStudents(),
        refreshSubjects(),
        user.role !== 'student' ? refreshTeachers() : Promise.resolve(),
      ]);
      if (latestSettings) setSettings(latestSettings);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setAuthToken(null);
        setUser(null);
        setLoginBannerError(err.message);
      }
    }
  }, [user, refreshStudents, refreshSubjects, refreshTeachers]);

  useEffect(() => {
    if (user && user.role !== 'super_admin') {
      refreshAll().catch(() => {});
    }
  }, [user, refreshAll]);

  useEffect(() => {
    document.title = settings.school_name
      ? `${settings.school_name} — স্কুল ম্যানেজমেন্ট সফটওয়্যার`
      : 'স্কুল ম্যানেজমেন্ট সফটওয়্যার';
    const appleTitle = document.querySelector('meta[name="apple-mobile-web-app-title"]');
    if (appleTitle) {
      appleTitle.setAttribute('content', (settings.school_name || 'স্কুল সফটওয়্যার').slice(0, 18));
    }
    const iconHref = settings.logo_url || '/pwa-192x192.png';
    const iconLinks = document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]');
    iconLinks.forEach((el) => {
      el.setAttribute('href', iconHref);
    });
  }, [settings.school_name, settings.logo_url]);

  const handleLogout = () => {
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
    setStudents([]);
    setTeachers([]);
    setSubjects([]);
    setFocusedStudentId(null);
    setPreviewAdmissionStudent(null);
    setLoginBannerError('');
    const schoolQs = initialSchoolId ? `?school_id=${encodeURIComponent(initialSchoolId)}` : '';
    fetch(`/api/public/school-info${schoolQs}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((info) => setSettings(info && Object.keys(info).length > 0 ? info : DEFAULT_SETTINGS))
      .catch(() => setSettings(DEFAULT_SETTINGS));
  };

  if (!authStatus.loaded) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Loading portal...
      </div>
    );
  }

  if (isSuperAdminRoute || user?.role === 'super_admin') {
    return (
      <>
        <SuperAdminView
          lang={lang}
          currentUser={user}
          onToggleLang={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
          onAuthenticated={(superUser) => {
            setUser(superUser);
            setLoginBannerError('');
          }}
          onLogout={() => {
            handleLogout();
            navigateRoute(true);
          }}
          onBackToSchoolPortal={() => {
            if (user?.role === 'super_admin') {
              handleLogout();
            }
            navigateRoute(false);
          }}
        />
        <OfflineIndicator lang={lang} />
      </>
    );
  }

  if (!user) {
    if (showOnlineAdmission) {
      return (
        <>
          <OnlineAdmissionView
            settings={settings}
            lang={lang}
            onToggleLang={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
            onBackToLogin={() => {
              setShowOnlineAdmission(false);
              try {
                const url = new URL(window.location.href);
                url.searchParams.delete('admission');
                window.history.replaceState({}, '', url.pathname + url.search + url.hash);
              } catch {
                // ignore history errors
              }
            }}
          />
          <OfflineIndicator lang={lang} />
        </>
      );
    }
    return (
      <>
        <LoginView
          settings={settings}
          ownerContact={ownerContact}
          adminConfigured={authStatus.adminConfigured}
          usesEnvPasscode={authStatus.usesEnvPasscode}
          defaultAdminUsername={authStatus.adminUsername}
          initialSchoolId={initialSchoolId}
          externalError={loginBannerError}
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
          onOpenOnlineAdmission={() => setShowOnlineAdmission(true)}
          onOpenSuperAdmin={() => navigateRoute(true)}
          onAuthenticated={(loggedUser, school) => {
            setLoginBannerError('');
            if (school) {
              setSettings(school);
            }
            setUser(loggedUser);
            setActiveTab(getDefaultTabForRole(loggedUser.role));
            setAuthStatus((prev) => ({ ...prev, adminConfigured: true }));
          }}
        />
        <OfflineIndicator lang={lang} />
      </>
    );
  }

  const tenantRole = user.role as 'admin' | 'teacher' | 'student';
  const allowedNavItems = NAV_ITEMS.filter((item) => item.roles.includes(tenantRole));
  const homeTab = getDefaultTabForRole(user.role);
  const currentTab: NavTab = allowedNavItems.some((item) => item.id === activeTab)
    ? activeTab
    : homeTab;
  const activeNavMeta = allowedNavItems.find((item) => item.id === currentTab);
  const ActiveHeaderIcon = activeNavMeta?.icon ?? LayoutDashboard;
  const activeTheme = TAB_THEME[currentTab];
  const canGoBack = currentTab !== homeTab || navHistory.length > 0;

  const toggleNavGroup = (groupId: NavGroupId) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const navigateTo = (nextTab: NavTab) => {
    if (nextTab === currentTab) return;
    if (nextTab !== 'admission') setPreviewAdmissionStudent(null);
    setNavHistory((prev) => [...prev.slice(-15), currentTab]);
    setActiveTab(nextTab);
    const targetItem = allowedNavItems.find((item) => item.id === nextTab);
    if (targetItem) {
      setCollapsedGroups((prev) => ({ ...prev, [targetItem.group]: false }));
    }
  };

  const handleGoBack = () => {
    setNavHistory((prev) => {
      const validCopy = [...prev];
      while (validCopy.length > 0) {
        const candidate = validCopy.pop()!;
        if (candidate !== currentTab && allowedNavItems.some((item) => item.id === candidate)) {
          if (candidate !== 'admission') setPreviewAdmissionStudent(null);
          setActiveTab(candidate);
          return validCopy;
        }
      }
      if (homeTab !== 'admission') setPreviewAdmissionStudent(null);
      setActiveTab(homeTab);
      return [];
    });
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="no-print hidden lg:flex w-64 shrink-0 bg-white border-r border-slate-200 flex-col justify-between sticky top-0 h-screen">
        <div className="flex flex-col min-h-0 flex-1">
          <div className="px-4 py-4 border-b border-slate-200 flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl border border-slate-200 bg-slate-50 p-1 shrink-0 flex items-center justify-center overflow-hidden">
              {settings.logo_url ? (
                <img
                  src={settings.logo_url}
                  alt={settings.school_name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              ) : (
                <School className="w-5 h-5 text-[#0D3440]" />
              )}
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-sm text-slate-950 truncate leading-tight">
                {settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
              </p>
              {settings.academic_session && (
                <p className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                  {settings.academic_session}
                </p>
              )}
            </div>
          </div>

          <nav className="flex-1 overflow-y-auto p-3 space-y-3">
            {NAV_GROUPS.map((group) => {
              const items = allowedNavItems.filter((item) => item.group === group.id);
              if (items.length === 0) return null;
              const isCollapsed = Boolean(collapsedGroups[group.id]);
              return (
                <div key={group.id} className="space-y-1">
                  <button
                    type="button"
                    onClick={() => toggleNavGroup(group.id)}
                    className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                  >
                    <span>{lang === 'bn' ? group.bn : group.en}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                    />
                  </button>
                  {!isCollapsed &&
                    items.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentTab === item.id;
                      const theme = TAB_THEME[item.id];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            navigateTo(item.id);
                          }}
                          className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap cursor-pointer ${
                            isActive
                              ? theme.navActive
                              : `text-slate-700 ${theme.navHover}`
                          }`}
                        >
                          <span
                            className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                              isActive ? 'bg-white/20 text-white' : `${theme.navIconBg} ${theme.navIconText}`
                            }`}
                          >
                            <Icon className="w-4 h-4" />
                          </span>
                          <span className="truncate">{NAV_LABELS[item.id][lang]}</span>
                        </button>
                      );
                    })}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="p-3 border-t border-slate-200 space-y-2">
          <div className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200">
            <p className="text-xs font-semibold text-slate-900 truncate">{user.name}</p>
            <p className="text-[11px] text-slate-500 font-mono uppercase tracking-wide mt-0.5 truncate">
              {user.school_id} · {user.role}
            </p>
            <p className="text-[10px] text-slate-400 font-mono truncate">{user.code}</p>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-700 border border-red-200 bg-red-50/70 hover:bg-red-100/80 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{t(lang, 'লগআউট', 'Logout')}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="no-print fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/40 backdrop-blur-[1px]" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 w-72 bg-white h-full flex flex-col justify-between border-r border-slate-200">
            <div className="flex flex-col min-h-0 flex-1">
              <div className="px-4 py-4 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  {settings.logo_url && (
                    <img
                      src={settings.logo_url}
                      alt={settings.school_name}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-lg object-contain border border-slate-200 p-0.5 shrink-0"
                    />
                  )}
                  <span className="text-sm font-semibold text-slate-950 truncate">
                    {settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <nav className="flex-1 overflow-y-auto p-3 space-y-3">
                {NAV_GROUPS.map((group) => {
                  const items = allowedNavItems.filter((item) => item.group === group.id);
                  if (items.length === 0) return null;
                  const isCollapsed = Boolean(collapsedGroups[group.id]);
                  return (
                    <div key={group.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => toggleNavGroup(group.id)}
                        className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 hover:text-slate-700 cursor-pointer"
                      >
                        <span>{lang === 'bn' ? group.bn : group.en}</span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${isCollapsed ? '-rotate-90' : ''}`}
                        />
                      </button>
                      {!isCollapsed &&
                        items.map((item) => {
                          const Icon = item.icon;
                          const isActive = currentTab === item.id;
                          const theme = TAB_THEME[item.id];
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => {
                                navigateTo(item.id);
                                setMobileMenuOpen(false);
                              }}
                              className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] font-medium transition-colors cursor-pointer ${
                                isActive
                                  ? theme.navActive
                                  : `text-slate-700 ${theme.navHover}`
                              }`}
                            >
                              <span
                                className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                                  isActive ? 'bg-white/20 text-white' : `${theme.navIconBg} ${theme.navIconText}`
                                }`}
                              >
                                <Icon className="w-4 h-4" />
                              </span>
                              <span className="truncate">{NAV_LABELS[item.id][lang]}</span>
                            </button>
                          );
                        })}
                    </div>
                  );
                })}
              </nav>
            </div>
            <div className="p-3 border-t border-slate-200 shrink-0">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-red-700 border border-red-200 bg-red-50/70"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>{t(lang, 'লগআউট', 'Logout')}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract */}
        <header className="no-print bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="hidden sm:inline text-xs font-medium text-slate-500 whitespace-nowrap truncate max-w-[240px]">
                {settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <div className={`w-7 h-7 rounded-md flex items-center justify-center shrink-0 shadow-sm ${activeTheme.headerChip}`}>
                <ActiveHeaderIcon className="w-3.5 h-3.5" />
              </div>
              <h1 className="text-base sm:text-lg font-bold text-slate-950 truncate">
                {NAV_LABELS[currentTab][lang]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {(user.role === 'admin' || user.role === 'teacher') && (
              <button
                type="button"
                onClick={() => setShowOwnerContact(true)}
                className="no-print px-3 py-1.5 rounded-lg text-xs font-semibold border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                title={t(lang, 'ওনারের সাথে যোগাযোগ / সাবস্ক্রিপশন', 'Contact Owner / Subscription')}
              >
                <Phone className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">{t(lang, 'সাপোর্ট / সাবস্ক্রিপশন', 'Owner Contact')}</span>
              </button>
            )}
            <PWAInstallButton
              lang={lang}
              schoolName={settings.school_name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
              logoUrl={settings.logo_url}
            />
            <button
              type="button"
              onClick={() => setLang((prev) => (prev === 'bn' ? 'en' : 'bn'))}
              className="px-3.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-950 transition-colors whitespace-nowrap shrink-0"
            >
              {lang === 'bn' ? 'English' : 'বাংলা'}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 max-w-[1440px] w-full mx-auto min-w-0">
          {user.role === 'admin' && settings.subscription_plan === 'trial' && settings.expiry_date && (() => {
            const todayStr = new Date().toISOString().slice(0, 10);
            const diffDays = Math.ceil(
              (new Date(`${settings.expiry_date}T00:00:00Z`).getTime() -
                new Date(`${todayStr}T00:00:00Z`).getTime()) /
                (24 * 60 * 60 * 1000)
            );
            const daysLeft = Math.max(0, diffDays);
            return (
              <div className="mb-4 px-4 py-2.5 rounded-xl border border-amber-300 bg-amber-50 text-amber-900 text-xs sm:text-sm font-medium flex flex-wrap items-center justify-between gap-2 print:hidden">
                <span>
                  {t(
                    lang,
                    `১৫ দিনের ফ্রি ট্রায়াল চলছে · আর ${daysLeft} দিন বাকি (শেষ তারিখ: ${settings.expiry_date}) · স্কুল আইডি: ${settings.school_id || user.school_id}`,
                    `Free Trial Active · ${daysLeft} day${daysLeft === 1 ? '' : 's'} remaining (ends ${settings.expiry_date}) · School ID: ${settings.school_id || user.school_id}`
                  )}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSubPay(true)}
                    className="px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-3 h-3" />
                    <span>{t(lang, 'QR পেমেন্ট করে চালু করুন', 'Pay via QR')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowOwnerContact(true)}
                    className="px-3 py-1 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Phone className="w-3 h-3" />
                    <span>
                      {ownerContact.phone
                        ? t(lang, `কল / সাপোর্ট (${ownerContact.phone})`, `Contact (${ownerContact.phone})`)
                        : t(lang, 'ওনারের সাথে যোগাযোগ', 'Contact Owner')}
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}
          {currentTab === 'dashboard' && (user.role === 'admin' || user.role === 'teacher') && (
            <DashboardOverview
              user={user}
              settings={settings}
              lang={lang}
              onNavigate={(tab) => navigateTo(tab)}
            />
          )}

          {currentTab === 'admission' && (user.role === 'admin' || user.role === 'teacher') && (
            <AdmissionModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
              initialPreviewStudent={previewAdmissionStudent}
              onRefreshStudents={refreshStudents}
              onSettingsUpdated={(updated) => setSettings(updated)}
            />
          )}

          {currentTab === 'students' && (user.role === 'admin' || user.role === 'teacher') && (
            <StudentListModule
              students={students}
              role={user.role}
              lang={lang}
              schoolName={settings.school_name}
              onRefreshStudents={refreshStudents}
              onOpenPrintForm={(stu) => {
                setPreviewAdmissionStudent(stu);
                navigateTo('admission');
              }}
              onOpenMarksheet={(stu) => {
                setFocusedStudentId(stu.id);
                navigateTo('marksheet');
              }}
              onOpenAdmitCard={(stu) => {
                setFocusedStudentId(stu.id);
                navigateTo('admit');
              }}
              onOpenIdCard={(stu) => {
                setFocusedStudentId(stu.id);
                navigateTo('idcard');
              }}
            />
          )}

          {currentTab === 'sections' && (user.role === 'admin' || user.role === 'teacher') && (
            <ClassSectionModule
              students={students}
              teachers={teachers}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'promotion' && user.role === 'admin' && (
            <PromotionModule
              students={students}
              lang={lang}
              onRefreshStudents={refreshStudents}
            />
          )}

          {currentTab === 'attendance' && (
            <AttendanceModule
              settings={settings}
              students={students}
              teachers={teachers}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'holidays' && (
            <HolidayCalendarModule
              settings={settings}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'teachers' && (user.role === 'admin' || user.role === 'teacher') && (
            <TeacherModule
              settings={settings}
              teachers={teachers}
              role={user.role}
              lang={lang}
              onRefreshTeachers={refreshTeachers}
            />
          )}

          {currentTab === 'payroll' && (user.role === 'admin' || user.role === 'teacher') && (
            <PayrollModule
              settings={settings}
              teachers={teachers}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'fees' && (
            <FeeModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
              onRefreshStudents={refreshStudents}
              onOpenSettings={() => setActiveTab('settings')}
            />
          )}

          {currentTab === 'accounts' && user.role === 'admin' && (
            <AccountsModule
              settings={settings}
              lang={lang}
            />
          )}

          {currentTab === 'subjects' && (user.role === 'admin' || user.role === 'teacher') && (
            <SubjectManagerModule
              subjects={subjects}
              role={user.role}
              lang={lang}
              onRefreshSubjects={refreshSubjects}
            />
          )}

          {currentTab === 'marks' && (user.role === 'admin' || user.role === 'teacher') && (
            <MarksEntryModule
              students={students}
              subjects={subjects}
              lang={lang}
              onSaveAndViewMarksheet={(stu) => {
                setFocusedStudentId(stu.id);
                navigateTo('marksheet');
              }}
            />
          )}

          {currentTab === 'marksheet' && (
            <MarksheetModule
              settings={settings}
              students={students}
              subjects={subjects}
              role={user.role}
              lang={lang}
              initialStudentId={focusedStudentId}
              onUpdateSettings={setSettings}
            />
          )}

          {currentTab === 'examroutine' && (
            <ExamRoutineModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
              defaultClass={user.class_name}
            />
          )}

          {currentTab === 'admit' && (
            <AdmitCardModule
              settings={settings}
              students={students}
              subjects={subjects}
              role={user.role}
              lang={lang}
              initialStudentId={focusedStudentId}
              onUpdateSettings={setSettings}
            />
          )}

          {currentTab === 'qrscanner' && (user.role === 'admin' || user.role === 'teacher') && (
            <QRScannerModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'idcard' && (user.role === 'admin' || user.role === 'teacher') && (
            <IdCardModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
              initialStudentId={focusedStudentId}
              onUpdateSettings={setSettings}
            />
          )}

          {currentTab === 'certificates' && (user.role === 'admin' || user.role === 'teacher') && (
            <CertificateModule
              settings={settings}
              students={students}
              lang={lang}
            />
          )}

          {currentTab === 'notices' && (
            <NoticeModule
              settings={settings}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'alerts' && (user.role === 'admin' || user.role === 'teacher') && (
            <AlertsModule
              settings={settings}
              lang={lang}
            />
          )}

          {currentTab === 'routine' && (
            <RoutineModule
              settings={settings}
              subjects={subjects}
              teachers={teachers}
              role={user.role}
              defaultClass={user.class_name || 'Class 2'}
              lang={lang}
            />
          )}

          {currentTab === 'homework' && (
            <HomeworkModule
              settings={settings}
              students={students}
              subjects={subjects}
              role={user.role}
              defaultClass={user.class_name}
              lang={lang}
            />
          )}

          {currentTab === 'leaves' && (
            <LeaveModule
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'library' && (
            <LibraryModule
              settings={settings}
              students={students}
              teachers={teachers}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'transport' && (
            <TransportModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'hostel' && (
            <HostelModule
              settings={settings}
              students={students}
              role={user.role}
              lang={lang}
            />
          )}

          {currentTab === 'auditlogs' && user.role === 'admin' && (
            <AuditLogModule lang={lang} />
          )}

          {currentTab === 'settings' && user.role === 'admin' && (
            <SettingsModule
              settings={settings}
              teachers={teachers}
              lang={lang}
              onUpdateSettings={(updated) => setSettings(updated)}
              onRefreshAll={refreshAll}
              onRefreshTeachers={refreshTeachers}
            />
          )}

          {currentTab === 'sheets' && (user.role === 'admin' || user.role === 'teacher') && (
            <GoogleSheetsModule
              settings={settings}
              students={students}
              teachers={teachers}
              subjects={subjects}
              role={user.role}
              lang={lang}
              onRefreshStudents={refreshStudents}
            />
          )}

          {canGoBack && (
            <div className="no-print mt-8 pt-5 border-t border-slate-200 flex items-center justify-start">
              <button
                type="button"
                onClick={handleGoBack}
                className="px-6 py-3 rounded-xl bg-gradient-to-r from-[#0D3440] to-[#145369] hover:from-[#092630] hover:to-[#0f3f50] text-white flex items-center gap-2.5 text-sm font-bold transition-all whitespace-nowrap shadow-md hover:shadow-lg cursor-pointer"
                title={t(lang, 'পিছনে যান', 'Go Back')}
              >
                <ArrowLeft className="w-4.5 h-4.5" />
                <span>{t(lang, 'ফিরে যান (Back)', 'Back')}</span>
              </button>
            </div>
          )}
        </main>
      </div>
      <OfflineIndicator lang={lang} />
      {showOwnerContact && (
        <OwnerContactModal
          contact={ownerContact}
          schoolId={settings.school_id || user.school_id}
          schoolName={settings.school_name}
          planLabel={
            settings.subscription_plan === 'trial'
              ? t(lang, 'ফ্রি ট্রায়াল', 'Free Trial')
              : t(lang, 'পেইড প্ল্যান', 'Paid Plan')
          }
          expiryDate={settings.expiry_date}
          lang={lang}
          onOpenPayQr={user.role === 'admin' ? () => setShowSubPay(true) : undefined}
          onClose={() => setShowOwnerContact(false)}
        />
      )}
      {showSubPay && user.role === 'admin' && (
        <SubscriptionPaymentModal
          lang={lang}
          ownerContact={ownerContact}
          schoolId={settings.school_id || user.school_id}
          schoolName={settings.school_name}
          isSchoolAdmin
          onClose={() => setShowSubPay(false)}
        />
      )}
    </div>
  );
}
