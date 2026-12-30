import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Printer,
  QrCode,
  Receipt,
  Save,
  Settings,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { handleSmartPrint } from '../lib/printPdf';
import { CLASS_LIST, FEE_MONTHS, t } from '../i18n';
import type { FeeReceipt, Language, PaymentRequest, SchoolSettings, Student, UserRole } from '../types';
import SchoolHeaderBlock from './SchoolHeaderBlock';
import FeeDueReportPanel from './FeeDueReportPanel';

interface FeeModuleProps {
  settings: SchoolSettings;
  students: Student[];
  role: UserRole;
  lang: Language;
  onRefreshStudents?: () => Promise<void>;
  onOpenSettings?: () => void;
}

function buildUpiPayUri(upiId: string, payeeName: string, amount: number, note: string): string {
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: (payeeName || 'School').trim().slice(0, 50),
    cu: 'INR',
    tn: note.trim().slice(0, 60) || 'School Fee',
  });
  if (amount > 0) {
    params.set('am', amount.toFixed(2));
  }
  return `upi://pay?${params.toString()}`;
}

export default function FeeModule({
  settings,
  students,
  role,
  lang,
  onRefreshStudents,
  onOpenSettings,
}: FeeModuleProps) {
  const receiptRef = useRef<HTMLDivElement>(null);
  const [receipts, setReceipts] = useState<FeeReceipt[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequest[]>([]);
  const [classFilter, setClassFilter] = useState('All');
  const [selectedStudentId, setSelectedStudentId] = useState<number>(students[0]?.id || 0);
  const [feeMonth, setFeeMonth] = useState<string>(FEE_MONTHS[new Date().getMonth()] || 'January');
  const [tuitionFee, setTuitionFee] = useState('');
  const [admissionFee, setAdmissionFee] = useState('');
  const [examFee, setExamFee] = useState('');
  const [bookFee, setBookFee] = useState('');
  const [otherFee, setOtherFee] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [discountNote, setDiscountNote] = useState('');
  const [paymentMode, setPaymentMode] = useState('Cash');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [transactionRef, setTransactionRef] = useState('');
  const [notes, setNotes] = useState('');
  const [deductDue, setDeductDue] = useState(true);

  const [dueAmountInput, setDueAmountInput] = useState('');
  const [dueNoteInput, setDueNoteInput] = useState('');
  const [savingDue, setSavingDue] = useState(false);

  // QR payment states
  const [showAdminQr, setShowAdminQr] = useState(false);
  const [dynamicQrDataUrl, setDynamicQrDataUrl] = useState('');
  const [copiedUpi, setCopiedUpi] = useState(false);

  // Student self-payment form states
  const [stuPayMonth, setStuPayMonth] = useState<string>(FEE_MONTHS[new Date().getMonth()] || 'January');
  const [stuPayAmount, setStuPayAmount] = useState<string>('');
  const [stuPayNote, setStuPayNote] = useState('');
  const [submittingRequest, setSubmittingRequest] = useState(false);
  const [processingReqId, setProcessingReqId] = useState<number | null>(null);
  const [activeRequestReceipt, setActiveRequestReceipt] = useState<PaymentRequest | null>(null);
  const stuReceiptRef = useRef<HTMLDivElement>(null);

  const [activeReceipt, setActiveReceipt] = useState<FeeReceipt | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadReceipts = async () => {
    try {
      const data = await apiFetch<FeeReceipt[]>('/api/fees');
      setReceipts(data);
      if (!activeReceipt && data.length > 0) {
        setActiveReceipt(data[0]);
      }
    } catch {
      // handled gracefully
    }
  };

  const loadPaymentRequests = async () => {
    try {
      const data = await apiFetch<PaymentRequest[]>('/api/payment-requests');
      setPaymentRequests(data);
    } catch {
      // handled gracefully
    }
  };

  useEffect(() => {
    loadReceipts();
    loadPaymentRequests();
  }, []);

  const filteredStudents = useMemo(() => {
    if (classFilter === 'All') return students;
    return students.filter((s) => s.class_name === classFilter);
  }, [students, classFilter]);

  useEffect(() => {
    if (filteredStudents.length > 0 && !filteredStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(filteredStudents[0].id);
    }
  }, [filteredStudents, selectedStudentId]);

  const selectedStudent = students.find((s) => s.id === selectedStudentId) || filteredStudents[0] || null;

  useEffect(() => {
    if (selectedStudent) {
      setDueAmountInput(String(selectedStudent.fee_due ?? 0));
      setDueNoteInput(selectedStudent.fee_due_note || '');
      if (role === 'student') {
        setStuPayAmount(
          (selectedStudent.fee_due ?? 0) > 0 ? String(selectedStudent.fee_due) : '500'
        );
      }
    }
  }, [selectedStudent?.id, selectedStudent?.fee_due, selectedStudent?.fee_due_note, role]);

  const autoReceiptPreview = useMemo(() => {
    if (!selectedStudent) return 'RCP-AUTO-0001';
    const classTag = selectedStudent.class_name.replace(/\s+/g, '').toUpperCase().slice(0, 4);
    const rollTag = selectedStudent.roll_no.replace(/\s+/g, '').padStart(2, '0');
    const seq = String(receipts.length + 1).padStart(4, '0');
    return `RCP-${classTag}-R${rollTag}-${seq}`;
  }, [selectedStudent, receipts.length]);

  const grossAmount =
    (Number(tuitionFee) || 0) +
    (Number(admissionFee) || 0) +
    (Number(examFee) || 0) +
    (Number(bookFee) || 0) +
    (Number(otherFee) || 0);
  const safeDiscountValue = Math.min(grossAmount, Math.max(0, Number(discountAmount) || 0));
  const totalAmount = Math.max(0, grossAmount - safeDiscountValue);

  const activeQrAmount = role === 'student' ? Math.max(0, Number(stuPayAmount) || 0) : totalAmount;
  const activeQrMonth = role === 'student' ? stuPayMonth : feeMonth;
  const configuredUpiId = (settings.upi_id || '').trim();
  const configuredPayeeName = (settings.upi_payee_name || settings.school_name || 'School').trim();
  const customQrImage = (settings.payment_qr_url || '').trim();
  const hasAnyPaymentQr = Boolean(configuredUpiId || customQrImage);

  const upiPayUri = useMemo(() => {
    if (!configuredUpiId) return '';
    const noteText = selectedStudent
      ? `${selectedStudent.student_code} ${activeQrMonth}`
      : `${activeQrMonth} Fee`;
    return buildUpiPayUri(configuredUpiId, configuredPayeeName, activeQrAmount, noteText);
  }, [configuredUpiId, configuredPayeeName, activeQrAmount, selectedStudent, activeQrMonth]);

  useEffect(() => {
    if (!upiPayUri) {
      setDynamicQrDataUrl('');
      return;
    }
    QRCode.toDataURL(upiPayUri, {
      width: 280,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#0D3440', light: '#FFFFFF' },
    })
      .then((url) => setDynamicQrDataUrl(url))
      .catch(() => setDynamicQrDataUrl(''));
  }, [upiPayUri]);

  const displayQrSrc = dynamicQrDataUrl || customQrImage;

  const pendingRequestsCount = useMemo(
    () => paymentRequests.filter((r) => r.status === 'pending').length,
    [paymentRequests]
  );

  const handleCopyUpi = async () => {
    if (!configuredUpiId) return;
    try {
      await navigator.clipboard.writeText(configuredUpiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadQr = () => {
    if (!displayQrSrc) return;
    const a = document.createElement('a');
    a.href = displayQrSrc;
    a.download = `fee_qr_${selectedStudent?.student_code || 'school'}_${activeQrAmount || 'pay'}.png`;
    a.click();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    setSaving(true);
    setMessage(null);
    try {
      const created = await apiFetch<FeeReceipt>('/api/fees', {
        method: 'POST',
        body: JSON.stringify({
          student_id: selectedStudent.id,
          receipt_no: autoReceiptPreview,
          fee_month: feeMonth,
          tuition_fee: Number(tuitionFee) || 0,
          admission_fee: Number(admissionFee) || 0,
          exam_fee: Number(examFee) || 0,
          book_fee: Number(bookFee) || 0,
          other_fee: Number(otherFee) || 0,
          discount_amount: Number(discountAmount) || 0,
          discount_note: discountNote.trim(),
          payment_mode: paymentMode,
          payment_date: paymentDate,
          transaction_ref: transactionRef,
          notes,
          deduct_due: deductDue,
        }),
      });
      setActiveReceipt(created);
      setTransactionRef('');
      setDiscountAmount('');
      setDiscountNote('');
      setMessage({
        type: 'success',
        text: t(
          lang,
          `ফি রিসিপ্ট তৈরি হয়েছে! রিসিপ্ট নং: ${created.receipt_no}`,
          `Fee receipt generated! Receipt No: ${created.receipt_no}`
        ),
      });
      await Promise.all([loadReceipts(), onRefreshStudents ? onRefreshStudents() : Promise.resolve()]);
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save fee receipt' });
    } finally {
      setSaving(false);
    }
  };

  const handleStudentSubmitQrPayment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;
    const amt = Number(stuPayAmount) || 0;
    if (amt <= 0) {
      setMessage({ type: 'error', text: t(lang, 'সঠিক টাকার পরিমাণ দিন।', 'Enter a valid fee amount.') });
      return;
    }
    setSubmittingRequest(true);
    setMessage(null);
    try {
      const created = await apiFetch<PaymentRequest>('/api/payment-requests', {
        method: 'POST',
        body: JSON.stringify({
          student_id: selectedStudent.id,
          fee_month: stuPayMonth,
          amount: amt,
          payer_note: stuPayNote.trim(),
        }),
      });
      setStuPayNote('');
      setActiveRequestReceipt(created);
      await loadPaymentRequests();
      setMessage({
        type: 'success',
        text: t(
          lang,
          'পেমেন্ট রিসিট তৈরি হয়েছে! আপনি এখনই রিসিটটি প্রিন্ট করতে পারবেন।',
          'Payment receipt generated! You can print it right away.'
        ),
      });
    } catch (err) {
      setMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to submit payment confirmation',
      });
    } finally {
      setSubmittingRequest(false);
    }
  };

  const handleApproveRequest = async (reqId: number) => {
    setProcessingReqId(reqId);
    setMessage(null);
    try {
      const res = await apiFetch<{ request: PaymentRequest; receipt: FeeReceipt }>(
        `/api/payment-requests/${reqId}/approve`,
        { method: 'POST' }
      );
      if (res.receipt) {
        setActiveReceipt(res.receipt);
      }
      await Promise.all([
        loadPaymentRequests(),
        loadReceipts(),
        onRefreshStudents ? onRefreshStudents() : Promise.resolve(),
      ]);
      setMessage({
        type: 'success',
        text: t(
          lang,
          `QR পেমেন্ট ভেরিফাই হয়েছে এবং রিসিপ্ট (${res.receipt?.receipt_no}) তৈরি হয়েছে!`,
          `QR payment verified and receipt (${res.receipt?.receipt_no}) issued!`
        ),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Approval failed' });
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleRejectRequest = async (reqId: number) => {
    setProcessingReqId(reqId);
    setMessage(null);
    try {
      await apiFetch(`/api/payment-requests/${reqId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Transaction reference not matched in bank statement.' }),
      });
      await loadPaymentRequests();
      setMessage({
        type: 'success',
        text: t(lang, 'পেমেন্ট রিকোয়েস্ট বাতিল করা হয়েছে।', 'Payment request rejected.'),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Rejection failed' });
    } finally {
      setProcessingReqId(null);
    }
  };

  const handleSaveDue = async (amountOverride?: number) => {
    if (!selectedStudent) return;
    setSavingDue(true);
    setMessage(null);
    const nextDue = amountOverride !== undefined ? amountOverride : Math.max(0, Number(dueAmountInput) || 0);
    const nextNote = amountOverride === 0 ? '' : dueNoteInput;
    try {
      await apiFetch(`/api/students/${selectedStudent.id}/fee-due`, {
        method: 'PUT',
        body: JSON.stringify({ fee_due: nextDue, fee_due_note: nextNote }),
      });
      if (onRefreshStudents) await onRefreshStudents();
      setMessage({
        type: 'success',
        text:
          nextDue > 0
            ? t(
                lang,
                `${selectedStudent.name} এর বকেয়া বেতন ₹${nextDue} সেভ হয়েছে।`,
                `Updated pending fee due for ${selectedStudent.name}: ₹${nextDue}.`
              )
            : t(
                lang,
                `${selectedStudent.name} এর বকেয়া বেতন পরিশোধিত (₹0) করা হয়েছে।`,
                `Cleared pending fee due for ${selectedStudent.name}.`
              ),
      });
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Failed to update fee due' });
    } finally {
      setSavingDue(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/fees/${id}`, { method: 'DELETE' });
      if (activeReceipt?.id === id) setActiveReceipt(null);
      await loadReceipts();
    } catch (err) {
      setMessage({ type: 'error', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  };

  return (
    <div className="space-y-6">
      {message && (
        <div
          className={`no-print px-4 py-3 rounded-lg border text-xs font-medium ${
            message.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Student Pending Due Banner */}
      {role === 'student' && selectedStudent && (
        <div
          className={`no-print rounded-xl border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            (selectedStudent.fee_due ?? 0) > 0
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          <div className="flex items-start gap-3">
            {(selectedStudent.fee_due ?? 0) > 0 ? (
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            )}
            <div>
              <h3 className="text-sm font-bold">
                {(selectedStudent.fee_due ?? 0) > 0
                  ? t(
                      lang,
                      `বকেয়া বেতন রয়েছে: ₹${(selectedStudent.fee_due || 0).toLocaleString('en-IN')}`,
                      `Pending Fee Due: ₹${(selectedStudent.fee_due || 0).toLocaleString('en-IN')}`
                    )
                  : t(lang, 'কোনো বেতন বকেয়া নেই (পরিশোধিত)', 'No Pending Fee Due (All Cleared)')}
              </h3>
              <p className="text-xs opacity-85 mt-1">
                {(selectedStudent.fee_due ?? 0) > 0
                  ? t(
                      lang,
                      'বেতন বকেয়া পরিশোধ না করা পর্যন্ত আপনার রেজাল্ট (মার্কশিট) এবং অ্যাডমিট কার্ড / হল টিকিট দেখা যাবে না। নিচের QR স্ক্যান করে সহজেই পেমেন্ট করুন।',
                      'Your Exam Results and Admit Card remain locked until due fees are cleared. Scan the QR code below to pay.'
                    )
                  : t(
                      lang,
                      'আপনার সকল বেতন পরিশোধিত আছে। নতুন মাসের ফি দিতে চাইলে নিচের QR ব্যবহার করতে পারেন।',
                      'All fees are cleared. You can still use the QR panel below to pay upcoming monthly fees.'
                    )}
              </p>
              {selectedStudent.fee_due_note && (selectedStudent.fee_due ?? 0) > 0 && (
                <p className="text-xs font-mono mt-1">
                  {t(lang, 'বকেয়ার বিবরণ:', 'Note:')} {selectedStudent.fee_due_note}
                </p>
              )}
            </div>
          </div>
          <div className="shrink-0 font-mono text-lg font-extrabold tabular-nums">
            ₹{(selectedStudent.fee_due || 0).toLocaleString('en-IN')}
          </div>
        </div>
      )}

      {/* Student QR Self-Payment Section */}
      {role === 'student' && selectedStudent && (
        <div className="no-print bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-[#0D3440]/10 text-[#0D3440] flex items-center justify-center">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-950">
                  {t(lang, 'QR স্ক্যান করে অনলাইন ফি পেমেন্ট করুন', 'Scan QR & Pay School Fees')}
                </h3>
                <p className="text-[11px] text-slate-500">
                  {t(
                    lang,
                    'GPay, PhonePe, Paytm বা যেকোনো UPI অ্যাপ দিয়ে QR স্ক্যান করে টাকা পাঠান এবং UTR নম্বর জমা দিন।',
                    'Scan with GPay, PhonePe, Paytm, or any UPI app and submit your Transaction/UTR ID.'
                  )}
                </p>
              </div>
            </div>
          </div>

          {hasAnyPaymentQr ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Scannable QR Display */}
              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 flex flex-col items-center text-center space-y-3">
                <div className="bg-white border-2 border-[#0D3440] rounded-xl p-3 shadow-sm">
                  <img
                    src={displayQrSrc}
                    alt="School Fee Payment QR"
                    className="w-48 h-48 object-contain"
                  />
                </div>
                <div className="space-y-1">
                  <p className="text-xs font-bold text-slate-950">{configuredPayeeName}</p>
                  {configuredUpiId && (
                    <div className="flex items-center justify-center gap-1.5">
                      <span className="text-xs font-mono text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded">
                        {configuredUpiId}
                      </span>
                      <button
                        type="button"
                        onClick={handleCopyUpi}
                        className="p-1 text-slate-600 hover:text-slate-950 bg-white border border-slate-200 rounded"
                        title="Copy UPI ID"
                      >
                        {copiedUpi ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  )}
                  <p className="text-sm font-mono font-bold text-[#0D3440] pt-1">
                    {t(lang, 'পরিশোধযোগ্য:', 'Payable:')} ₹{(Number(stuPayAmount) || 0).toLocaleString('en-IN')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1 w-full">
                  {upiPayUri && (
                    <a
                      href={upiPayUri}
                      className="flex-1 min-w-[160px] py-2 px-3 bg-[#0D3440] text-white text-xs font-semibold rounded-lg hover:bg-[#092730] flex items-center justify-center gap-1.5"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>{t(lang, 'UPI অ্যাপে খুলুন', 'Pay via UPI App')}</span>
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={handleDownloadQr}
                    className="py-2 px-3 bg-white border border-slate-200 text-slate-700 text-xs font-medium rounded-lg hover:bg-slate-100 flex items-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t(lang, 'QR সেভ', 'Save QR')}</span>
                  </button>
                </div>
              </div>

              {/* Payment Month Form (NO UTR Required) + Student History */}
              <div className="lg:col-span-7 space-y-5">
                <form onSubmit={handleStudentSubmitQrPayment} className="space-y-3.5 bg-slate-50/70 border border-slate-200 rounded-xl p-4">
                  <h4 className="text-xs font-bold text-slate-900">
                    {t(lang, 'পেমেন্ট করে সাথে সাথে রিসিট তৈরি করুন', 'Confirm Payment & Generate Receipt')}
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {t(
                      lang,
                      'UTR বা ট্রানজেকশন আইডি লাগবে না। মাস ও পরিমাণ নির্বাচন করলেই প্রিন্টযোগ্য রিসিট তৈরি হবে।',
                      'No UTR or screenshot required. Select the fee month and amount to generate your printable receipt.'
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t(lang, 'কোন মাসের ফি *', 'Fee Month *')}
                      </label>
                      <select
                        value={stuPayMonth}
                        onChange={(e) => setStuPayMonth(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                      >
                        {FEE_MONTHS.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {t(lang, 'টাকার পরিমাণ (₹) *', 'Amount Paid (₹) *')}
                      </label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={stuPayAmount}
                        onChange={(e) => setStuPayAmount(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white font-mono"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t(lang, 'অতিরিক্ত নোট (ঐচ্ছিক)', 'Note (Optional)')}
                    </label>
                    <input
                      type="text"
                      value={stuPayNote}
                      onChange={(e) => setStuPayNote(e.target.value)}
                      placeholder={t(lang, 'প্রেরকের নাম / বিবরণ', 'Payer name or remark')}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submittingRequest}
                    className="w-full py-2.5 px-4 bg-[#0D3440] text-white text-xs font-semibold rounded-lg hover:bg-[#092730] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Receipt className="w-4 h-4" />
                    <span>
                      {submittingRequest
                        ? t(lang, 'রিসিট তৈরি হচ্ছে...', 'Generating Receipt...')
                        : t(lang, 'পেমেন্ট সম্পন্ন — রিসিট তৈরি করুন', 'Generate Payment Receipt')}
                    </span>
                  </button>
                </form>

                {paymentRequests.length > 0 && (
                  <div className="border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-800">
                      {t(lang, 'আপনার QR পেমেন্ট স্ট্যাটাস', 'Your Submitted QR Payments')}
                    </div>
                    <div className="divide-y divide-slate-100">
                      {paymentRequests.map((pr) => (
                        <div key={pr.id} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-semibold text-slate-900">
                              {pr.fee_month} · <span className="font-mono">₹{pr.amount.toLocaleString('en-IN')}</span>
                            </p>
                            <p className="text-[11px] font-mono text-slate-500">
                              {t(lang, 'রিসিট:', 'Receipt:')} {pr.receipt_no || pr.transaction_ref}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                pr.status === 'approved'
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : pr.status === 'rejected'
                                  ? 'bg-red-50 text-red-700 border border-red-200'
                                  : 'bg-amber-50 text-amber-800 border border-amber-200'
                              }`}
                            >
                              {pr.status === 'approved'
                                ? t(lang, 'অনুমোদিত', 'Verified')
                                : pr.status === 'rejected'
                                ? t(lang, 'বাতিল', 'Rejected')
                                : t(lang, 'যাচাই বাকি', 'Pending')}
                            </span>
                            <button
                              type="button"
                              onClick={() => setActiveRequestReceipt(pr)}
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
              </div>
            </div>
          ) : (
            <div className="p-6 text-center bg-slate-50 border border-dashed border-slate-300 rounded-xl text-xs text-slate-500">
              {t(
                lang,
                'স্কুল অফিস এখনো QR পেমেন্ট / UPI ID সেট করেনি। অনুগ্রহ করে স্কুল অফিসে যোগাযোগ করুন।',
                'School office has not configured UPI / QR payment yet. Please contact the office.'
              )}
            </div>
          )}
        </div>
      )}

      {/* Admin / Teacher (View-Only) Pending QR Payment Verification Queue */}
      {(role === 'admin' || role === 'teacher') && paymentRequests.length > 0 && (
        <div className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <QrCode className="w-4 h-4 text-[#0D3440]" />
              <h3 className="text-sm font-bold text-slate-950">
                {t(lang, 'অনলাইন QR পেমেন্ট ভেরিফিকেশন', 'Student QR Payment Confirmations')}
              </h3>
            </div>
            {pendingRequestsCount > 0 && (
              <span className="px-2.5 py-0.5 text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200 rounded-md flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {pendingRequestsCount} {t(lang, 'টি যাচাই বাকি', 'Pending')}
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-100 text-slate-600 bg-slate-50/40">
                  <th className="py-2.5 px-4 font-semibold">{t(lang, 'শিক্ষার্থী', 'Student')}</th>
                  <th className="py-2.5 px-4 font-semibold">{t(lang, 'মাস', 'Month')}</th>
                  <th className="py-2.5 px-4 font-semibold">{t(lang, 'রিসিট নং', 'Receipt No')}</th>
                  <th className="py-2.5 px-4 font-semibold text-right">{t(lang, 'পরিমাণ', 'Amount')}</th>
                  <th className="py-2.5 px-4 font-semibold text-center">{t(lang, 'স্ট্যাটাস', 'Status')}</th>
                  <th className="py-2.5 px-4 font-semibold text-right">{t(lang, 'অ্যাকশন', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paymentRequests.slice(0, 15).map((pr) => (
                  <tr key={pr.id} className="hover:bg-slate-50/60">
                    <td className="py-2.5 px-4">
                      <p className="font-semibold text-slate-950">{pr.student_name}</p>
                      <p className="text-[11px] text-slate-500">
                        {pr.class_name} · Roll {pr.roll_no} ({pr.student_code})
                      </p>
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">{pr.fee_month}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-800">
                      <div>{pr.receipt_no || pr.transaction_ref}</div>
                      {pr.payer_note && <div className="text-[10px] text-slate-500 font-sans">{pr.payer_note}</div>}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-slate-950">
                      ₹{pr.amount.toLocaleString('en-IN')}
                    </td>
                    <td className="py-2.5 px-4 text-center">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                          pr.status === 'approved'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : pr.status === 'rejected'
                            ? 'bg-red-50 text-red-700 border border-red-200'
                            : 'bg-amber-50 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {pr.status === 'approved'
                          ? `${t(lang, 'ভেরিফাইড', 'Verified')}${pr.receipt_no ? ` (${pr.receipt_no})` : ''}`
                          : pr.status === 'rejected'
                          ? t(lang, 'বাতিল', 'Rejected')
                          : t(lang, 'পেন্ডিং', 'Pending')}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {role === 'admin' && pr.status === 'pending' ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={processingReqId === pr.id}
                            onClick={() => handleApproveRequest(pr.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold bg-[#0D3440] text-white rounded hover:bg-[#092730] disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            <Check className="w-3 h-3" />
                            <span>{t(lang, 'ভেরিফাই ও রিসিপ্ট', 'Verify & Issue')}</span>
                          </button>
                          <button
                            type="button"
                            disabled={processingReqId === pr.id}
                            onClick={() => handleRejectRequest(pr.id)}
                            className="px-2 py-1 text-[11px] font-medium border border-red-200 text-red-600 rounded hover:bg-red-50 disabled:opacity-50 inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3 h-3" />
                            <span>{t(lang, 'বাতিল', 'Reject')}</span>
                          </button>
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Fee Entry Form & Due Manager (Admin Only) */}
        {role === 'admin' && (
          <div className="no-print xl:col-span-5 space-y-5">
            <form
              onSubmit={handleSubmit}
              className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-[#0D3440]" />
                  <h3 className="text-sm font-bold text-slate-950">
                    {t(lang, 'ফি পেমেন্ট ও রিসিপ্ট তৈরি', 'Collect Fee & Issue Receipt')}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const next = !showAdminQr;
                    setShowAdminQr(next);
                    if (next) setPaymentMode('UPI / QR');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border flex items-center gap-1.5 transition-colors ${
                    showAdminQr || paymentMode === 'UPI / QR'
                      ? 'bg-[#0D3440] text-white border-[#0D3440]'
                      : 'bg-slate-50 text-[#0D3440] border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{t(lang, 'QR দেখিয়ে পেমেন্ট নিন', 'Show Payment QR')}</span>
                </button>
              </div>

              {/* Dynamic Counter QR Panel for Admin */}
              {(showAdminQr || paymentMode === 'UPI / QR') && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                  {hasAnyPaymentQr ? (
                    <div className="flex flex-col sm:flex-row items-center gap-4">
                      <div className="bg-white border-2 border-[#0D3440] rounded-lg p-2 shrink-0">
                        <img
                          src={displayQrSrc}
                          alt="Collect Fee QR"
                          className="w-32 h-32 object-contain"
                        />
                      </div>
                      <div className="flex-1 min-w-0 space-y-1.5 text-center sm:text-left">
                        <p className="text-xs font-bold text-slate-950 truncate">
                          {configuredPayeeName}
                        </p>
                        {configuredUpiId && (
                          <div className="flex items-center justify-center sm:justify-start gap-1.5">
                            <span className="text-[11px] font-mono text-slate-700 bg-white border border-slate-200 px-2 py-0.5 rounded truncate max-w-[180px]">
                              {configuredUpiId}
                            </span>
                            <button
                              type="button"
                              onClick={handleCopyUpi}
                              className="p-1 bg-white border border-slate-200 rounded hover:bg-slate-100"
                            >
                              {copiedUpi ? (
                                <Check className="w-3 h-3 text-emerald-600" />
                              ) : (
                                <Copy className="w-3 h-3 text-slate-600" />
                              )}
                            </button>
                          </div>
                        )}
                        <p className="text-sm font-mono font-extrabold text-[#0D3440] tabular-nums">
                          {t(lang, 'মোট পরিমাণ:', 'Amount:')} ₹{totalAmount.toLocaleString('en-IN')}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {t(
                            lang,
                            'অভিভাবককে এই QR স্ক্যান করতে দিন, এরপর UTR লিখে রিসিপ্ট সেভ করুন।',
                            'Let the parent scan this QR, enter UTR below, and save receipt.'
                          )}
                        </p>
                        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                          <button
                            type="button"
                            onClick={handleDownloadQr}
                            className="px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            <span>{t(lang, 'QR ডাউনলোড', 'Download QR')}</span>
                          </button>
                          {onOpenSettings && (
                            <button
                              type="button"
                              onClick={onOpenSettings}
                              className="px-2.5 py-1 text-[11px] font-medium bg-white border border-slate-200 rounded hover:bg-slate-100 inline-flex items-center gap-1"
                            >
                              <Settings className="w-3 h-3" />
                              <span>{t(lang, 'QR সেটিংস', 'QR Settings')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-3 space-y-2">
                      <p className="text-xs text-slate-600">
                        {t(
                          lang,
                          'QR পেমেন্ট নিতে প্রথমে স্কুল সেটিংস থেকে আপনার UPI ID বা Merchant QR ছবি সেভ করুন।',
                          'Set up your School UPI ID or upload your Merchant QR image in Settings first.'
                        )}
                      </p>
                      {onOpenSettings && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          className="px-3.5 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092730] inline-flex items-center gap-1.5"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          <span>{t(lang, 'এখনই UPI / QR সেট করুন', 'Configure UPI / QR Now')}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'ক্লাস ফিল্টার', 'Filter Class')}
                  </label>
                  <select
                    value={classFilter}
                    onChange={(e) => setClassFilter(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="All">{t(lang, 'সকল শ্রেণি', 'All Classes')}</option>
                    {CLASS_LIST.map((cls) => (
                      <option key={cls} value={cls}>
                        {cls}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'কোন মাসের রিসিপ্ট *', 'Fee Month *')}
                  </label>
                  <select
                    value={feeMonth}
                    onChange={(e) => setFeeMonth(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {FEE_MONTHS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t(lang, 'স্টুডেন্ট নির্বাচন করুন *', 'Select Student *')}
                </label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                  required
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  {filteredStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      Roll {s.roll_no} · {s.name} ({s.class_name})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'টিউশন ফি (₹)', 'Tuition Fee (₹)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={tuitionFee}
                    onChange={(e) => setTuitionFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'এডমিশন ফি (₹)', 'Admission Fee (₹)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={admissionFee}
                    onChange={(e) => setAdmissionFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'এক্সাম ফি (₹)', 'Exam Fee (₹)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={examFee}
                    onChange={(e) => setExamFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'বুক ফি (₹)', 'Book Fee (₹)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={bookFee}
                    onChange={(e) => setBookFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'অন্যান্য ফি (₹)', 'Other Fee (₹)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={otherFee}
                    onChange={(e) => setOtherFee(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'পেমেন্ট মাধ্যম', 'Payment Mode')}
                  </label>
                  <select
                    value={paymentMode}
                    onChange={(e) => {
                      setPaymentMode(e.target.value);
                      if (e.target.value === 'UPI / QR') setShowAdminQr(true);
                    }}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI / QR">UPI / QR</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Card">Card</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-emerald-700 mb-1">
                    {t(lang, 'ছাড় / স্কলারশিপ (₹)', 'Discount / Scholarship (₹)')}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    placeholder="0"
                    className="w-full px-3 py-2 text-sm border border-emerald-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'ছাড়ের কারণ (ঐচ্ছিক)', 'Discount Reason (Optional)')}
                  </label>
                  <input
                    type="text"
                    value={discountNote}
                    onChange={(e) => setDiscountNote(e.target.value)}
                    placeholder={t(lang, 'যেমন: মেধা স্কলারশিপ', 'e.g. Merit Scholarship')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              {(paymentMode === 'UPI / QR' || paymentMode === 'Bank Transfer') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'UTR / Transaction Ref নম্বর (ঐচ্ছিক)', 'UTR / Transaction Reference No. (Optional)')}
                  </label>
                  <input
                    type="text"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    placeholder={t(lang, 'যেমন: 412398765432', 'e.g. 412398765432')}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'তারিখ', 'Payment Date')}
                  </label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {t(lang, 'মোট পরিমাণ', 'Total Amount')}
                  </label>
                  <div className="px-3 py-2 text-sm font-bold font-mono tabular-nums bg-slate-50 border border-slate-200 rounded-lg text-slate-950">
                    ₹{totalAmount.toLocaleString('en-IN')}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  {t(lang, 'মন্তব্য', 'Notes')}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t(lang, 'ঐচ্ছিক নোট', 'Optional remarks')}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              {(selectedStudent?.fee_due ?? 0) > 0 && (
                <label className="flex items-center gap-2 text-xs text-slate-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={deductDue}
                    onChange={(e) => setDeductDue(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span>
                    {t(
                      lang,
                      `রিসিপ্ট জমার সাথে বকেয়া (₹${(selectedStudent?.fee_due || 0).toLocaleString('en-IN')}) থেকে এই টাকা সমন্বয় করুন`,
                      `Deduct this payment from pending due (₹${(selectedStudent?.fee_due || 0).toLocaleString('en-IN')})`
                    )}
                  </span>
                </label>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setTuitionFee('');
                    setAdmissionFee('');
                    setExamFee('');
                    setBookFee('');
                    setOtherFee('');
                    setTransactionRef('');
                    setNotes('');
                  }}
                  className="px-4 py-2.5 border border-red-200 bg-red-50 text-red-700 text-xs font-semibold rounded-lg hover:bg-red-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t(lang, 'ডিলিট / খালি', 'Delete / Clear')}</span>
                </button>
                <button
                  type="submit"
                  disabled={saving || !selectedStudent || totalAmount <= 0}
                  className="flex-1 py-2.5 px-4 bg-[#0D3440] text-white text-xs font-semibold rounded-lg hover:bg-[#092730] disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  <span>{saving ? t(lang, 'সেভ হচ্ছে...', 'Issuing Receipt...') : t(lang, 'রিসিপ্ট সেভ করুন', 'Save Receipt')}</span>
                </button>
              </div>
            </form>

            {/* Student Pending Fee Due Manager */}
            {selectedStudent && (
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3.5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                  <div>
                    <h3 className="text-sm font-bold text-slate-950">
                      {t(lang, 'বকেয়া বেতন ম্যানেজ করুন', 'Manage Student Fee Due')}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      {selectedStudent.name} ({selectedStudent.class_name} · Roll {selectedStudent.roll_no})
                    </p>
                  </div>
                  {(selectedStudent.fee_due ?? 0) > 0 ? (
                    <span className="px-2 py-0.5 text-[11px] font-mono font-bold bg-red-50 text-red-700 border border-red-200 rounded">
                      Due: ₹{(selectedStudent.fee_due || 0).toLocaleString('en-IN')}
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 text-[11px] font-mono font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 rounded">
                      Cleared
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {t(
                    lang,
                    'বকেয়া বেতন ০-এর বেশি থাকলে শিক্ষার্থী রেজাল্ট ও অ্যাডমিট কার্ড দেখতে পারবে না।',
                    'When Fee Due is above ₹0, the student cannot view Results or Admit Card.'
                  )}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t(lang, 'বকেয়া পরিমাণ (₹)', 'Due Amount (₹)')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={dueAmountInput}
                      onChange={(e) => setDueAmountInput(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      {t(lang, 'বকেয়ার বিবরণ', 'Due Note')}
                    </label>
                    <input
                      type="text"
                      value={dueNoteInput}
                      onChange={(e) => setDueNoteInput(e.target.value)}
                      placeholder={t(lang, 'যেমন: মার্চ মাসের বেতন', 'e.g. March Tuition Due')}
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={savingDue}
                    onClick={() => handleSaveDue()}
                    className="flex-1 py-2 px-3 bg-[#0D3440] text-white text-xs font-semibold rounded-lg hover:bg-[#092730] disabled:opacity-50"
                  >
                    {savingDue ? t(lang, 'সেভ হচ্ছে...', 'Saving...') : t(lang, 'বকেয়া আপডেট করুন', 'Update Fee Due')}
                  </button>
                  <button
                    type="button"
                    disabled={savingDue}
                    onClick={() => handleSaveDue(0)}
                    className="py-2 px-3 border border-emerald-300 bg-emerald-50 text-emerald-800 text-xs font-semibold rounded-lg hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {t(lang, 'বকেয়া ক্লিয়ার (₹0)', 'Clear Due (₹0)')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Printable Fee Receipt View */}
        <div className={`${role === 'admin' ? 'xl:col-span-7' : 'xl:col-span-12'} space-y-5`}>
          <div className="bg-white border border-slate-200 rounded-xl p-6 print-container">
            <div className="no-print flex items-center justify-between border-b border-slate-100 pb-3 mb-4">
              <h3 className="text-sm font-semibold text-slate-900">
                {t(lang, 'ফি পেমেন্ট রিসিপ্ট প্রিভিউ', 'Fee Payment Receipt Preview')}
              </h3>
              <button
                type="button"
                disabled={!activeReceipt}
                onClick={async () => {
                  const mode = await handleSmartPrint(
                    receiptRef.current,
                    `fee_receipt_${activeReceipt?.receipt_no || 'receipt'}.pdf`
                  );
                  if (mode === 'downloaded') {
                    setMessage({
                      type: 'success',
                      text: t(lang, 'ফি রিসিপ্ট PDF হিসেবে ডাউনলোড হয়েছে।', 'Fee receipt saved as PDF.'),
                    });
                  }
                }}
                className="px-4 py-1.5 text-xs font-semibold bg-[#0D3440] text-white rounded-lg hover:bg-[#092730] disabled:opacity-50 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{t(lang, 'প্রিন্ট রিসিপ্ট', 'Print Receipt')}</span>
              </button>
            </div>

            {activeReceipt ? (
              <div ref={receiptRef} className="border-2 border-slate-800 rounded-lg p-6 bg-white">
                <SchoolHeaderBlock
                  settings={settings}
                  documentTitle={t(lang, 'ফি পেমেন্ট রিসিপ্ট (FEE PAYMENT RECEIPT)', 'FEE PAYMENT RECEIPT')}
                  compact
                />

                <div className="grid grid-cols-2 gap-4 text-xs mb-5 bg-slate-50 p-3.5 rounded border border-slate-200">
                  <div className="space-y-1">
                    <p>
                      <span className="font-semibold text-slate-700">Receipt No:</span>{' '}
                      <span className="font-mono font-bold text-slate-950">{activeReceipt.receipt_no}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-700">Student Name:</span>{' '}
                      <span className="font-semibold text-slate-950">{activeReceipt.student_name}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-700">Guardian:</span>{' '}
                      <span>{activeReceipt.father_name || '—'}</span>
                    </p>
                  </div>
                  <div className="space-y-1 text-right">
                    <p>
                      <span className="font-semibold text-slate-700">Date:</span>{' '}
                      <span className="font-mono tabular-nums">{activeReceipt.payment_date}</span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-700">Class & Roll:</span>{' '}
                      <span className="tabular-nums">
                        {activeReceipt.class_name} · Roll {activeReceipt.roll_no}
                      </span>
                    </p>
                    <p>
                      <span className="font-semibold text-slate-700">Fee Month:</span>{' '}
                      <span className="font-semibold text-slate-950">{activeReceipt.fee_month}</span>
                    </p>
                    {activeReceipt.transaction_ref && (
                      <p>
                        <span className="font-semibold text-slate-700">UTR / Ref:</span>{' '}
                        <span className="font-mono font-semibold text-slate-950">
                          {activeReceipt.transaction_ref}
                        </span>
                      </p>
                    )}
                  </div>
                </div>

                <table className="w-full border-collapse border border-slate-300 text-xs">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800">
                      <th className="border border-slate-300 px-3 py-2 text-left">Sl.</th>
                      <th className="border border-slate-300 px-3 py-2 text-left">Fee Description / বিবরণ</th>
                      <th className="border border-slate-300 px-3 py-2 text-right">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="tabular-nums">
                    <tr>
                      <td className="border border-slate-300 px-3 py-2">1</td>
                      <td className="border border-slate-300 px-3 py-2">Tuition Fee / টিউশন ফি</td>
                      <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                        ₹{activeReceipt.tuition_fee.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 px-3 py-2">2</td>
                      <td className="border border-slate-300 px-3 py-2">Admission Fee / এডমিশন ফি</td>
                      <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                        ₹{activeReceipt.admission_fee.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 px-3 py-2">3</td>
                      <td className="border border-slate-300 px-3 py-2">Exam Fee / এক্সাম ফি</td>
                      <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                        ₹{activeReceipt.exam_fee.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 px-3 py-2">4</td>
                      <td className="border border-slate-300 px-3 py-2">Book Fee / বুক ফি</td>
                      <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                        ₹{activeReceipt.book_fee.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-slate-300 px-3 py-2">5</td>
                      <td className="border border-slate-300 px-3 py-2">Other Fee / অন্যান্য ফি</td>
                      <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                        ₹{activeReceipt.other_fee.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    {(activeReceipt.discount_amount || 0) > 0 && (
                      <tr className="text-emerald-800 bg-emerald-50/60">
                        <td className="border border-slate-300 px-3 py-2">—</td>
                        <td className="border border-slate-300 px-3 py-2">
                          Discount / Scholarship {activeReceipt.discount_note ? `(${activeReceipt.discount_note})` : ''}
                        </td>
                        <td className="border border-slate-300 px-3 py-2 text-right font-mono">
                          -₹{(activeReceipt.discount_amount || 0).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    )}
                    <tr className="bg-slate-50 font-bold text-slate-950">
                      <td colSpan={2} className="border border-slate-300 px-3 py-2.5 text-right">
                        Total Paid ({activeReceipt.payment_mode}) / মোট পরিশোধিত
                      </td>
                      <td className="border border-slate-300 px-3 py-2.5 text-right font-mono text-sm">
                        ₹{activeReceipt.total_amount.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  </tbody>
                </table>

                <div className="mt-10 pt-3 flex items-end justify-between text-xs text-slate-600">
                  <div>
                    <p>{activeReceipt.notes ? `Note: ${activeReceipt.notes}` : 'Thank you for timely payment.'}</p>
                  </div>
                  <div className="text-center">
                    <div className="border-t border-slate-400 pt-1 px-4 font-semibold text-slate-900">
                      Cashier / Authorized Sign
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-slate-400">
                {t(
                  lang,
                  'রিসিপ্ট প্রিভিউ দেখতে বাম দিক থেকে ফি সংগ্রহ করুন অথবা নিচের তালিকা থেকে সিলেক্ট করুন।',
                  'Issue a fee receipt or select one from the history below.'
                )}
              </div>
            )}
          </div>

          {/* Receipt History Table */}
          <div className="no-print bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                {t(lang, 'পূর্ববর্তী রিসিপ্ট সমূহ', 'Issued Receipts History')}
              </h3>
              <span className="text-xs text-slate-500 tabular-nums">{receipts.length} receipts</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-slate-600">
                    <th className="py-2.5 px-4 font-semibold">{t(lang, 'রিসিপ্ট নং', 'Receipt No')}</th>
                    <th className="py-2.5 px-4 font-semibold">{t(lang, 'শিক্ষার্থী', 'Student')}</th>
                    <th className="py-2.5 px-4 font-semibold">{t(lang, 'মাস / মাধ্যম', 'Month / Mode')}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{t(lang, 'পরিমাণ', 'Total')}</th>
                    <th className="py-2.5 px-4 font-semibold text-right">{t(lang, 'অ্যাকশন', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {receipts.length > 0 ? (
                    receipts.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-mono text-slate-800">{r.receipt_no}</td>
                        <td className="py-2.5 px-4">
                          <span className="font-medium text-slate-950">{r.student_name}</span>
                          <span className="text-slate-500 ml-1">({r.class_name} · R{r.roll_no})</span>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          <div>{r.fee_month}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {r.payment_mode}
                            {r.transaction_ref ? ` · ${r.transaction_ref}` : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums">
                          ₹{r.total_amount.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setActiveReceipt(r)}
                              className="px-2.5 py-1 text-[11px] font-medium border border-slate-200 rounded hover:bg-slate-100"
                            >
                              {t(lang, 'দেখুন', 'View')}
                            </button>
                            {role === 'admin' && (
                              <button
                                type="button"
                                onClick={() => handleDelete(r.id)}
                                className="p-1 border border-red-200 text-red-600 rounded hover:bg-red-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        {t(lang, 'কোনো রিসিপ্ট পাওয়া যায়নি।', 'No receipts found.')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      {role !== 'student' && (
        <div className="pt-2 border-t border-slate-200">
          <FeeDueReportPanel
            settings={settings}
            role={role}
            lang={lang}
            refreshKey={receipts.length}
          />
        </div>
      )}

      {/* Printable Student / Guardian Payment Receipt Modal */}
      {activeRequestReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4"
          onClick={() => setActiveRequestReceipt(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg max-h-[92vh] overflow-y-auto shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="no-print px-5 py-3.5 bg-[#0D3440] text-white flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold flex items-center gap-2">
                <Receipt className="w-4 h-4" />
                <span>{t(lang, 'ফি পেমেন্ট রিসিট', 'Fee Payment Receipt')}</span>
              </h3>
              <button
                type="button"
                onClick={() => setActiveRequestReceipt(null)}
                className="text-xs px-2.5 py-1 rounded bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                {t(lang, 'বন্ধ করুন', 'Close')}
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div
                ref={stuReceiptRef}
                className="bg-white border-2 border-slate-900 rounded-xl p-5 space-y-4 text-slate-900"
              >
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-3">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                      {t(lang, 'ফি পেমেন্ট রিসিট', 'Fee Payment Receipt')}
                    </div>
                    <h4 className="text-base font-extrabold text-slate-950">
                      {settings.school_name}
                    </h4>
                    {settings.address && <p className="text-[11px] text-slate-600">{settings.address}</p>}
                  </div>
                  <div className="text-right text-xs">
                    <div className="text-[10px] uppercase text-slate-500">{t(lang, 'রিসিট নং', 'Receipt No')}</div>
                    <div className="font-mono font-extrabold text-slate-950">
                      {activeRequestReceipt.receipt_no || activeRequestReceipt.transaction_ref}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {new Date(activeRequestReceipt.created_at).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200 rounded-lg p-3">
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 block">{t(lang, 'শিক্ষার্থী', 'Student')}</span>
                    <span className="font-bold text-slate-950">
                      {activeRequestReceipt.student_name || selectedStudent?.name || '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 block">{t(lang, 'শ্রেণি ও রোল', 'Class & Roll')}</span>
                    <span className="font-semibold text-slate-900">
                      {activeRequestReceipt.class_name || selectedStudent?.class_name || '-'} · Roll{' '}
                      {activeRequestReceipt.roll_no || selectedStudent?.roll_no || '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 block">{t(lang, 'কোন মাসের ফি', 'Fee Month')}</span>
                    <span className="font-bold text-emerald-800">{activeRequestReceipt.fee_month}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-slate-500 block">{t(lang, 'পরিমাণ', 'Amount')}</span>
                    <span className="font-mono font-extrabold text-slate-950">
                      ₹{Number(activeRequestReceipt.amount).toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>

                {activeRequestReceipt.payer_note && (
                  <div className="text-xs text-slate-700">
                    <strong>{t(lang, 'নোট:', 'Note:')}</strong> {activeRequestReceipt.payer_note}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      activeRequestReceipt.status === 'approved'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : activeRequestReceipt.status === 'rejected'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-amber-50 border-amber-300 text-amber-900'
                    }`}
                  >
                    {activeRequestReceipt.status === 'approved'
                      ? t(lang, 'অনুমোদিত / ভেরিফাইড', 'Verified by Office')
                      : activeRequestReceipt.status === 'rejected'
                      ? t(lang, 'বাতিল', 'Rejected')
                      : t(lang, 'অফিস যাচাই বাকি (Pending)', 'Pending Office Verification')}
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {t(lang, 'পদ্ধতি: UPI / QR কোড', 'Mode: UPI / QR Code')}
                  </span>
                </div>
              </div>

              <div className="no-print flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleSmartPrint(
                      stuReceiptRef.current,
                      `fee_receipt_${activeRequestReceipt.receipt_no || activeRequestReceipt.id}.pdf`
                    )
                  }
                  className="px-4 py-2 rounded-lg bg-[#0D3440] hover:bg-[#092730] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{t(lang, 'রিসিট প্রিন্ট করুন', 'Print Receipt')}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
