import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  LogIn,
  LogOut,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { apiFetch } from '../lib/api';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signInWithGooglePopup,
  signOutFirebase,
} from '../lib/firebase';
import { t } from '../i18n';
import type { Language, SchoolSettings } from '../types';

interface CloudDatabasePanelProps {
  settings: SchoolSettings;
  lang: Language;
  onRefreshAll: () => Promise<void>;
}

interface CloudBackupItem {
  id: string;
  backupId: string;
  label: string;
  schoolName: string;
  status: string;
  totalRecords: number;
  totalChunks: number;
  tableCounts: Record<string, number>;
  createdAt?: Timestamp | null;
}

const ALLOWED_TABLES = [
  'school_settings',
  'students',
  'teachers',
  'class_sections',
  'subjects',
  'marks',
  'fees',
  'payment_requests',
  'routines',
  'exam_schedules',
  'attendance',
  'teacher_attendance',
  'homework',
  'leave_requests',
  'accounts_ledger',
  'teacher_payroll',
  'notices',
] as const;

const MAX_ROWS_PER_CHUNK = 100;

function sanitizeSchoolId(raw?: string): string {
  const cleaned = String(raw || 'SCH-001')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
  return cleaned || 'SCH-001';
}

function sanitizeFirestoreValue(value: unknown): unknown {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean' || typeof value === 'number') {
    return Number.isNaN(value) ? 0 : value;
  }
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map((v) => sanitizeFirestoreValue(v));
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeFirestoreValue(v);
      }
    }
    return out;
  }
  return String(value);
}

function formatErrorMessage(err: unknown, lang: Language): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  if (raw.includes('Quota exceeded')) {
    return t(
      lang,
      'আজকের ক্লাউড কোটা শেষ হয়ে গেছে। আগামীকাল আবার চেষ্টা করুন।',
      'Daily cloud quota reached. It resets tomorrow (midnight Pacific).'
    );
  }
  if (raw.includes('unauthorized-domain')) {
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    return t(
      lang,
      `এই ডোমেইনটি (${host}) Firebase Authentication-এ অনুমোদিত নয়। Firebase Console → Authentication → Settings → Authorized domains-এ গিয়ে "${host}" যোগ করুন।`,
      `This domain (${host}) is not authorized for Firebase sign-in. Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains.`
    );
  }
  if (raw.includes('popup-blocked')) {
    return t(
      lang,
      'ব্রাউজার পপআপ ব্লক করেছে। দয়া করে পপআপ Allow করে আবার চেষ্টা করুন।',
      'Sign-in popup was blocked by the browser. Please allow popups and try again.'
    );
  }
  if (raw.includes('popup-closed-by-user')) {
    return t(lang, 'গুগল লগইন পপআপ বন্ধ করা হয়েছে।', 'Google sign-in popup was closed.');
  }
  if (raw.includes('permission-denied') || raw.includes('Missing or insufficient permissions')) {
    return t(
      lang,
      'ক্লাউড অ্যাক্সেস অনুমতি পাওয়া যায়নি। ভেরিফায়েড গুগল অ্যাকাউন্ট দিয়ে আবার সাইন ইন করুন।',
      'Permission denied. Please sign in with a verified Google account.'
    );
  }
  return raw.length > 180
    ? t(lang, 'ক্লাউড অপারেশন সম্পন্ন করা যায়নি।', 'Cloud operation failed.')
    : raw;
}

type BackupFrequency = 'manual' | '30s' | '15m' | 'daily' | 'weekly';

function getBackupIntervalMs(freq: BackupFrequency): number {
  switch (freq) {
    case '30s':
      return 30 * 1000;
    case '15m':
      return 15 * 60 * 1000;
    case 'daily':
      return 24 * 60 * 60 * 1000;
    case 'weekly':
      return 7 * 24 * 60 * 60 * 1000;
    default:
      return 0;
  }
}

