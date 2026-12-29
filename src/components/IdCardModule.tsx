import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { IdCard, Palette, Printer, School, User } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { handleSmartPrint } from '../lib/printPdf';
import {
  DEFAULT_ID_CARD_DESIGN,
  hexToRgba,
  normalizeIdCardDesign,
} from '../lib/documentDesign';
import { CLASS_LABELS_BN, CLASS_LIST, t } from '../i18n';
import { IdCardDesignPanel } from './DesignCustomizerPanel';
import type {
  IdCardDesignConfig,
  Language,
  SchoolSettings,
  Student,
  UserRole,
} from '../types';

interface IdCardModuleProps {
  settings: SchoolSettings;
  students: Student[];
  role: UserRole;
  lang: Language;
  initialStudentId?: number | null;
  onUpdateSettings?: (updated: SchoolSettings) => void;
}

function formatAddressDisplay(raw: string): string {
  return (raw || '')
    .replace(/,(?=\S)/g, ', ')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function getPhotoRadiusClass(shape: IdCardDesignConfig['photo_shape']): string {
  if (shape === 'circle') return 'rounded-full';
  if (shape === 'rounded') return 'rounded-xl';
  return 'rounded-none';
}

function StudentIdCardUnit({
  student,
  settings,
  qrDataUrl,
  design,
}: {
  student: Student;
  settings: SchoolSettings;
  qrDataUrl: string;
  design: IdCardDesignConfig;
}) {
  const formattedStudentAddress = formatAddressDisplay(student.address);
  const formattedSchoolAddress = formatAddressDisplay(settings.address);
  const photoRadius = getPhotoRadiusClass(design.photo_shape);
  const primary = design.primary_color;
  const accent = design.accent_color;
  const bg = design.bg_color;

  const isHorizontal = design.orientation === 'horizontal';
  const badgeText = design.badge_label || 'IDENTITY CARD';

  const infoFields = [
    { label: "STUDENT'S ID", value: student.student_code, mono: true, highlight: true, show: true },
    { label: 'NAME', value: student.name, upper: true, bold: true, show: true },
    { label: 'FATHER', value: student.father_name, upper: true, show: design.show_father },
    { label: 'CLASS', value: `${student.class_name}, ROLL- ${student.roll_no}`, upper: true, show: true },
    { label: 'D.O.B', value: student.dob, mono: true, show: design.show_dob },
    { label: 'ADDRESS', value: formattedStudentAddress, upper: true, multiline: true, show: design.show_address },
    { label: 'CONTACT', value: student.phone, mono: true, show: true },
    { label: 'B. GROUP', value: `'${student.blood_group || 'N/A'}'`, bold: true, show: design.show_blood_group },
  ].filter((f) => f.show);

  // =============================================
  // HORIZONTAL (LANDSCAPE CR80) LAYOUT
  // =============================================
  if (isHorizontal) {
    const isMinimal = design.template === 'minimal_edge';
    const isRoyal = design.template === 'royal_crest';

    return (
      <div
        className={`id-card-print-item w-[452px] h-[286px] rounded-xl overflow-hidden shadow-md relative flex flex-col justify-between select-none ${
          isRoyal ? 'border-[3px]' : 'border border-slate-300'
        }`}
        style={{ backgroundColor: bg, borderColor: isRoyal ? primary : undefined }}
      >
        {/* Top Accent Strip / Header */}
        {isMinimal ? (
          <div className="relative px-4 pt-3 pb-2 border-b-2 flex items-center justify-between gap-3" style={{ borderColor: accent }}>
            <div className="absolute left-0 top-0 bottom-0 w-1.5" style={{ backgroundColor: primary }} />
            <div className="flex items-center gap-2.5 min-w-0 pl-1.5">
              <div
                className="w-10 h-10 rounded-lg bg-white p-0.5 border shrink-0 flex items-center justify-center overflow-hidden"
                style={{ borderColor: accent }}
              >
                {settings.logo_url ? (
                  <img src={settings.logo_url} alt={settings.school_name} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
                ) : (
                  <School className="w-5 h-5" style={{ color: primary }} />
                )}
              </div>
              <div className="min-w-0">
                <h3 className="text-[13px] font-extrabold uppercase tracking-wide leading-tight truncate" style={{ color: primary }}>
                  {settings.school_name}
                </h3>
                {settings.address?.trim() && (
                  <p className="text-[8.5px] text-slate-600 truncate">{formattedSchoolAddress}</p>
                )}
              </div>
            </div>
            <span
              className="shrink-0 text-[9px] font-bold tracking-[0.1em] px-2.5 py-0.5 rounded uppercase text-white"
              style={{ backgroundColor: primary }}
            >
              {badgeText}
            </span>
          </div>
        ) : (
          <div
            className="relative px-4 py-2.5 text-white flex items-center justify-between gap-3"
            style={{ backgroundColor: primary }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-10 h-10 rounded-full bg-white p-0.5 border-2 shrink-0 flex items-center justify-center overflow-hidden"
                style={{ borderColor: accent }}
              >
                {settings.logo_url ? (
                  <img src={settings.logo_url} alt={settings.school_name} referrerPolicy="no-referrer" className="w-full h-full object-contain rounded-full" />
                ) : (
                  <School className="w-5 h-5" style={{ color: primary }} />
                )}
              </div>
              <div className="min-w-0 border-l border-white/60 pl-2.5">
                <h3 className="text-[13px] font-extrabold uppercase tracking-wide leading-tight truncate text-white">
                  {settings.school_name}
                </h3>
                <p className="text-[8.5px] text-white/85 truncate mt-0.5">
                  {settings.registration_no?.trim()
                    ? `Reg: ${settings.registration_no.trim()}${settings.academic_session ? ` · Session ${settings.academic_session}` : ''}`
                    : settings.academic_session
                    ? `Academic Session: ${settings.academic_session}`
                    : settings.phone || ''}
                </p>
              </div>
            </div>
            <span
              className="shrink-0 text-[9px] font-extrabold tracking-[0.1em] px-2.5 py-0.5 rounded uppercase"
              style={{ backgroundColor: accent, color: '#0f172a' }}
            >
              {badgeText}
            </span>
          </div>
        )}

        {/* Body */}
        <div className="relative flex-1 px-4 py-2.5 flex items-center gap-3.5 overflow-hidden">
          {design.show_watermark && settings.logo_url && (
            <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <img src={settings.logo_url} alt="" referrerPolicy="no-referrer" className="w-28 h-28 object-contain opacity-[0.08]" />
            </div>
          )}

          {/* Left Photo */}
          <div className="relative z-10 flex flex-col items-center shrink-0 gap-1.5">
            <div
              className={`w-[86px] h-[100px] bg-white p-0.5 border-2 overflow-hidden flex items-center justify-center ${photoRadius}`}
              style={{ borderColor: primary }}
            >
              {student.photo_url ? (
                <img src={student.photo_url} alt={student.name} referrerPolicy="no-referrer" className={`w-full h-full object-cover block ${photoRadius}`} />
              ) : (
                <User className="w-9 h-9 text-slate-400" />
              )}
            </div>
            {design.show_signature && (
              <div className="text-center w-24">
                <div className="h-5 flex items-end justify-center">
                  {settings.headmaster_signature_url ? (
                    <img src={settings.headmaster_signature_url} alt="Sign" className="max-h-5 max-w-[84px] object-contain mix-blend-multiply" />
                  ) : (
                    <span className="text-[8.5px] italic font-serif text-slate-700">
                      {settings.principal_name ? settings.principal_name.split(' ').slice(0, 2).join(' ') : 'Headmaster'}
                    </span>
                  )}
                </div>
                <div className="border-t border-slate-500 text-[7.5px] font-semibold text-slate-700 pt-0.5 leading-none">
                  Headmaster
                </div>
              </div>
            )}
          </div>

          {/* Center Student Details */}
          <div className="relative z-10 flex-1 min-w-0 space-y-0.5 text-[10px] leading-[1.3]">
            {infoFields.map((field) => (
              <div
                key={field.label}
                className={`grid grid-cols-[74px_8px_1fr] ${field.multiline ? 'items-start' : 'items-baseline'}`}
              >
                <span className="text-right font-extrabold" style={{ color: primary }}>
                  {field.label}
                </span>
                <span className="text-center font-bold" style={{ color: primary }}>:</span>
                <span
                  className={`${field.mono ? 'font-mono tabular-nums' : ''} ${field.bold || field.highlight ? 'font-extrabold' : 'font-semibold'} ${
                    field.upper ? 'uppercase' : ''
                  } ${field.multiline ? 'text-[9px] leading-[1.25] whitespace-pre-line break-words line-clamp-2' : 'truncate'}`}
                  style={{ color: field.highlight ? primary : '#1e1b4b' }}
                >
                  {field.value}
                </span>
              </div>
            ))}
          </div>

          {/* Right QR */}
          {design.show_qr && (
            <div className="relative z-10 shrink-0 flex flex-col items-center justify-center">
              <div className="bg-white p-1 rounded border" style={{ borderColor: hexToRgba(primary, 0.35) }}>
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt={`QR ${student.student_code}`} className="w-[62px] h-[62px] block" />
                ) : (
                  <div className="w-[62px] h-[62px] bg-slate-100" />
                )}
              </div>
              <span className="mt-0.5 font-mono text-[7px] font-bold text-slate-600">{student.student_code}</span>
            </div>
          )}
        </div>

        {/* Footer Bar */}
        <div
          className="px-4 py-1.5 flex items-center justify-between gap-2 text-[8.5px]"
          style={{
            backgroundColor: isMinimal ? hexToRgba(primary, 0.08) : primary,
            color: isMinimal ? '#1e293b' : '#ffffff',
            borderTop: `2px solid ${accent}`,
          }}
        >
          <p className="truncate font-medium">{formattedSchoolAddress}</p>
          {settings.phone?.trim() && (
            <span className="font-mono font-bold shrink-0 tabular-nums">Ph: {settings.phone.trim()}</span>
          )}
        </div>
      </div>
    );
  }

  // =============================================
  // VERTICAL (PORTRAIT 300×472) LAYOUT
  // =============================================
  const isWave = design.template === 'curved_wave';
  const isModernBand = design.template === 'modern_band';
  const isMinimalEdge = design.template === 'minimal_edge';
  const isRoyalCrest = design.template === 'royal_crest';

  return (
    <div
      className={`id-card-print-item w-[300px] h-[472px] rounded-xl overflow-hidden shadow-md relative flex flex-col justify-between select-none ${
        isRoyalCrest ? 'border-[3px]' : 'border border-slate-300'
      }`}
      style={{
        backgroundColor: bg,
        borderColor: isRoyalCrest ? primary : undefined,
      }}
    >
      {/* HEADER VARIATIONS */}
      {isMinimalEdge ? (
        <div className="relative z-0 pt-3.5 px-4 pb-3 border-b-2" style={{ borderColor: accent, backgroundColor: bg }}>
          <div className="absolute top-0 left-0 right-0 h-2" style={{ backgroundColor: primary }} />
          <div className="flex items-center gap-2.5 mt-1">
            <div
              className="w-11 h-11 rounded-lg bg-white p-0.5 border shrink-0 flex items-center justify-center overflow-hidden"
              style={{ borderColor: accent }}
            >
              {settings.logo_url ? (
                <img src={settings.logo_url} alt={settings.school_name} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
              ) : (
                <School className="w-6 h-6" style={{ color: primary }} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[12.5px] font-extrabold uppercase tracking-wide leading-tight line-clamp-2" style={{ color: primary }}>
                {settings.school_name}
              </h3>
              {settings.academic_session && (
                <p className="text-[8.5px] font-medium text-slate-500 mt-0.5 truncate">
                  Session: {settings.academic_session}
                </p>
              )}
            </div>
          </div>
          <div className="mt-2.5 flex justify-center">
            <span
              className="text-white font-bold text-[10px] tracking-[0.12em] px-4 py-0.5 rounded-full uppercase"
              style={{ backgroundColor: primary }}
            >
              {badgeText}
            </span>
          </div>
        </div>
      ) : isModernBand ? (
        <div className="relative z-0 text-white pt-3.5 px-3.5 pb-6" style={{ backgroundColor: primary }}>
          <div className="flex items-center gap-2.5">
            <div
              className="w-11 h-11 rounded-lg bg-white p-0.5 border-2 shrink-0 flex items-center justify-center overflow-hidden"
              style={{ borderColor: accent }}
            >
              {settings.logo_url ? (
                <img src={settings.logo_url} alt={settings.school_name} referrerPolicy="no-referrer" className="w-full h-full object-contain" />
              ) : (
                <School className="w-6 h-6" style={{ color: primary }} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="text-[12.5px] font-extrabold uppercase tracking-wide leading-tight line-clamp-2 text-white">
                {settings.school_name}
              </h3>
              <p className="text-[8.5px] text-white/85 mt-0.5 truncate">
                {settings.registration_no?.trim()
                  ? `Reg: ${settings.registration_no.trim()}`
                  : settings.academic_session
                  ? `Session: ${settings.academic_session}`
                  : ''}
              </p>
            </div>
          </div>
          <div className="mt-2 flex justify-center">
            <div
              className="font-bold text-[10px] tracking-[0.12em] px-4 py-0.5 rounded uppercase"
              style={{ backgroundColor: accent, color: '#0f172a' }}
            >
              {badgeText}
            </div>
          </div>
          <div className="h-1.5 w-full absolute bottom-0 left-0 right-0" style={{ backgroundColor: accent }} />
        </div>
      ) : isRoyalCrest ? (
        <div className="relative z-0 text-white pt-3 px-3.5 pb-7 text-center" style={{ backgroundColor: primary }}>
          <div className="flex flex-col items-center gap-1">
            <div
              className="w-12 h-12 rounded-full bg-white p-0.5 border-2 flex items-center justify-center overflow-hidden shadow-sm"
              style={{ borderColor: accent }}
            >
              {settings.logo_url ? (
                <img src={settings.logo_url} alt={settings.school_name} referrerPolicy="no-referrer" className="w-full h-full object-contain rounded-full" />
              ) : (
                <School className="w-6 h-6" style={{ color: primary }} />
              )}
            </div>
            <h3 className="text-[12px] font-extrabold uppercase tracking-wide leading-tight line-clamp-2 text-white">
              {settings.school_name}
            </h3>
            <div
              className="text-[9.5px] font-bold tracking-[0.14em] px-3.5 py-0.5 rounded uppercase border mt-0.5"
              style={{ backgroundColor: accent, color: '#0f172a', borderColor: bg }}
            >
              {badgeText}
            </div>
          </div>
        </div>
      ) : (
        /* Classic Curved Wave Header */
        <div className="relative z-0 text-white pt-3 px-3.5 pb-10" style={{ backgroundColor: primary }}>
          <div className="flex items-center gap-2.5">
            <div
              className="w-12 h-12 rounded-full bg-white p-0.5 border-2 shrink-0 flex items-center justify-center overflow-hidden shadow-sm"
              style={{ borderColor: accent }}
            >
              {settings.logo_url ? (
                <img
                  src={settings.logo_url}
                  alt={settings.school_name}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain rounded-full"
                />
              ) : (
                <School className="w-6 h-6" style={{ color: primary }} />
              )}
            </div>
            <div className="border-l-2 border-white/90 pl-2.5 min-w-0 flex-1">
              <h3 className="text-[13px] font-extrabold uppercase tracking-wide leading-tight text-white line-clamp-2">
                {settings.school_name}
              </h3>
              <p className="text-[9px] italic text-white/85 mt-0.5 truncate">
                {settings.registration_no?.trim()
                  ? `Reg: ${settings.registration_no.trim()} · Session ${settings.academic_session}`
                  : settings.academic_session
                  ? `[Academic Session · ${settings.academic_session}]`
                  : ''}
              </p>
            </div>
          </div>

          <div className="mt-2 flex justify-center relative z-10">
            <div
              className="text-slate-950 font-bold text-[10.5px] tracking-[0.12em] px-4 py-0.5 rounded shadow-sm uppercase"
              style={{ backgroundColor: accent }}
            >
              {badgeText}
            </div>
          </div>

          <svg
            viewBox="0 0 300 44"
            preserveAspectRatio="none"
            className="absolute -bottom-[2px] -left-[1px] w-[calc(100%+2px)] h-[42px] pointer-events-none block"
            aria-hidden="true"
          >
            <path d="M-2,12 Q150,44 302,4 L302,48 L-2,48 Z" fill={accent} />
            <path d="M-2,18 Q150,48 302,10 L302,48 L-2,48 Z" fill={bg} />
          </svg>
        </div>
      )}

      {/* Center Portrait Photo */}
      <div className={`relative z-30 flex justify-center ${isWave ? '-mt-9' : isRoyalCrest ? '-mt-6' : 'mt-2.5'}`}>
        <div
          className={`w-[84px] h-[98px] bg-white p-0.5 border-2 overflow-hidden flex items-center justify-center ${photoRadius}`}
          style={{ borderColor: primary }}
        >
          {student.photo_url ? (
            <img
              src={student.photo_url}
              alt={student.name}
              referrerPolicy="no-referrer"
              className={`w-full h-full object-cover block ${photoRadius}`}
            />
          ) : (
            <User className="w-9 h-9 text-slate-400" />
          )}
        </div>
      </div>

      {/* Body with Faint School Logo Watermark */}
      <div
        className="relative z-10 px-3.5 pt-2 pb-1 flex-1 flex flex-col justify-center overflow-hidden"
        style={{ backgroundColor: bg }}
      >
        {design.show_watermark && settings.logo_url && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 flex items-center justify-center"
          >
            <img
              src={settings.logo_url}
              alt=""
              referrerPolicy="no-referrer"
              className="w-28 h-28 object-contain opacity-[0.1]"
            />
          </div>
        )}

        <div className="relative z-10 space-y-0.5 text-[10.5px] leading-[1.3]">
          {infoFields.map((field) => (
            <div
              key={field.label}
              className={`grid grid-cols-[84px_10px_1fr] ${field.multiline ? 'items-start' : 'items-baseline'}`}
            >
              <span className="text-right font-extrabold leading-[1.25]" style={{ color: primary }}>
                {field.label}
              </span>
              <span className="text-center font-bold leading-[1.25]" style={{ color: primary }}>:</span>
              <span
                className={`${field.mono ? 'font-mono tabular-nums' : ''} ${
                  field.bold || field.highlight ? 'font-extrabold' : 'font-bold'
                } ${field.upper ? 'uppercase' : ''} ${
                  field.multiline
                    ? 'text-[10px] leading-[1.25] whitespace-pre-line break-words min-h-[2.4em]'
                    : 'truncate'
                }`}
                style={{ color: field.highlight ? primary : '#1e1b4b' }}
              >
                {field.value}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <div className="relative pt-1.5">
        {design.show_signature && (
          <div className="relative z-10 px-4 pb-1 flex items-end justify-between">
            <div className="text-center w-28">
              <div className="h-6 flex items-end justify-center pb-0.5">
                {settings.headmaster_signature_url ? (
                  <img
                    src={settings.headmaster_signature_url}
                    alt="Headmaster Signature"
                    className="max-h-6 max-w-[96px] object-contain mix-blend-multiply"
                  />
                ) : (
                  <span className="text-[10px] italic font-semibold text-slate-700 font-serif">
                    {settings.principal_name ? settings.principal_name.split(' ').slice(0, 2).join(' ') : 'Headmaster'}
                  </span>
                )}
              </div>
              <div className="border-t border-slate-700 pt-0.5 text-[9px] font-semibold text-slate-800 whitespace-nowrap">
                Director / Headmaster
              </div>
            </div>
            <div className="w-16" aria-hidden="true" />
          </div>
        )}

        <div
          className="relative px-3 pt-2.5 pb-2.5"
          style={{
            backgroundColor: isMinimalEdge ? hexToRgba(primary, 0.08) : primary,
            color: isMinimalEdge ? '#1e293b' : '#ffffff',
            borderTop: isWave ? undefined : `3px solid ${accent}`,
          }}
        >
          {isWave && (
            <svg
              viewBox="0 0 300 32"
              preserveAspectRatio="none"
              className="absolute -top-6 -left-[1px] w-[calc(100%+2px)] h-[30px] pointer-events-none block"
              aria-hidden="true"
            >
              <path d="M-2,8 Q145,32 302,0 L302,34 L-2,34 Z" fill={accent} />
              <path d="M-2,14 Q145,36 302,6 L302,34 L-2,34 Z" fill={primary} />
            </svg>
          )}

          <div className="relative z-10 flex items-end justify-between gap-2">
            <div className="min-w-0 flex-1 space-y-0.5 text-[8.5px] leading-[1.25]">
              <p className="font-bold tracking-wide flex flex-wrap items-center gap-x-1.5 leading-tight">
                <span>SCHOOL ADDRESS:-</span>
                {settings.phone?.trim() && (
                  <span className="font-mono font-semibold tabular-nums whitespace-nowrap">
                    CONT:- {settings.phone.trim()}
                  </span>
                )}
              </p>
              <p
                className="font-semibold uppercase leading-[1.3] whitespace-pre-line break-words min-h-[2.4em]"
                style={{ color: isMinimalEdge ? '#334155' : hexToRgba('#fef3c7', 0.95) }}
              >
                {formattedSchoolAddress}
              </p>
            </div>

            {design.show_qr && (
              <div className="shrink-0 bg-white p-1 rounded shadow-sm -mt-7 border border-slate-200">
                {qrDataUrl ? (
                  <img src={qrDataUrl} alt={`QR ${student.student_code}`} className="w-[54px] h-[54px] block" />
                ) : (
                  <div className="w-[54px] h-[54px] bg-slate-100" />
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function IdCardModule({
  settings,
  students,
  role,
  lang,
  initialStudentId = null,
  onUpdateSettings,
}: IdCardModuleProps) {
  const cardsRef = useRef<HTMLDivElement>(null);
  const initialStu = students.find((s) => s.id === initialStudentId) || students[0] || null;
  const [selectedClass, setSelectedClass] = useState(initialStu?.class_name || 'Class 2');
  const [selectedStudentId, setSelectedStudentId] = useState<number>(initialStu?.id || 0);
  const [printMode, setPrintMode] = useState<'single' | 'class_batch'>('single');
  const [qrMap, setQrMap] = useState<Record<number, string>>({});
  const [printing, setPrinting] = useState(false);

  const [designOpen, setDesignOpen] = useState(false);
  const [design, setDesign] = useState<IdCardDesignConfig>(() =>
    normalizeIdCardDesign(settings.design_config?.id_card)
  );
  const [savingDesign, setSavingDesign] = useState(false);
  const [designMsg, setDesignMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    setDesign(normalizeIdCardDesign(settings.design_config?.id_card));
  }, [settings.school_id, settings.design_config?.id_card]);

  useEffect(() => {
    if (initialStudentId) {
      const target = students.find((s) => s.id === initialStudentId);
      if (target) {
        setSelectedClass(target.class_name);
        setSelectedStudentId(target.id);
      }
    }
  }, [initialStudentId, students]);

  const classStudents = useMemo(() => {
    if (role === 'student') return students;
    return students.filter((s) => s.class_name === selectedClass);
  }, [students, selectedClass, role]);

  useEffect(() => {
    if (classStudents.length > 0 && !classStudents.some((s) => s.id === selectedStudentId)) {
      setSelectedStudentId(classStudents[0].id);
    }
  }, [classStudents, selectedStudentId]);

  const targetStudents = useMemo(() => {
    if (role === 'student' || printMode === 'single') {
      const one = students.find((s) => s.id === selectedStudentId) || classStudents[0];
      return one ? [one] : [];
    }
    return classStudents;
  }, [role, printMode, students, selectedStudentId, classStudents]);

  useEffect(() => {
    let active = true;
    async function generateAllQRs() {
      const next: Record<number, string> = {};
      for (const s of targetStudents) {
        const payload = [
          `School: ${settings.school_name}`,
          ...(settings.registration_no?.trim() ? [`Reg. No: ${settings.registration_no.trim()}`] : []),
          `ID: ${s.student_code}`,
          `Name: ${s.name}`,
          `Class: ${s.class_name} (Roll ${s.roll_no})`,
          `Father: ${s.father_name}`,
          `DOB: ${s.dob}`,
          `Blood Group: ${s.blood_group || 'N/A'}`,
          `Phone: ${s.phone}`,
          `Address: ${s.address}`,
        ].join('\n');
        try {
          next[s.id] = await QRCode.toDataURL(payload, {
            width: 180,
            margin: 1,
            color: { dark: '#0f172a', light: '#ffffff' },
          });
        } catch {
          next[s.id] = '';
        }
      }
      if (active) setQrMap(next);
    }
    if (targetStudents.length > 0) {
      generateAllQRs();
    }
    return () => {
      active = false;
    };
  }, [targetStudents, settings.school_name, settings.registration_no]);

  const handleSaveDesign = async () => {
    setSavingDesign(true);
    setDesignMsg(null);
    try {
      const res = await apiFetch<{ school?: SchoolSettings }>('/api/design-config', {
        method: 'PUT',
        body: JSON.stringify({ id_card: design }),
      });
      if (res.school) onUpdateSettings?.(res.school);
      setDesignMsg({
        type: 'success',
        text: t(lang, 'এই স্কুলের আইডি কার্ড ডিজাইন সেভ হয়েছে।', 'ID card design saved for this school.'),
      });
    } catch (err) {
      setDesignMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to save design',
      });
    } finally {
      setSavingDesign(false);
    }
  };

  const handleResetDesign = async () => {
    setSavingDesign(true);
    setDesignMsg(null);
    try {
      const res = await apiFetch<{ school?: SchoolSettings }>('/api/design-config/id_card', {
        method: 'DELETE',
      });
      setDesign(DEFAULT_ID_CARD_DESIGN);
      if (res.school) onUpdateSettings?.(res.school);
      setDesignMsg({
        type: 'success',
        text: t(lang, 'ডিফল্ট ডিজাইন ফিরিয়ে আনা হয়েছে।', 'Reset to default design.'),
      });
    } catch (err) {
      setDesignMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to reset design',
      });
    } finally {
      setSavingDesign(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="no-print bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 mr-2">
            <IdCard className="w-5 h-5 text-slate-700" />
            <h2 className="text-base font-bold text-slate-950">
              {t(lang, 'অটো স্টুডেন্ট আই কার্ড (QR সহ)', 'Auto Student ID Card with QR')}
            </h2>
          </div>

          {role !== 'student' && (
            <>
              <select
                value={selectedClass}
                onChange={(e) => setSelectedClass(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                {CLASS_LIST.map((cls) => (
                  <option key={cls} value={cls}>
                    {lang === 'bn' ? CLASS_LABELS_BN[cls] || cls : cls}
                  </option>
                ))}
              </select>

              {printMode === 'single' && (
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(Number(e.target.value))}
                  className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white min-w-[200px]"
                >
                  {classStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      Roll {s.roll_no} · {s.name}
                    </option>
                  ))}
                </select>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {role === 'admin' && (
            <button
              type="button"
              onClick={() => setDesignOpen((v) => !v)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg border flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                designOpen
                  ? 'bg-amber-100 border-amber-400 text-amber-950'
                  : 'bg-white border-slate-300 text-slate-800 hover:bg-slate-50'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>{t(lang, 'ডিজাইন পরিবর্তন', 'Customize Design')}</span>
            </button>
          )}

          {role !== 'student' && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setPrintMode('single')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  printMode === 'single' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t(lang, 'একটি কার্ড', 'Single Card')}
              </button>
              <button
                type="button"
                onClick={() => setPrintMode('class_batch')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  printMode === 'class_batch' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600'
                }`}
              >
                {t(lang, 'সকল ক্লাস ব্যাচ', 'Batch Class Print')}
              </button>
            </div>
          )}

          <button
            type="button"
            disabled={printing || targetStudents.length === 0}
            onClick={async () => {
              setPrinting(true);
              try {
                await handleSmartPrint(
                  cardsRef.current,
                  `id_cards_${selectedClass.replace(/\s+/g, '_')}.pdf`
                );
              } finally {
                setPrinting(false);
              }
            }}
            className="px-4 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-slate-800 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>{printing ? t(lang, 'তৈরি হচ্ছে...', 'Preparing...') : t(lang, 'প্রিন্ট আই কার্ড', 'Print ID Card')}</span>
          </button>
        </div>
      </div>

      {/* Live Design Customizer (Admin Only) */}
      {role === 'admin' && designOpen && (
        <IdCardDesignPanel
          value={design}
          lang={lang}
          saving={savingDesign}
          statusMsg={designMsg}
          onChange={setDesign}
          onSave={handleSaveDesign}
          onReset={handleResetDesign}
          onClose={() => setDesignOpen(false)}
        />
      )}

      {/* ID Card Preview / Print Grid */}
      {targetStudents.length > 0 ? (
        <div ref={cardsRef} className="bg-slate-100/70 border border-slate-200 rounded-xl p-6 sm:p-10 print-container">
          <div className="flex flex-wrap justify-center gap-6">
            {targetStudents.map((stu) => (
              <StudentIdCardUnit
                key={stu.id}
                student={stu}
                settings={settings}
                qrDataUrl={qrMap[stu.id] || ''}
                design={design}
              />
            ))}
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-xs text-slate-500">
          {t(lang, 'এই ক্লাসে কোনো শিক্ষার্থী নেই।', 'No students available in this class.')}
        </div>
      )}
    </div>
  );
}
