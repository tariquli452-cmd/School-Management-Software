import { useEffect, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  MessageCircle,
  Printer,
  QrCode,
  Receipt,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { downloadElementAsA4Pdf, handleSmartPrint } from '../lib/printPdf';
import { t } from '../i18n';
import { getSafeOwnerWhatsAppHref, type OwnerContactInfo } from './OwnerContactModal';
import type {
  Language,
  SubscriptionBillingConfig,
  SubscriptionPaymentRequest,
} from '../types';

interface SubscriptionPaymentModalProps {
  lang: Language;
  ownerContact: OwnerContactInfo;
  schoolId?: string;
  schoolName?: string;
  isSchoolAdmin?: boolean;
  onClose: () => void;
}

type CycleId = 'monthly' | 'half_yearly' | 'yearly';

const EMPTY_BILLING: SubscriptionBillingConfig = {
  currency: 'INR',
  monthly_fee: 0,
  half_yearly_fee: 0,
  yearly_fee: 0,
  upi_id: '',
  upi_payee_name: '',
  qr_image_url: '',
  payment_note: '',
};

function currencySymbol(cur: 'INR' | 'BDT'): string {
  return cur === 'BDT' ? '৳' : '₹';
}

function getCurrentMonthInput(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(ym: string): string {
  if (/^\d{4}-\d{2}$/.test(ym)) {
    const [y, m] = ym.split('-').map(Number);
    return new Date(Date.UTC(y, Math.max(0, m - 1), 1)).toLocaleDateString('en-US', {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
  }
  return ym || new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export default function SubscriptionPaymentModal({
  lang,
  ownerContact,
  schoolId,
  schoolName,
  isSchoolAdmin = false,
  onClose,
}: SubscriptionPaymentModalProps) {
  const receiptRef = useRef<HTMLDivElement>(null);
  const [billing, setBilling] = useState<SubscriptionBillingConfig>(EMPTY_BILLING);
  const [customFee, setCustomFee] = useState(0);
  const [schoolCycle, setSchoolCycle] = useState<CycleId>('yearly');
  const [selectedCycle, setSelectedCycle] = useState<CycleId>('yearly');
  const [expiryDate, setExpiryDate] = useState('');
  const [payments, setPayments] = useState<SubscriptionPaymentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const [paymentMonth, setPaymentMonth] = useState<string>(getCurrentMonthInput());
  const [manualAmount, setManualAmount] = useState('');
  const [payerNote, setPayerNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedUpi, setCopiedUpi] = useState(false);
  const [activeReceipt, setActiveReceipt] = useState<SubscriptionPaymentRequest | null>(null);
  const [printing, setPrinting] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        if (isSchoolAdmin) {
          const data = await apiFetch<{
            subscription_fee: number;
            billing_cycle: CycleId;
            expiry_date: string;
            billing: SubscriptionBillingConfig;
            payments: SubscriptionPaymentRequest[];
          }>('/api/subscription/my-payments');
          if (!active) return;
          setBilling(data.billing || EMPTY_BILLING);
          const fee = Number(data.subscription_fee) || 0;
          setCustomFee(fee);
          const cyc: CycleId =
            data.billing_cycle === 'monthly' || data.billing_cycle === 'half_yearly'
              ? data.billing_cycle
              : 'yearly';
          setSchoolCycle(cyc);
          setSelectedCycle(cyc);
          setExpiryDate(data.expiry_date || '');
          setPayments(Array.isArray(data.payments) ? data.payments : []);
        } else {
          const cfg = await fetch('/api/public/subscription-billing', { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          if (!active) return;
          if (cfg) setBilling(cfg as SubscriptionBillingConfig);
        }
      } catch {
        const cfg = await fetch('/api/public/subscription-billing', { cache: 'no-store' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null);
        if (active && cfg) setBilling(cfg as SubscriptionBillingConfig);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [isSchoolAdmin]);

  const getPlanAmount = (cycle: CycleId): number => {
    if (customFee > 0 && cycle === schoolCycle) return customFee;
    if (cycle === 'monthly') return Number(billing.monthly_fee) || 0;
    if (cycle === 'half_yearly') return Number(billing.half_yearly_fee) || 0;
    return Number(billing.yearly_fee) || 0;
  };

  const activeAmount = getPlanAmount(selectedCycle);
  const payableAmount = activeAmount > 0 ? activeAmount : Number(manualAmount) || 0;
  const sym = currencySymbol(billing.currency);
  const formattedSelectedMonth = formatMonthLabel(paymentMonth);

  const upiUri = (() => {
    const upi = billing.upi_id.trim();
    if (!upi) return '';
    const params = new URLSearchParams();
    params.set('pa', upi);
    if (billing.upi_payee_name.trim()) params.set('pn', billing.upi_payee_name.trim());
    if (payableAmount > 0) params.set('am', payableAmount.toFixed(2));
    params.set('cu', 'INR');
    params.set('tn', `Sub ${schoolId || 'School'} ${formattedSelectedMonth}`);
    return `upi://pay?${params.toString()}`;
  })();

  useEffect(() => {
    let active = true;
    if (!upiUri || billing.currency === 'BDT') {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(upiUri, { width: 220, margin: 1 })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [upiUri, billing.currency]);

  const handleSubmitPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!isSchoolAdmin) return;
    setMessage(null);
    if (payableAmount <= 0) {
      setMessage({
        type: 'error',
        text: t(lang, 'সঠিক পেমেন্টের পরিমাণ লিখুন।', 'Please enter a valid payment amount.'),
      });
      return;
    }
    if (!paymentMonth) {
      setMessage({
        type: 'error',
        text: t(lang, 'কোন মাসের পেমেন্ট করছেন তা নির্বাচন করুন।', 'Please select the payment month.'),
      });
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch<SubscriptionPaymentRequest>('/api/subscription/payments', {
        method: 'POST',
        body: JSON.stringify({
          billing_cycle: selectedCycle,
          payment_month: paymentMonth,
          amount: payableAmount,
          payer_note: payerNote.trim(),
        }),
      });
      setPayments((prev) => [created, ...prev]);
      setPayerNote('');
      setActiveReceipt(created);
      setMessage({
        type: 'success',
        text: t(
          lang,
          'পেমেন্ট রিসিট তৈরি হয়েছে! নিচ থেকে প্রিন্ট বা PDF ডাউনলোড করে রাখুন।',
          'Payment receipt generated! Print or download it below.'
        ),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : t(lang, 'জমা দেওয়া যায়নি।', 'Failed to submit payment.'),
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (!activeReceipt) return;
    setPrinting(true);
    try {
      const refCode = activeReceipt.receipt_no || activeReceipt.transaction_ref || `SUB-${activeReceipt.id}`;
      await handleSmartPrint(receiptRef.current, `subscription_receipt_${refCode}.pdf`);
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadReceiptPdf = async () => {
    if (!activeReceipt || !receiptRef.current) return;
    setPrinting(true);
    try {
      const refCode = activeReceipt.receipt_no || activeReceipt.transaction_ref || `SUB-${activeReceipt.id}`;
      await downloadElementAsA4Pdf(receiptRef.current, `subscription_receipt_${refCode}.pdf`);
    } finally {
      setPrinting(false);
    }
  };

  const hasQr = Boolean(billing.qr_image_url || qrDataUrl);
  const waNumber = (ownerContact.whatsapp || ownerContact.phone || '').trim();
  const receiptNoForWa = activeReceipt?.receipt_no || activeReceipt?.transaction_ref || '';
  const monthForWa = activeReceipt?.payment_month || formattedSelectedMonth;
  const waNotifyMsg = t(
    lang,
    `আসসালামু আলাইকুম / নমস্কার,\n"${schoolName || schoolId || 'School'}" (${schoolId || '-'}) স্কুলের সাবস্ক্রিপশন পেমেন্ট করেছি।\nমাস: ${monthForWa}\nপ্ল্যান: ${activeReceipt?.plan_label || selectedCycle}\nপরিমাণ: ${sym}${activeReceipt?.amount ?? payableAmount}\n${receiptNoForWa ? `রিসিট নং: ${receiptNoForWa}\n` : ''}অনুগ্রহ করে যাচাই করে অনুমোদন দিন।`,
    `Hello,\nI completed the subscription payment for "${schoolName || schoolId || 'School'}" (${schoolId || '-'}).\nMonth: ${monthForWa}\nPlan: ${activeReceipt?.plan_label || selectedCycle}\nAmount: ${sym}${activeReceipt?.amount ?? payableAmount}\n${receiptNoForWa ? `Receipt No: ${receiptNoForWa}\n` : ''}Please verify and activate.`
  );
  const waNotifyUrl = getSafeOwnerWhatsAppHref(waNumber, waNotifyMsg);

  const cycleCards: Array<{ id: CycleId; label: string; days: string; fee: number; isCustom: boolean }> = [
    {
      id: 'monthly',
      label: t(lang, 'মাসিক প্ল্যান', 'Monthly'),
      days: t(lang, '৩০ দিন', '30 Days'),
      fee: getPlanAmount('monthly'),
      isCustom: customFee > 0 && schoolCycle === 'monthly',
    },
    {
      id: 'half_yearly',
      label: t(lang, '৬ মাসের প্ল্যান', 'Half-Yearly'),
      days: t(lang, '১৮০ দিন', '180 Days'),
      fee: getPlanAmount('half_yearly'),
      isCustom: customFee > 0 && schoolCycle === 'half_yearly',
    },
    {
      id: 'yearly',
      label: t(lang, 'বার্ষিক প্ল্যান', 'Yearly'),
      days: t(lang, '৩৬৫ দিন', '365 Days'),
      fee: getPlanAmount('yearly'),
      isCustom: customFee > 0 && schoolCycle === 'yearly',
    },
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        <div className="no-print px-5 py-4 bg-slate-950 text-white flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              {activeReceipt ? <Receipt className="w-5 h-5 text-white" /> : <QrCode className="w-5 h-5 text-white" />}
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">
                {activeReceipt
                  ? t(lang, 'সাবস্ক্রিপশন পেমেন্ট রিসিট', 'Subscription Payment Receipt')
                  : t(lang, 'সাবস্ক্রিপশন প্ল্যান ও QR পেমেন্ট', 'Subscription Plans & QR Payment')}
              </h3>
              <p className="text-[11px] text-slate-300">
                {schoolName ? `${schoolName} (${schoolId || '-'})` : t(lang, 'QR কোড স্ক্যান করে পেমেন্ট করুন', 'Scan QR code to pay subscription fee')}
                {expiryDate ? ` · ${t(lang, 'মেয়াদ:', 'Expiry:')} ${expiryDate}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto">
          {loading ? (
            <div className="py-10 text-center text-xs text-slate-500">
              {t(lang, 'লোড হচ্ছে...', 'Loading subscription details...')}
            </div>
          ) : activeReceipt ? (
            /* Printable Instant Receipt View */
            <div className="space-y-4">
              {message && (
                <div
                  className={`no-print px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
                    message.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {message.text}
                </div>
              )}

              <div
                ref={receiptRef}
                className="bg-white border-2 border-slate-900 rounded-xl p-6 space-y-5 text-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-slate-200 pb-4">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-700">
                      {t(lang, 'পেমেন্ট রিসিট', 'Payment Receipt')}
                    </p>
                    <h4 className="text-lg font-extrabold text-slate-950 mt-0.5">
                      {ownerContact.name || t(lang, 'স্কুল ম্যানেজমেন্ট সফটওয়্যার', 'School Management Software')}
                    </h4>
                    {ownerContact.phone && (
                      <p className="text-[11px] text-slate-600">{ownerContact.phone}</p>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] font-semibold uppercase text-slate-500">
                      {t(lang, 'রিসিট নং', 'Receipt No')}
                    </div>
                    <div className="font-mono font-extrabold text-sm text-slate-950">
                      {activeReceipt.receipt_no || activeReceipt.transaction_ref || `SUB-${activeReceipt.id}`}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {new Date(activeReceipt.created_at).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3.5">
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                      {t(lang, 'স্কুলের নাম', 'School Name')}
                    </span>
                    <span className="font-bold text-slate-950">{activeReceipt.school_name || schoolName || '-'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                      {t(lang, 'স্কুল আইডি', 'School ID')}
                    </span>
                    <span className="font-mono font-bold text-slate-950">{activeReceipt.school_id || schoolId || '-'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                      {t(lang, 'কোন মাসের পেমেন্ট', 'Payment Month')}
                    </span>
                    <span className="font-bold text-emerald-800">
                      {activeReceipt.payment_month || formatMonthLabel(activeReceipt.created_at.slice(0, 7))}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase font-semibold text-slate-500 block">
                      {t(lang, 'প্ল্যান ও মেয়াদ', 'Plan & Duration')}
                    </span>
                    <span className="font-semibold text-slate-950">
                      {activeReceipt.plan_label} ({activeReceipt.days_requested} {t(lang, 'দিন', 'days')})
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between border-y border-slate-300 py-3.5">
                  <div>
                    <div className="text-xs font-semibold text-slate-600">
                      {t(lang, 'পরিশোধিত পরিমাণ', 'Amount')}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {t(lang, 'পদ্ধতি: QR কোড / অনলাইন পেমেন্ট', 'Method: QR Code / Online Payment')}
                    </div>
                  </div>
                  <div className="text-2xl font-extrabold font-mono text-emerald-800 tabular-nums">
                    {sym}{Number(activeReceipt.amount).toLocaleString('en-IN')}
                  </div>
                </div>

                {activeReceipt.payer_note && (
                  <div className="text-xs text-slate-700">
                    <span className="font-semibold">{t(lang, 'নোট:', 'Note:')}</span> {activeReceipt.payer_note}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span
                    className={`px-3 py-1 rounded-full text-[11px] font-bold inline-flex items-center gap-1.5 border ${
                      activeReceipt.status === 'approved'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : activeReceipt.status === 'rejected'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}
                  >
                    {activeReceipt.status === 'approved' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : activeReceipt.status === 'rejected' ? (
                      <XCircle className="w-3.5 h-3.5" />
                    ) : (
                      <Clock className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {activeReceipt.status === 'approved'
                        ? t(lang, 'অনুমোদিত / ভেরিফাইড', 'Approved & Verified')
                        : activeReceipt.status === 'rejected'
                        ? t(lang, 'বাতিল', 'Rejected')
                        : t(lang, 'যাচাই বাকি (Pending Verification)', 'Pending Verification')}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {t(lang, 'কম্পিউটার জেনারেটেড রিসিট', 'Computer Generated Receipt')}
                  </span>
                </div>

                {activeReceipt.status === 'pending' && (
                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    {t(
                      lang,
                      'সুপার অ্যাডমিন পেমেন্ট যাচাই করে অনুমোদন দিলে আপনার স্কুলের মেয়াদ স্বয়ংক্রিয়ভাবে আপডেট হয়ে যাবে।',
                      'Your school subscription validity will be updated automatically once the Super Admin verifies this payment.'
                    )}
                  </p>
                )}
              </div>

              <div className="no-print flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setActiveReceipt(null);
                    setMessage(null);
                  }}
                  className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>{t(lang, 'ফিরে যান', 'Back')}</span>
                </button>
                <div className="flex flex-wrap items-center gap-2">
                  {waNotifyUrl && (
                    <a
                      href={waNotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-2 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{t(lang, 'WhatsApp-এ জানান', 'Notify on WhatsApp')}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    disabled={printing}
                    onClick={() => void handleDownloadReceiptPdf()}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t(lang, 'PDF', 'PDF')}</span>
                  </button>
                  <button
                    type="button"
                    disabled={printing}
                    onClick={() => void handlePrintReceipt()}
                    className="px-4 py-2 rounded-lg bg-[#0D3440] hover:bg-[#092730] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>{t(lang, 'রিসিট প্রিন্ট করুন', 'Print Receipt')}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {message && (
                <div
                  className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
                    message.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {message.text}
                </div>
              )}

              {/* Plan Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {cycleCards.map((c) => {
                  const selected = selectedCycle === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedCycle(c.id)}
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        selected
                          ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500'
                          : 'border-slate-200 bg-white hover:border-slate-400'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-slate-900">{c.label}</span>
                        {c.isCustom && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                            {t(lang, 'নির্ধারিত', 'Fixed')}
                          </span>
                        )}
                      </div>
                      <div className="mt-1.5 text-lg font-extrabold text-emerald-800 tabular-nums">
                        {c.fee > 0 ? `${sym}${c.fee.toLocaleString('en-IN')}` : t(lang, 'কাস্টম', 'Custom')}
                      </div>
                      <div className="text-[11px] text-slate-500">{c.days}</div>
                    </button>
                  );
                })}
              </div>

              {/* QR Display & Instructions */}
              <div className="grid grid-cols-1 md:grid-cols-[230px_1fr] gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex flex-col items-center justify-center gap-2">
                  {billing.qr_image_url ? (
                    <img
                      src={billing.qr_image_url}
                      alt="Payment QR Code"
                      className="w-48 h-48 object-contain rounded-xl border border-slate-200 bg-white p-2"
                    />
                  ) : qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt="UPI Payment QR Code"
                      className="w-48 h-48 object-contain rounded-xl border border-slate-200 bg-white p-2"
                    />
                  ) : (
                    <div className="w-48 h-48 rounded-xl border border-dashed border-slate-300 bg-white flex flex-col items-center justify-center text-center p-4 text-xs text-slate-500 gap-2">
                      <QrCode className="w-8 h-8 text-slate-300" />
                      <span>
                        {t(
                          lang,
                          'সুপার অ্যাডমিন এখনো QR কোড বা UPI আইডি যোগ করেননি।',
                          'Payment QR code has not been configured yet.'
                        )}
                      </span>
                    </div>
                  )}

                  {billing.upi_id && upiUri && billing.currency === 'INR' && (
                    <a
                      href={upiUri}
                      className="w-full px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>{t(lang, 'UPI অ্যাপে পেমেন্ট করুন', 'Open UPI App')}</span>
                    </a>
                  )}
                </div>

                <div className="space-y-3 text-xs">
                  <div>
                    <div className="text-[11px] font-semibold text-slate-500">
                      {t(lang, 'প্রদেয় পরিমাণ', 'Amount Payable')}
                    </div>
                    <div className="text-2xl font-extrabold text-slate-950 tabular-nums">
                      {payableAmount > 0
                        ? `${sym}${payableAmount.toLocaleString('en-IN')}`
                        : t(lang, 'নিচে পরিমাণ লিখুন', 'Enter amount below')}
                    </div>
                    <div className="text-[11px] text-emerald-800 font-semibold mt-0.5 inline-flex items-center gap-1">
                      <CalendarDays className="w-3.5 h-3.5" />
                      <span>{t(lang, 'মাস:', 'Month:')} {formattedSelectedMonth}</span>
                    </div>
                  </div>

                  {billing.upi_id && (
                    <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
                      <div className="min-w-0">
                        <div className="text-[10px] font-semibold text-slate-500">
                          {billing.upi_payee_name || 'UPI ID'}
                        </div>
                        <div className="font-mono font-bold text-slate-900 truncate">{billing.upi_id}</div>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(billing.upi_id);
                            setCopiedUpi(true);
                            window.setTimeout(() => setCopiedUpi(false), 1800);
                          } catch {
                            // ignore
                          }
                        }}
                        className="px-2 py-1 rounded border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {copiedUpi ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedUpi ? t(lang, 'কপি', 'Copied') : t(lang, 'কপি', 'Copy')}</span>
                      </button>
                    </div>
                  )}

                  {billing.payment_note && (
                    <p className="text-[11px] text-slate-700 bg-white border border-slate-200 rounded-xl px-3 py-2 whitespace-pre-line leading-relaxed">
                      {billing.payment_note}
                    </p>
                  )}

                  {waNotifyUrl && (
                    <a
                      href={waNotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-bold"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{t(lang, 'WhatsApp-এ জানান', 'Notify on WhatsApp')}</span>
                    </a>
                  )}
                </div>
              </div>

              {/* Submit Payment Confirmation Form (School Admin only - NO UTR required!) */}
              {isSchoolAdmin && (
                <form onSubmit={handleSubmitPayment} className="rounded-2xl border border-slate-200 p-4 space-y-3">
                  <h4 className="text-xs font-bold text-slate-950">
                    {t(lang, 'পেমেন্ট করে সাথে সাথে রিসিট তৈরি করুন', 'Confirm Payment & Generate Receipt')}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {t(
                      lang,
                      'UTR বা ট্রানজেকশন আইডি লাগবে না। মাস বেছে নিয়ে বাটনে ক্লিক করলেই প্রিন্টযোগ্য পেমেন্ট রিসিট তৈরি হয়ে যাবে।',
                      'No UTR or screenshot required. Just select the month and generate your printable payment receipt.'
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t(lang, 'কোন মাসের পেমেন্ট *', 'Payment Month *')}
                      </label>
                      <input
                        type="month"
                        required
                        value={paymentMonth}
                        onChange={(e) => setPaymentMonth(e.target.value)}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                    {activeAmount <= 0 ? (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {t(lang, `পরিমাণ (${sym}) *`, `Amount (${sym}) *`)}
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={manualAmount}
                          onChange={(e) => setManualAmount(e.target.value)}
                          placeholder="1500"
                          className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                          {t(lang, 'নোট (ঐচ্ছিক)', 'Note (Optional)')}
                        </label>
                        <input
                          type="text"
                          value={payerNote}
                          onChange={(e) => setPayerNote(e.target.value)}
                          placeholder={t(lang, 'যেমন: PhonePe / bKash পেমেন্ট', 'e.g. Paid via PhonePe / bKash')}
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                        />
                      </div>
                    )}
                  </div>
                  {activeAmount <= 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                        {t(lang, 'নোট (ঐচ্ছিক)', 'Note (Optional)')}
                      </label>
                      <input
                        type="text"
                        value={payerNote}
                        onChange={(e) => setPayerNote(e.target.value)}
                        placeholder={t(lang, 'যেমন: PhonePe / bKash পেমেন্ট', 'e.g. Paid via PhonePe / bKash')}
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                    </div>
                  )}
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submitting || (!hasQr && !billing.upi_id && !billing.payment_note)}
                      className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      <span>
                        {submitting
                          ? t(lang, 'রিসিট তৈরি হচ্ছে...', 'Generating Receipt...')
                          : t(lang, 'পেমেন্ট সম্পন্ন — রিসিট তৈরি করুন', 'Generate Payment Receipt')}
                      </span>
                    </button>
                  </div>
                </form>
              )}

              {/* Recent Payment Requests History */}
              {isSchoolAdmin && payments.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-bold text-slate-900">
                    {t(lang, 'আপনার পেমেন্ট ইতিহাস ও রিসিট', 'Your Payment History & Receipts')}
                  </h4>
                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-52 overflow-y-auto">
                    {payments.map((p) => (
                      <div key={p.id} className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <div className="font-semibold text-slate-900">
                            {p.plan_label}
                            {p.payment_month ? ` · ${p.payment_month}` : ''} ·{' '}
                            <span className="font-mono">{sym}{Number(p.amount).toLocaleString('en-IN')}</span>
                          </div>
                          <div className="text-[11px] font-mono text-slate-500">
                            {t(lang, 'রিসিট:', 'Receipt:')} {p.receipt_no || p.transaction_ref || `SUB-${p.id}`} ·{' '}
                            {new Date(p.created_at).toLocaleDateString()}
                          </div>
                          {p.admin_note && (
                            <div className="text-[11px] text-slate-600 mt-0.5">{p.admin_note}</div>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-flex items-center gap-1 ${
                              p.status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.status === 'rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {p.status === 'approved' ? (
                              <CheckCircle2 className="w-3 h-3" />
                            ) : p.status === 'rejected' ? (
                              <XCircle className="w-3 h-3" />
                            ) : (
                              <Clock className="w-3 h-3" />
                            )}
                            <span>
                              {p.status === 'approved'
                                ? t(lang, 'অনুমোদিত', 'Approved')
                                : p.status === 'rejected'
                                ? t(lang, 'বাতিল', 'Rejected')
                                : t(lang, 'যাচাই বাকি', 'Pending')}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveReceipt(p)}
                            className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            <span>{t(lang, 'রিসিট', 'Receipt')}</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