export default function CloudDatabasePanel({
  settings,
  lang,
  onRefreshAll,
}: CloudDatabasePanelProps) {
  const schoolId = sanitizeSchoolId(settings.school_id);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [backups, setBackups] = useState<CloudBackupItem[]>([]);
  const [label, setLabel] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<'signin' | 'backup' | 'restore' | 'delete' | null>(null);
  const [confirmRestore, setConfirmRestore] = useState<CloudBackupItem | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CloudBackupItem | null>(null);
  const [frequency, setFrequency] = useState<BackupFrequency>(
    settings.cloud_backup_frequency || 'manual'
  );
  const [lastBackupAt, setLastBackupAt] = useState<string>(settings.last_cloud_backup_at || '');
  const [autoBackupEnabled, setAutoBackupEnabled] = useState<boolean>(Boolean(settings.auto_cloud_backup));
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [autoPausedReason, setAutoPausedReason] = useState('');
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const backupInFlightRef = useRef(false);
  const lastBackupAtRef = useRef(lastBackupAt);
  const backupFnRef = useRef<(silent?: boolean) => Promise<void>>(async () => {});

  useEffect(() => {
    lastBackupAtRef.current = lastBackupAt;
  }, [lastBackupAt]);

  useEffect(() => {
    setFrequency(settings.cloud_backup_frequency || 'manual');
    setLastBackupAt(settings.last_cloud_backup_at || '');
    setAutoBackupEnabled(Boolean(settings.auto_cloud_backup));
  }, [settings.cloud_backup_frequency, settings.last_cloud_backup_at, settings.auto_cloud_backup]);

  const isBackupOverdue = (() => {
    const limitMs = getBackupIntervalMs(frequency);
    if (!limitMs) return false;
    if (!lastBackupAt) return true;
    const elapsedMs = Date.now() - new Date(lastBackupAt).getTime();
    if (Number.isNaN(elapsedMs)) return true;
    return elapsedMs >= limitMs;
  })();

  const handleScheduleChange = async (
    nextFreq: BackupFrequency,
    nextAuto = autoBackupEnabled
  ) => {
    setFrequency(nextFreq);
    setAutoBackupEnabled(nextAuto);
    setAutoPausedReason('');
    setSavingSchedule(true);
    try {
      await apiFetch('/api/cloud/schedule', {
        method: 'PUT',
        body: JSON.stringify({
          cloud_backup_frequency: nextFreq,
          auto_cloud_backup: nextAuto ? 1 : 0,
        }),
      });
      setMessage({
        type: 'success',
        text: t(lang, 'ব্যাকআপ শিডিউল সেভ হয়েছে।', 'Backup schedule updated.'),
      });
    } catch (err) {
      setMessage({ type: 'error', text: formatErrorMessage(err, lang) });
    } finally {
      setSavingSchedule(false);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setFbUser(currentUser);
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const loadBackups = useCallback(async () => {
    if (!authReady || !fbUser?.uid) {
      setBackups([]);
      return;
    }
    setLoading(true);
    const colPath = `users/${fbUser.uid}/schools/${schoolId}/backups`;
    try {
      const q = query(
        collection(db, colPath),
        where('ownerUid', '==', fbUser.uid),
        limit(25)
      );
      const snap = await getDocs(q);
      const rows: CloudBackupItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          backupId: String(data.backupId || d.id),
          label: String(data.label || d.id),
          schoolName: String(data.schoolName || ''),
          status: String(data.status || 'completed'),
          totalRecords: Number(data.totalRecords) || 0,
          totalChunks: Number(data.totalChunks) || 0,
          tableCounts: (data.tableCounts as Record<string, number>) || {},
          createdAt: (data.createdAt as Timestamp | null) || null,
        };
      });
      rows.sort((a, b) => {
        const ta = a.createdAt?.toMillis?.() ?? 0;
        const tb = b.createdAt?.toMillis?.() ?? 0;
        return tb - ta;
      });
      setBackups(rows);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.LIST, colPath);
      } catch (wrapped) {
        setMessage({ type: 'error', text: formatErrorMessage(error, lang) });
        void wrapped;
      }
    } finally {
      setLoading(false);
    }
  }, [authReady, fbUser, schoolId, lang]);

  useEffect(() => {
    void loadBackups();
  }, [loadBackups]);

  const handleGoogleSignIn = async () => {
    setBusy('signin');
    setMessage(null);
    try {
      await signInWithGooglePopup();
      setMessage({
        type: 'success',
        text: t(lang, 'গুগল অ্যাকাউন্ট সফলভাবে যুক্ত হয়েছে!', 'Google account connected successfully!'),
      });
    } catch (err) {
      setMessage({ type: 'error', text: formatErrorMessage(err, lang) });
    } finally {
      setBusy(null);
    }
  };

  const handleBackupToCloud = async (silent = false) => {
    if (!fbUser?.uid || backupInFlightRef.current) return;
    backupInFlightRef.current = true;
    if (!silent) {
      setBusy('backup');
      setMessage(null);
    }
    try {
      const exportData = await apiFetch<{
        school_id: string;
        school_name: string;
        academic_session: string;
        tables: Record<string, Array<Record<string, unknown>>>;
      }>('/api/cloud/export');

      const backupId = `bkp_${Date.now()}`;
      const cleanLabel = (
        label.trim() ||
        `${exportData.school_name || schoolId} (${new Date().toISOString().slice(0, 10)})`
      ).slice(0, 120);

      const tableCounts: Record<string, number> = {};
      let totalRecords = 0;
      const chunkDocs: Array<{
        chunkId: string;
        tableName: string;
        chunkIndex: number;
        totalChunks: number;
        rows: Array<Record<string, unknown>>;
      }> = [];

      for (const tableName of ALLOWED_TABLES) {
        const rawRows = Array.isArray(exportData.tables?.[tableName])
          ? exportData.tables[tableName]
          : [];
        tableCounts[tableName] = rawRows.length;
        totalRecords += rawRows.length;
        if (rawRows.length === 0) continue;
        const totalChunks = Math.ceil(rawRows.length / MAX_ROWS_PER_CHUNK);
        for (let i = 0; i < totalChunks; i += 1) {
          const slice = rawRows
            .slice(i * MAX_ROWS_PER_CHUNK, (i + 1) * MAX_ROWS_PER_CHUNK)
            .map((r) => sanitizeFirestoreValue(r) as Record<string, unknown>);
          chunkDocs.push({
            chunkId: `${tableName}_${i}`,
            tableName,
            chunkIndex: i,
            totalChunks,
            rows: slice,
          });
        }
      }

      const schoolPath = `users/${fbUser.uid}/schools/${schoolId}`;
      const schoolRef = doc(db, schoolPath);
      const existingSchoolSnap = await getDoc(schoolRef);
      const nextCount = existingSchoolSnap.exists()
        ? (Number(existingSchoolSnap.data()?.backupCount) || 0) + 1
        : 1;

      const backupPath = `${schoolPath}/backups/${backupId}`;
      const backupRef = doc(db, backupPath);

      // Batch 1: parent school metadata + backup snapshot header + first batch of chunks
      const firstBatch = writeBatch(db);
      firstBatch.set(schoolRef, {
        ownerUid: fbUser.uid,
        schoolId,
        schoolName: String(exportData.school_name || '').slice(0, 160),
        academicSession: String(exportData.academic_session || '').slice(0, 40),
        lastBackupId: backupId,
        backupCount: nextCount,
        updatedAt: serverTimestamp(),
      });
      firstBatch.set(backupRef, {
        ownerUid: fbUser.uid,
        schoolId,
        backupId,
        label: cleanLabel,
        schoolName: String(exportData.school_name || '').slice(0, 160),
        status: 'completed',
        totalRecords,
        totalChunks: chunkDocs.length,
        tableCounts,
        schemaVersion: 1,
        createdAt: serverTimestamp(),
      });

      const firstChunkSlice = chunkDocs.slice(0, 400);
      for (const ch of firstChunkSlice) {
        const chRef = doc(db, `${backupPath}/chunks/${ch.chunkId}`);
        firstBatch.set(chRef, {
          ownerUid: fbUser.uid,
          schoolId,
          backupId,
          tableName: ch.tableName,
          chunkIndex: ch.chunkIndex,
          totalChunks: ch.totalChunks,
          rowCount: ch.rows.length,
          rows: ch.rows,
          createdAt: serverTimestamp(),
        });
      }
      await firstBatch.commit();

      // Additional batches if there are > 400 chunks
      for (let offset = 400; offset < chunkDocs.length; offset += 400) {
        const batch = writeBatch(db);
        const slice = chunkDocs.slice(offset, offset + 400);
        for (const ch of slice) {
          const chRef = doc(db, `${backupPath}/chunks/${ch.chunkId}`);
          batch.set(chRef, {
            ownerUid: fbUser.uid,
            schoolId,
            backupId,
            tableName: ch.tableName,
            chunkIndex: ch.chunkIndex,
            totalChunks: ch.totalChunks,
            rowCount: ch.rows.length,
            rows: ch.rows,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      const completedAt = new Date().toISOString();
      setLastBackupAt(completedAt);
      lastBackupAtRef.current = completedAt;
      apiFetch('/api/cloud/schedule', {
        method: 'PUT',
        body: JSON.stringify({ last_cloud_backup_at: completedAt }),
      }).catch(() => {});

      if (!silent) {
        setLabel('');
        setMessage({
          type: 'success',
          text: t(
            lang,
            `ক্লাউড ব্যাকআপ সম্পন্ন হয়েছে (${totalRecords} টি রেকর্ড সংরক্ষিত)।`,
            `Cloud backup completed (${totalRecords} records saved securely).`
          ),
        });
      }
      await loadBackups();
    } catch (error) {
      const rawErr = error instanceof Error ? error.message : String(error || '');
      const formatted = formatErrorMessage(error, lang);
      if (
        rawErr.includes('Quota exceeded') ||
        rawErr.includes('permission-denied') ||
        rawErr.includes('Missing or insufficient permissions')
      ) {
        setAutoPausedReason(formatted);
      }
      setMessage({ type: 'error', text: formatted });
      try {
        handleFirestoreError(error, OperationType.WRITE, `users/${fbUser.uid}/schools/${schoolId}/backups`);
      } catch {
        // Already surfaced cleanly to UI
      }
    } finally {
      backupInFlightRef.current = false;
      if (!silent) setBusy(null);
    }
  };

  backupFnRef.current = handleBackupToCloud;

  useEffect(() => {
    const intervalMs = getBackupIntervalMs(frequency);
    if (!authReady || !fbUser?.uid || !autoBackupEnabled || !intervalMs || autoPausedReason) {
      return;
    }

    const maybeRunAutoBackup = () => {
      if (backupInFlightRef.current) return;
      const lastStr = lastBackupAtRef.current;
      const lastMs = lastStr ? new Date(lastStr).getTime() : 0;
      const elapsed = lastMs && !Number.isNaN(lastMs) ? Date.now() - lastMs : intervalMs;
      if (elapsed >= intervalMs) {
        void backupFnRef.current(true);
      }
    };

    maybeRunAutoBackup();
    const tickMs = Math.min(intervalMs, 15000);
    const timer = window.setInterval(maybeRunAutoBackup, tickMs);
    return () => window.clearInterval(timer);
  }, [authReady, fbUser?.uid, autoBackupEnabled, frequency, autoPausedReason]);

  const handleRestoreBackup = async (item: CloudBackupItem) => {
    if (!fbUser?.uid) return;
    setBusy('restore');
    setMessage(null);
    const chunksPath = `users/${fbUser.uid}/schools/${schoolId}/backups/${item.backupId}/chunks`;
    try {
      const q = query(
        collection(db, chunksPath),
        where('ownerUid', '==', fbUser.uid),
        limit(500)
      );
      const snap = await getDocs(q);
      const grouped = new Map<string, Array<{ idx: number; rows: Array<Record<string, unknown>> }>>();
      for (const d of snap.docs) {
        const data = d.data();
        const tName = String(data.tableName || '');
        if (!tName) continue;
        const arr = grouped.get(tName) || [];
        arr.push({
          idx: Number(data.chunkIndex) || 0,
          rows: Array.isArray(data.rows) ? (data.rows as Array<Record<string, unknown>>) : [],
        });
        grouped.set(tName, arr);
      }

      const tables: Record<string, Array<Record<string, unknown>>> = {};
      for (const tName of ALLOWED_TABLES) {
        const chunks = grouped.get(tName) || [];
        chunks.sort((a, b) => a.idx - b.idx);
        const merged: Array<Record<string, unknown>> = [];
        for (const ch of chunks) merged.push(...ch.rows);
        if (chunks.length > 0 || (item.tableCounts[tName] ?? 0) === 0) {
          tables[tName] = merged;
        }
      }

      await apiFetch('/api/cloud/restore', {
        method: 'POST',
        body: JSON.stringify({ tables }),
      });
      setConfirmRestore(null);
      await onRefreshAll();
      setMessage({
        type: 'success',
        text: t(
          lang,
          'ক্লাউড থেকে সব তথ্য সফলভাবে রিস্টোর হয়েছে! আগের স্থানীয় ছবি ও পাসওয়ার্ড সুরক্ষিত রাখা হয়েছে।',
          'All records restored from Cloud Firestore! Local photos and passwords were preserved.'
        ),
      });
    } catch (error) {
      setMessage({ type: 'error', text: formatErrorMessage(error, lang) });
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteBackup = async (item: CloudBackupItem) => {
    if (!fbUser?.uid) return;
    setBusy('delete');
    setMessage(null);
    const backupPath = `users/${fbUser.uid}/schools/${schoolId}/backups/${item.backupId}`;
    try {
      const q = query(
        collection(db, `${backupPath}/chunks`),
        where('ownerUid', '==', fbUser.uid),
        limit(500)
      );
      const snap = await getDocs(q);
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + 400)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
      await deleteDoc(doc(db, backupPath));
      setConfirmDelete(null);
      setBackups((prev) => prev.filter((b) => b.backupId !== item.backupId));
      setMessage({
        type: 'success',
        text: t(lang, 'ক্লাউড ব্যাকআপ মুছে ফেলা হয়েছে।', 'Cloud backup deleted.'),
      });
    } catch (error) {
      setMessage({ type: 'error', text: formatErrorMessage(error, lang) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-sky-50 border border-sky-200 flex items-center justify-center">
            <Cloud className="w-5 h-5 text-sky-700" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-950">
              {t(lang, 'ক্লাউড ডাটাবেজ ব্যাকআপ ও সিঙ্ক (Cloud Firestore)', 'Cloud Database Backup & Sync')}
            </h3>
            <p className="text-xs text-slate-500">
              {t(
                lang,
                'গুগল অ্যাকাউন্ট দিয়ে স্কুলের সব রেকর্ড নিরাপদে ক্লাউডে সংরক্ষণ ও যেকোনো ডিভাইস থেকে রিস্টোর করুন।',
                'Back up all school records securely to the cloud and restore anytime across devices.'
              )}
            </p>
          </div>
        </div>

        {authReady && fbUser && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-slate-700 bg-slate-100 px-2.5 py-1.5 rounded-lg truncate max-w-[200px]">
              {fbUser.email || fbUser.displayName}
            </span>
            <button
              type="button"
              onClick={() => signOutFirebase().catch(() => {})}
              className="px-2.5 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50 text-slate-700 inline-flex items-center gap-1"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t(lang, 'বের হন', 'Sign Out')}</span>
            </button>
          </div>
        )}
      </div>

      {message && (
        <div
          className={`px-3.5 py-2.5 rounded-lg border text-xs font-medium ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {!authReady ? (
        <div className="text-xs text-slate-500 py-4 text-center">
          {t(lang, 'ক্লাউড সংযোগ প্রস্তুত হচ্ছে...', 'Initializing cloud connection...')}
        </div>
      ) : !fbUser ? (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-slate-600 max-w-xl">
            {t(
              lang,
              'ক্লাউড ব্যাকআপ নিতে ও রিস্টোর করতে আপনার গুগল অ্যাকাউন্ট দিয়ে একবার সাইন ইন করুন। ব্যাকআপগুলো সম্পূর্ণ ব্যক্তিগত এবং শুধুমাত্র আপনার অ্যাকাউন্টেই সংরক্ষিত থাকে।',
              'Sign in with Google to create private cloud backups and restore your school records across sessions.'
            )}
          </p>
          <button
            type="button"
            disabled={busy === 'signin'}
            onClick={handleGoogleSignIn}
            className="px-4 py-2.5 text-xs font-semibold bg-sky-700 text-white rounded-lg hover:bg-sky-800 disabled:opacity-50 inline-flex items-center justify-center gap-2 shrink-0"
          >
            <LogIn className="w-4 h-4" />
            <span>
              {busy === 'signin'
                ? t(lang, 'যুক্ত হচ্ছে...', 'Connecting...')
                : t(lang, 'গুগল দিয়ে যুক্ত করুন', 'Connect Google Account')}
            </span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Backup Schedule & Status */}
          <div className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs ${
            isBackupOverdue
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-slate-50 border-slate-200 text-slate-700'
          }`}>
            <div className="space-y-0.5">
              <div className="font-semibold flex items-center gap-2">
                <span>{t(lang, 'ব্যাকআপ শিডিউল ও স্ট্যাটাস:', 'Backup Schedule & Status:')}</span>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                  isBackupOverdue
                    ? 'bg-amber-200 text-amber-900'
                    : 'bg-emerald-100 text-emerald-800'
                }`}>
                  {isBackupOverdue
                    ? t(lang, 'ব্যাকআপ নেওয়া বাকি', 'Backup Due')
                    : t(lang, 'আপডেটেড', 'Up to Date')}
                </span>
              </div>
              <div className="text-[11px] opacity-80">
                {t(lang, 'সর্বশেষ ক্লাউড ব্যাকআপ:', 'Last Cloud Backup:')}{' '}
                {lastBackupAt ? new Date(lastBackupAt).toLocaleString('en-IN') : t(lang, 'এখনো নেওয়া হয়নি', 'Never')}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={frequency}
                disabled={savingSchedule}
                onChange={(e) => void handleScheduleChange(e.target.value as BackupFrequency)}
                className="px-2.5 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white"
              >
                <option value="manual">{t(lang, 'ম্যানুয়াল ব্যাকআপ', 'Manual Only')}</option>
                <option value="30s">{t(lang, 'প্রতি ৩০ সেকেন্ড', 'Every 30 Seconds')}</option>
                <option value="15m">{t(lang, 'প্রতি ১৫ মিনিট', 'Every 15 Minutes')}</option>
                <option value="daily">{t(lang, 'প্রতিদিন', 'Daily')}</option>
                <option value="weekly">{t(lang, 'সাপ্তাহিক', 'Weekly')}</option>
              </select>
              {frequency !== 'manual' && (
                <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white cursor-pointer text-[11px] font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={autoBackupEnabled}
                    disabled={savingSchedule}
                    onChange={(e) => void handleScheduleChange(frequency, e.target.checked)}
                    className="rounded"
                  />
                  <span>{t(lang, 'অটো ব্যাকআপ', 'Auto-Backup')}</span>
                </label>
              )}
              {isBackupOverdue && busy === null && (
                <button
                  type="button"
                  onClick={() => void handleBackupToCloud(false)}
                  className="px-2.5 py-1.5 rounded-lg bg-amber-700 text-white text-[11px] font-semibold cursor-pointer"
                >
                  {t(lang, 'এখনই নিন', 'Run Now')}
                </button>
              )}
            </div>
          </div>

          {(frequency === '30s' || frequency === '15m') && (
            <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              {frequency === '30s'
                ? t(
                    lang,
                    'নোট: প্রতি ৩০ সেকেন্ডের অটো ব্যাকআপ শুধুমাত্র এই প্যানেল খোলা থাকলে চলবে এবং ফ্রি Firebase কোটা দ্রুত শেষ হতে পারে। নিয়মিত ব্যবহারের জন্য ১৫ মিনিট বা প্রতিদিন বেছে নেওয়া ভালো।',
                    'Note: 30-second auto-backup runs while this panel stays open and can consume daily Firestore free-tier write quota quickly. Consider 15 minutes or daily for regular use.'
                  )
                : t(
                    lang,
                    'নোট: প্রতি ১৫ মিনিটের অটো ব্যাকআপ এই প্যানেল খোলা থাকা অবস্থায় স্বয়ংক্রিয়ভাবে চলবে।',
                    'Note: 15-minute auto-backup runs automatically while this panel remains open.'
                  )}
            </p>
          )}

          {autoPausedReason && (
            <div className="text-[11px] text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span>{t(lang, 'অটো ব্যাকআপ সাময়িক বন্ধ:', 'Auto-backup paused:')} {autoPausedReason}</span>
              <button
                type="button"
                onClick={() => setAutoPausedReason('')}
                className="font-semibold underline cursor-pointer"
              >
                {t(lang, 'পুনরায় চালু', 'Resume')}
              </button>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              maxLength={120}
              placeholder={t(
                lang,
                'ব্যাকআপের নাম (ঐচ্ছিক, যেমন: মার্চ ২০২৬ ব্যাকআপ)',
                'Backup label (optional, e.g. End of Term Backup)'
              )}
              className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
            />
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleBackupToCloud(false)}
              className="px-4 py-2 text-xs font-semibold bg-sky-700 text-white rounded-lg hover:bg-sky-800 disabled:opacity-50 inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <CloudUpload className="w-4 h-4" />
              <span>
                {busy === 'backup'
                  ? t(lang, 'ব্যাকআপ হচ্ছে...', 'Backing up...')
                  : t(lang, 'ক্লাউডে ব্যাকআপ নিন', 'Backup to Cloud')}
              </span>
            </button>
            <button
              type="button"
              disabled={loading || busy !== null}
              onClick={() => void loadBackups()}
              className="px-3 py-2 text-xs font-semibold border border-slate-200 bg-white text-slate-700 rounded-lg hover:bg-slate-50 inline-flex items-center justify-center gap-1 shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>{t(lang, 'রিফ্রেশ', 'Refresh')}</span>
            </button>
          </div>

          <div className="border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">{t(lang, 'ব্যাকআপের নাম', 'Snapshot Label')}</th>
                    <th className="text-center px-3 py-2.5 font-semibold">{t(lang, 'মোট রেকর্ড', 'Records')}</th>
                    <th className="text-left px-3 py-2.5 font-semibold">{t(lang, 'সময়', 'Saved At')}</th>
                    <th className="text-right px-4 py-2.5 font-semibold">{t(lang, 'অ্যাকশন', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        {t(lang, 'লোড হচ্ছে...', 'Loading snapshots...')}
                      </td>
                    </tr>
                  ) : backups.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        {t(
                          lang,
                          'এখনও কোনো ক্লাউড ব্যাকআপ নেই। উপরের বোতামে ক্লিক করে প্রথম ব্যাকআপ নিন।',
                          'No cloud backups yet. Click "Backup to Cloud" to create your first snapshot.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    backups.map((item) => (
                      <tr key={item.backupId} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5 font-semibold text-slate-900">{item.label}</td>
                        <td className="px-3 py-2.5 text-center font-mono text-slate-700">
                          {item.totalRecords}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {item.createdAt?.toDate ? item.createdAt.toDate().toLocaleString() : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-2">
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => setConfirmRestore(item)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded hover:bg-emerald-100 inline-flex items-center gap-1"
                          >
                            <CloudDownload className="w-3 h-3" />
                            <span>{t(lang, 'রিস্টোর', 'Restore')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy !== null}
                            onClick={() => setConfirmDelete(item)}
                            className="p-1 text-red-600 hover:bg-red-50 rounded inline-flex align-middle"
                            title={t(lang, 'মুছে ফেলুন', 'Delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <p className="text-[11px] text-slate-500">
            {t(
              lang,
              'নোট: দ্রুত ও নিরাপদ সংরক্ষণের জন্য ছাত্রছাত্রী ও শিক্ষকদের ছবিগুলো ক্লাউডে আপলোড না করে শুধুমাত্র তথ্য সংরক্ষণ করা হয়। রিস্টোর করলে স্থানীয় ছবি ও পাসওয়ার্ড মুছে যাবে না।',
              'Note: Only structured school records are stored in the cloud (images and password hashes are excluded). Restoring preserves any existing local photos and passwords.'
            )}
          </p>
        </div>
      )}

      {/* Confirm Restore Modal */}
      {confirmRestore && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl">
            <h4 className="text-sm font-bold text-slate-950">
              {t(lang, 'ক্লাউড থেকে রিস্টোর নিশ্চিত করুন', 'Confirm Cloud Restore')}
            </h4>
            <p className="text-xs text-slate-600">
              {t(
                lang,
                `"${confirmRestore.label}" (${confirmRestore.totalRecords} টি রেকর্ড) বর্তমান স্কুলে রিস্টোর করতে চান?`,
                `Restore "${confirmRestore.label}" (${confirmRestore.totalRecords} records) into this school?`
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRestore(null)}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={busy === 'restore'}
                onClick={() => void handleRestoreBackup(confirmRestore)}
                className="px-3 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50"
              >
                {busy === 'restore' ? t(lang, 'রিস্টোর হচ্ছে...', 'Restoring...') : t(lang, 'রিস্টোর করুন', 'Restore')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Delete Modal */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-sm w-full p-5 space-y-4 shadow-xl">
            <h4 className="text-sm font-bold text-slate-950">
              {t(lang, 'ব্যাকআপ মুছে ফেলুন', 'Delete Cloud Backup')}
            </h4>
            <p className="text-xs text-slate-600">
              {t(
                lang,
                `"${confirmDelete.label}" ব্যাকআপটি ক্লাউড থেকে স্থায়ীভাবে মুছে ফেলতে চান?`,
                `Permanently delete "${confirmDelete.label}" from Cloud Firestore?`
              )}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg hover:bg-slate-50"
              >
                {t(lang, 'বাতিল', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={busy === 'delete'}
                onClick={() => void handleDeleteBackup(confirmDelete)}
                className="px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50"
              >
                {busy === 'delete' ? t(lang, 'মুছে ফেলা হচ্ছে...', 'Deleting...') : t(lang, 'মুছে ফেলুন', 'Delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
