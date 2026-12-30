import { useState } from 'react';
import { Check, Copy, Mail, MessageCircle, Phone, QrCode, ShieldCheck, X } from 'lucide-react';
import { t } from '../i18n';
import type { Language } from '../types';

export interface OwnerContactInfo {
  name: string;
  phone: string;
  whatsapp: string;
  email: string;
  note: string;
}

interface OwnerContactModalProps {
  contact: OwnerContactInfo;
  schoolId?: string;
  schoolName?: string;
  planLabel?: string;
  expiryDate?: string;
  lang: Language;
  onOpenPayQr?: () => void;
  onClose: () => void;
}

function digitsOnly(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

export function getSafeTelHref(raw: string): string {
  const digits = digitsOnly(raw);
  if (digits.length < 6 || digits.length > 15) return '';
  return `tel:${String(raw || '').trim().startsWith('+') ? '+' : ''}${digits}`;
}

export function getSafeOwnerWhatsAppHref(raw: string, message: string): string {
  let digits = digitsOnly(raw);
  if (digits.length < 6 || digits.length > 15) return '';
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    digits = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith('01')) {
    digits = `880${digits.slice(1)}`;
  }
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

export function getSafeMailtoHref(raw: string, subject: string): string {
  const trimmed = String(raw || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) return '';
  return `mailto:${trimmed}?subject=${encodeURIComponent(subject)}`;
}

export default function OwnerContactModal({
  contact,
  schoolId,
  schoolName,
  planLabel,
  expiryDate,
  lang,
  onOpenPayQr,
  onClose,
}: OwnerContactModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const primaryPhone = contact.phone.trim();
  const waNumber = (contact.whatsapp || contact.phone).trim();
  const hasAnyContact = Boolean(primaryPhone || waNumber || contact.email.trim());

  const contextParts: string[] = [];
  if (schoolName) contextParts.push(schoolName);
  if (schoolId) contextParts.push(`(${schoolId})`);
  const schoolRef = contextParts.join(' ');

  const defaultMessage = lang === 'bn'
    ? [
        'আসসালামু আলাইকুম / নমস্কার,',
        schoolRef
          ? `আমি "${schoolRef}" স্কুলের পক্ষ থেকে সফটওয়্যার সাবস্ক্রিপশন / সাপোর্ট সম্পর্কে যোগাযোগ করছি।`
          : 'আমি স্কুল ম্যানেজমেন্ট সফটওয়্যার সাবস্ক্রিপশন / সাপোর্ট সম্পর্কে যোগাযোগ করছি।',
        planLabel ? `প্ল্যান: ${planLabel}` : '',
        expiryDate ? `মেয়াদ: ${expiryDate}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    : [
        'Hello,',
        schoolRef
          ? `I am contacting regarding subscription / support for "${schoolRef}".`
          : 'I am contacting regarding School Management Software subscription / support.',
        planLabel ? `Plan: ${planLabel}` : '',
        expiryDate ? `Expiry: ${expiryDate}` : '',
      ]
        .filter(Boolean)
        .join('\n');

  const telHref = getSafeTelHref(primaryPhone || waNumber);
  const waHref = getSafeOwnerWhatsAppHref(waNumber, defaultMessage);
  const mailHref = getSafeMailtoHref(
    contact.email,
    schoolRef ? `Subscription / Support - ${schoolRef}` : 'Subscription / Support Inquiry'
  );

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-slate-950 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-600 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h3 className="text-sm font-bold leading-tight">
                {t(lang, 'ওনারের সাথে যোগাযোগ ও সাবস্ক্রিপশন', 'Contact Owner & Subscription')}
              </h3>
              <p className="text-[11px] text-slate-300">
                {t(lang, 'নতুন লাইসেন্স, রিনিউ বা যেকোনো সহায়তার জন্য', 'For new plans, renewals, or technical help')}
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

        <div className="p-5 space-y-4">
          {schoolRef && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 space-y-0.5">
              <div className="font-bold text-slate-900">{schoolRef}</div>
              {(planLabel || expiryDate) && (
                <div className="text-[11px] text-slate-600">
                  {[planLabel, expiryDate ? `${t(lang, 'মেয়াদ:', 'Expiry:')} ${expiryDate}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              )}
            </div>
          )}

          {!hasAnyContact ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-4 text-xs text-amber-900 text-center leading-relaxed">
              {t(
                lang,
                'ওয়েবসাইট ওনারের মোবাইল নম্বর বা যোগাযোগের তথ্য এখনো সেট করা হয়নি। সুপার অ্যাডমিন প্যানেল থেকে যুক্ত করলে এখানে সরাসরি কল ও WhatsApp বোতাম দেখা যাবে।',
                'Platform owner contact details have not been configured yet. Once added in the Super Admin panel, direct Call and WhatsApp options will appear here.'
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {contact.name && (
                <div className="text-xs text-slate-600">
                  {t(lang, 'ওনার / সাপোর্ট:', 'Owner / Support:')}{' '}
                  <strong className="text-slate-950">{contact.name}</strong>
                </div>
              )}

              {(primaryPhone || waNumber) && (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 px-3.5 py-2.5 bg-white">
                  <div className="min-w-0">
                    <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      {t(lang, 'মোবাইল নম্বর', 'Mobile Number')}
                    </div>
                    <div className="text-sm font-bold font-mono text-slate-950 truncate">
                      {primaryPhone || waNumber}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyValue('phone', primaryPhone || waNumber)}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    {copiedKey === 'phone' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedKey === 'phone' ? t(lang, 'কপি হয়েছে', 'Copied') : t(lang, 'কপি', 'Copy')}</span>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {telHref && (
                  <a
                    href={telHref}
                    className="px-4 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
                  >
                    <Phone className="w-4 h-4" />
                    <span>{t(lang, 'সরাসরি কল করুন', 'Call Owner')}</span>
                  </a>
                )}
                {waHref && (
                  <a
                    href={waHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-4 h-4" />
                    <span>{t(lang, 'WhatsApp মেসেজ', 'WhatsApp Owner')}</span>
                  </a>
                )}
              </div>

              {mailHref && (
                <a
                  href={mailHref}
                  className="w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-2"
                >
                  <Mail className="w-4 h-4 text-slate-600" />
                  <span className="truncate">{contact.email}</span>
                </a>
              )}

              {contact.note && (
                <p className="text-xs text-slate-600 bg-indigo-50/70 border border-indigo-200 rounded-xl px-3.5 py-2.5 whitespace-pre-line leading-relaxed">
                  {contact.note}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {onOpenPayQr ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPayQr();
                }}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>{t(lang, 'QR কোডে পেমেন্ট করুন', 'Pay via QR Code')}</span>
              </button>
            ) : <span />}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              {t(lang, 'বন্ধ করুন', 'Close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
