import { useState } from 'react';
import { Check, Palette, RotateCcw, Save, X } from 'lucide-react';
import {
  ACCENT_COLOR_SWATCHES,
  DESIGN_COLOR_SWATCHES,
  PAPER_BG_SWATCHES,
} from '../lib/documentDesign';
import { t } from '../i18n';
import type {
  AdmitCardDesignConfig,
  AdmitCardFormat,
  AdmitCardTemplate,
  IdCardDesignConfig,
  IdCardOrientation,
  IdCardPhotoShape,
  IdCardTemplate,
  Language,
  MarksheetBorderStyle,
  MarksheetDesignConfig,
  MarksheetTemplate,
} from '../types';

interface ColorRowProps {
  label: string;
  value: string;
  swatches: Array<{ name: string; hex: string }>;
  onChange: (hex: string) => void;
}

function ColorRow({ label, value, swatches, onChange }: ColorRowProps) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-[11px] font-semibold text-slate-700">{label}</label>
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            aria-label={label}
            className="w-6 h-6 rounded border border-slate-300 cursor-pointer bg-white p-0"
          />
          <span className="font-mono text-[10px] text-slate-600 uppercase">{value}</span>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {swatches.map((sw) => {
          const active = value.toLowerCase() === sw.hex.toLowerCase();
          return (
            <button
              key={sw.hex}
              type="button"
              title={sw.name}
              onClick={() => onChange(sw.hex)}
              className={`w-6 h-6 rounded-md border flex items-center justify-center transition-transform cursor-pointer ${
                active ? 'border-slate-900 scale-110 ring-1 ring-slate-900' : 'border-slate-300 hover:scale-105'
              }`}
              style={{ backgroundColor: sw.hex }}
            >
              {active && (
                <Check
                  className={`w-3 h-3 ${
                    sw.hex === '#ffffff' || sw.hex === '#fbfaf6' || sw.hex === '#f8fafc' || sw.hex === '#f0fdf4' || sw.hex === '#fffbeb' || sw.hex === '#f0f9ff' || sw.hex === '#facc15'
                      ? 'text-slate-900'
                      : 'text-white'
                  }`}
                />
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleChip({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-slate-100 cursor-pointer text-[11px] font-medium text-slate-700 select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-3.5 h-3.5 accent-slate-900 rounded cursor-pointer"
      />
      <span>{label}</span>
    </label>
  );
}

interface BasePanelProps {
  title: string;
  subtitle: string;
  lang: Language;
  saving: boolean;
  statusMsg: { type: 'success' | 'error'; text: string } | null;
  onSave: () => void;
  onReset: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

function CustomizerShell({
  title,
  subtitle,
  lang,
  saving,
  statusMsg,
  onSave,
  onReset,
  onClose,
  children,
}: BasePanelProps) {
  return (
    <div className="no-print bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">
      <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-white/15 flex items-center justify-center">
            <Palette className="w-4 h-4 text-amber-300" />
          </div>
          <div>
            <h3 className="text-sm font-bold leading-tight">{title}</h3>
            <p className="text-[11px] text-slate-300 leading-tight mt-0.5">{subtitle}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 cursor-pointer"
          aria-label={t(lang, 'বন্ধ করুন', 'Close')}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 sm:p-5 space-y-5">{children}</div>

      <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs font-medium min-h-[18px]">
          {statusMsg && (
            <span className={statusMsg.type === 'success' ? 'text-emerald-700' : 'text-red-700'}>
              {statusMsg.text}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={onReset}
            className="px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-white text-slate-700 rounded-lg hover:bg-slate-100 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t(lang, 'ডিফল্ট ডিজাইন', 'Reset Default')}</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={onSave}
            className="px-4 py-1.5 text-xs font-semibold bg-emerald-700 text-white rounded-lg hover:bg-emerald-800 disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>
              {saving
                ? t(lang, 'সেভ হচ্ছে...', 'Saving...')
                : t(lang, 'এই স্কুলের ডিজাইন সেভ করুন', 'Save School Design')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function MarksheetDesignPanel({
  value,
  lang,
  saving,
  statusMsg,
  onChange,
  onSave,
  onReset,
  onClose,
}: {
  value: MarksheetDesignConfig;
  lang: Language;
  saving: boolean;
  statusMsg: { type: 'success' | 'error'; text: string } | null;
  onChange: (next: MarksheetDesignConfig) => void;
  onSave: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const templates: Array<{
    id: MarksheetTemplate;
    label: string;
    primary: string;
    accent: string;
    bg: string;
    border: MarksheetBorderStyle;
  }> = [
    { id: 'royal_gold', label: t(lang, 'রয়্যাল গোল্ড বর্ডার', 'Royal Gold'), primary: '#7d4a1c', accent: '#d99b1e', bg: '#fbfaf6', border: 'braided' },
    { id: 'modern_clean', label: t(lang, 'মডার্ন ক্লিন', 'Modern Clean'), primary: '#0f2a5c', accent: '#0284c7', bg: '#ffffff', border: 'solid' },
    { id: 'emerald_academic', label: t(lang, 'এমারেল্ড সার্টিফিকেট', 'Emerald Academic'), primary: '#065f46', accent: '#d99b1e', bg: '#f0fdf4', border: 'double' },
    { id: 'classic_double', label: t(lang, 'ক্লাসিক ডাবল ফ্রেম', 'Classic Double'), primary: '#1e293b', accent: '#64748b', bg: '#ffffff', border: 'double' },
  ];

  const borders: Array<{ id: MarksheetBorderStyle; label: string }> = [
    { id: 'braided', label: t(lang, 'ব্রেইডেড ডিজাইন', 'Braided') },
    { id: 'double', label: t(lang, 'ডাবল লাইন', 'Double Line') },
    { id: 'solid', label: t(lang, 'সলিড ফ্রেম', 'Solid') },
    { id: 'minimal', label: t(lang, 'মিনিমাল', 'Minimal') },
  ];

  return (
    <CustomizerShell
      title={t(lang, 'মার্কশিট ডিজাইন কাস্টমাইজার', 'Marksheet Design Customizer')}
      subtitle={t(lang, 'প্রতিটি স্কুল নিজের পছন্দমতো মার্কশিটের রঙ, বর্ডার ও লেখা সেভ করতে পারবে।', 'Customize colors, borders, headings, and labels exclusively for this school.')}
      lang={lang}
      saving={saving}
      statusMsg={statusMsg}
      onSave={onSave}
      onReset={onReset}
      onClose={onClose}
    >
      <div className="space-y-1.5">
        <label className="text-[11px] font-semibold text-slate-700">
          {t(lang, 'টেমপ্লেট স্টাইল নির্বাচন করুন', 'Select Template Style')}
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {templates.map((tpl) => {
            const active = value.template === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    template: tpl.id,
                    primary_color: tpl.primary,
                    accent_color: tpl.accent,
                    bg_color: tpl.bg,
                    border_style: tpl.border,
                  })
                }
                className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                  active ? 'border-slate-900 bg-slate-50 shadow-sm' : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div
                  className="h-10 rounded-md mb-2 border-2 flex items-center justify-center"
                  style={{ backgroundColor: tpl.bg, borderColor: tpl.primary }}
                >
                  <div className="w-4/5 h-2 rounded-sm" style={{ backgroundColor: tpl.accent }} />
                </div>
                <p className="text-[11px] font-bold text-slate-800">{tpl.label}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ColorRow
          label={t(lang, 'মূল রঙ (Primary)', 'Primary Color')}
          value={value.primary_color}
          swatches={DESIGN_COLOR_SWATCHES}
          onChange={(hex) => onChange({ ...value, primary_color: hex })}
        />
        <ColorRow
          label={t(lang, 'অ্যাকসেন্ট রঙ (Border/Highlight)', 'Accent Color')}
          value={value.accent_color}
          swatches={ACCENT_COLOR_SWATCHES}
          onChange={(hex) => onChange({ ...value, accent_color: hex })}
        />
        <ColorRow
          label={t(lang, 'পেপার ব্যাকগ্রাউন্ড', 'Paper Background')}
          value={value.bg_color}
          swatches={PAPER_BG_SWATCHES}
          onChange={(hex) => onChange({ ...value, bg_color: hex })}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'বর্ডার স্টাইল', 'Border Style')}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {borders.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => onChange({ ...value, border_style: b.id })}
                className={`px-3 py-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                  value.border_style === b.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {b.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'কাস্টম শিরোনাম (খালি রাখলে ডিফল্ট থাকবে)', 'Custom Title (blank uses default)')}
          </label>
          <input
            type="text"
            value={value.custom_title}
            onChange={(e) => onChange({ ...value, custom_title: e.target.value })}
            placeholder="e.g. ANNUAL PROGRESS REPORT"
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            {t(lang, 'বাম স্বাক্ষর লেবেল', 'Left Signature Label')}
          </label>
          <input
            type="text"
            value={value.sig_left_label}
            onChange={(e) => onChange({ ...value, sig_left_label: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            {t(lang, 'মাঝের স্বাক্ষর লেবেল', 'Center Signature Label')}
          </label>
          <input
            type="text"
            value={value.sig_center_label}
            onChange={(e) => onChange({ ...value, sig_center_label: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            {t(lang, 'ডান স্বাক্ষর লেবেল', 'Right Signature Label')}
          </label>
          <input
            type="text"
            value={value.sig_right_label}
            onChange={(e) => onChange({ ...value, sig_right_label: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <ToggleChip label={t(lang, 'ছাত্রের ছবি দেখাবে', 'Show Student Photo')} checked={value.show_photo} onChange={(v) => onChange({ ...value, show_photo: v })} />
        <ToggleChip label={t(lang, 'লোগো ওয়াটারমার্ক', 'Logo Watermark')} checked={value.show_watermark} onChange={(v) => onChange({ ...value, show_watermark: v })} />
        <ToggleChip label={t(lang, 'গ্রেডিং স্কেল দেখাবে', 'Show Grading Scale')} checked={value.show_grading_scale} onChange={(v) => onChange({ ...value, show_grading_scale: v })} />
      </div>

      {value.show_grading_scale && (
        <div>
          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
            {t(lang, 'গ্রেডিং স্কেল নোট', 'Grading Scale Note')}
          </label>
          <input
            type="text"
            value={value.grading_scale_note}
            onChange={(e) => onChange({ ...value, grading_scale_note: e.target.value })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
      )}
    </CustomizerShell>
  );
}

export function IdCardDesignPanel({
  value,
  lang,
  saving,
  statusMsg,
  onChange,
  onSave,
  onReset,
  onClose,
}: {
  value: IdCardDesignConfig;
  lang: Language;
  saving: boolean;
  statusMsg: { type: 'success' | 'error'; text: string } | null;
  onChange: (next: IdCardDesignConfig) => void;
  onSave: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const templates: Array<{
    id: IdCardTemplate;
    label: string;
    primary: string;
    accent: string;
    bg: string;
  }> = [
    { id: 'curved_wave', label: t(lang, 'কার্ভড ওয়েভ', 'Curved Wave'), primary: '#7d0a0a', accent: '#d99b1e', bg: '#ffffff' },
    { id: 'modern_band', label: t(lang, 'মডার্ন ব্যান্ড', 'Modern Band'), primary: '#0f2a5c', accent: '#0284c7', bg: '#f8fafc' },
    { id: 'minimal_edge', label: t(lang, 'মিনিমাল এজ', 'Minimal Edge'), primary: '#065f46', accent: '#10b981', bg: '#ffffff' },
    { id: 'royal_crest', label: t(lang, 'রয়্যাল ক্রেস্ট', 'Royal Crest'), primary: '#0d3440', accent: '#c87e34', bg: '#fbfaf6' },
  ];

  const orientations: Array<{ id: IdCardOrientation; label: string }> = [
    { id: 'vertical', label: t(lang, 'লম্বা (Vertical)', 'Vertical') },
    { id: 'horizontal', label: t(lang, 'আড়াআড়ি (Horizontal)', 'Horizontal') },
  ];

  const shapes: Array<{ id: IdCardPhotoShape; label: string }> = [
    { id: 'rectangle', label: t(lang, 'চতুর্ভুজ', 'Rectangle') },
    { id: 'rounded', label: t(lang, 'রাউন্ডেড', 'Rounded') },
    { id: 'circle', label: t(lang, 'গোল', 'Circle') },
  ];

  return (
    <CustomizerShell
      title={t(lang, 'আইডি কার্ড ডিজাইন কাস্টমাইজার', 'ID Card Design Customizer')}
      subtitle={t(lang, 'প্রতিটি স্কুল আলাদা টেমপ্লেট, রঙ, ভার্টিক্যাল/হরিজন্টাল সাইজ ও ফিল্ড সাজিয়ে নিতে পারবে।', 'Design vertical or horizontal student ID cards with custom theme colors and fields.')}
      lang={lang}
      saving={saving}
      statusMsg={statusMsg}
      onSave={onSave}
      onReset={onReset}
      onClose={onClose}
    >
      <div className="space-y-1.5">
        <label className="text-[11px] font-semibold text-slate-700">
          {t(lang, 'আইডি কার্ড টেমপ্লেট', 'ID Card Template')}
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {templates.map((tpl) => {
            const active = value.template === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    template: tpl.id,
                    primary_color: tpl.primary,
                    accent_color: tpl.accent,
                    bg_color: tpl.bg,
                  })
                }
                className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                  active ? 'border-slate-900 bg-slate-50 shadow-sm' : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div
                  className="h-10 rounded-md overflow-hidden border border-slate-200 mb-2 flex flex-col justify-between"
                  style={{ backgroundColor: tpl.bg }}
                >
                  <div className="h-4" style={{ backgroundColor: tpl.primary }} />
                  <div className="h-1.5" style={{ backgroundColor: tpl.accent }} />
                </div>
                <p className="text-[11px] font-bold text-slate-800">{tpl.label}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ColorRow
          label={t(lang, 'মূল রঙ (Header/Footer)', 'Primary Color')}
          value={value.primary_color}
          swatches={DESIGN_COLOR_SWATCHES}
          onChange={(hex) => onChange({ ...value, primary_color: hex })}
        />
        <ColorRow
          label={t(lang, 'অ্যাকসেন্ট রঙ (Badge/Curve)', 'Accent Color')}
          value={value.accent_color}
          swatches={ACCENT_COLOR_SWATCHES}
          onChange={(hex) => onChange({ ...value, accent_color: hex })}
        />
        <ColorRow
          label={t(lang, 'কার্ড ব্যাকগ্রাউন্ড', 'Card Background')}
          value={value.bg_color}
          swatches={PAPER_BG_SWATCHES}
          onChange={(hex) => onChange({ ...value, bg_color: hex })}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'কার্ড ওরিয়েন্টেশন', 'Card Orientation')}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {orientations.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onChange({ ...value, orientation: o.id })}
                className={`px-3 py-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                  value.orientation === o.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'ছবির ফ্রেম শেপ', 'Photo Frame Shape')}
          </label>
          <div className="flex flex-wrap gap-1.5">
            {shapes.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onChange({ ...value, photo_shape: s.id })}
                className={`px-3 py-1.5 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                  value.photo_shape === s.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'ব্যাজ টেক্সট', 'Badge Text')}
          </label>
          <input
            type="text"
            value={value.badge_label}
            onChange={(e) => onChange({ ...value, badge_label: e.target.value })}
            placeholder="IDENTITY CARD"
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <ToggleChip label={t(lang, 'QR কোড', 'QR Code')} checked={value.show_qr} onChange={(v) => onChange({ ...value, show_qr: v })} />
        <ToggleChip label={t(lang, 'ব্লাড গ্রুপ', 'Blood Group')} checked={value.show_blood_group} onChange={(v) => onChange({ ...value, show_blood_group: v })} />
        <ToggleChip label={t(lang, 'জন্ম তারিখ', 'DOB')} checked={value.show_dob} onChange={(v) => onChange({ ...value, show_dob: v })} />
        <ToggleChip label={t(lang, 'পিতার নাম', 'Father Name')} checked={value.show_father} onChange={(v) => onChange({ ...value, show_father: v })} />
        <ToggleChip label={t(lang, 'ঠিকানা', 'Address')} checked={value.show_address} onChange={(v) => onChange({ ...value, show_address: v })} />
        <ToggleChip label={t(lang, 'ওয়াটারমার্ক', 'Watermark')} checked={value.show_watermark} onChange={(v) => onChange({ ...value, show_watermark: v })} />
        <ToggleChip label={t(lang, 'স্বাক্ষর', 'Signature')} checked={value.show_signature} onChange={(v) => onChange({ ...value, show_signature: v })} />
      </div>
    </CustomizerShell>
  );
}

export function AdmitCardDesignPanel({
  value,
  lang,
  saving,
  statusMsg,
  onChange,
  onSave,
  onReset,
  onClose,
}: {
  value: AdmitCardDesignConfig;
  lang: Language;
  saving: boolean;
  statusMsg: { type: 'success' | 'error'; text: string } | null;
  onChange: (next: AdmitCardDesignConfig) => void;
  onSave: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const templates: Array<{
    id: AdmitCardTemplate;
    label: string;
    primary: string;
    accent: string;
    bg: string;
  }> = [
    { id: 'braided_gold', label: t(lang, 'ব্রেইডেড গোল্ড', 'Braided Gold'), primary: '#0d3440', accent: '#c87e34', bg: '#fbfaf6' },
    { id: 'classic_double', label: t(lang, 'ক্লাসিক ডাবল', 'Classic Double'), primary: '#0f2a5c', accent: '#94a3b8', bg: '#ffffff' },
    { id: 'modern_stripe', label: t(lang, 'মডার্ন স্ট্রাইপ', 'Modern Stripe'), primary: '#065f46', accent: '#10b981', bg: '#f0fdf4' },
    { id: 'minimal_clean', label: t(lang, 'মিনিমাল ক্লিন', 'Minimal Clean'), primary: '#1e293b', accent: '#64748b', bg: '#ffffff' },
  ];

  const formats: Array<{ id: AdmitCardFormat; label: string }> = [
    { id: 'admit_two_up', label: t(lang, '২-আপ A4 (Landscape)', '2-Up Landscape') },
    { id: 'admit_card', label: t(lang, 'পূর্ণ A4 অ্যাডমিট', 'Full A4 Sheet') },
    { id: 'hall_ticket', label: t(lang, 'হল টিকিট (QR)', 'Hall Ticket') },
  ];

  return (
    <CustomizerShell
      title={t(lang, 'অ্যাডমিট কার্ড ডিজাইন কাস্টমাইজার', 'Admit Card Design Customizer')}
      subtitle={t(lang, 'প্রতিটি স্কুল নিজের অ্যাডমিট কার্ড ও হল টিকিটের ডিজাইন, রঙ ও শিরোনাম আলাদাভাবে সেভ করতে পারবে।', 'Customize Admit Card and Hall Ticket appearance exclusively for this school.')}
      lang={lang}
      saving={saving}
      statusMsg={statusMsg}
      onSave={onSave}
      onReset={onReset}
      onClose={onClose}
    >
      <div className="space-y-1.5">
        <label className="text-[11px] font-semibold text-slate-700">
          {t(lang, 'অ্যাডমিট কার্ড টেমপ্লেট', 'Admit Card Template')}
        </label>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {templates.map((tpl) => {
            const active = value.template === tpl.id;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    template: tpl.id,
                    primary_color: tpl.primary,
                    accent_color: tpl.accent,
                    bg_color: tpl.bg,
                  })
                }
                className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                  active ? 'border-slate-900 bg-slate-50 shadow-sm' : 'border-slate-200 hover:border-slate-400'
                }`}
              >
                <div
                  className="h-10 rounded-md border-2 mb-2 flex items-center justify-center"
                  style={{ backgroundColor: tpl.bg, borderColor: tpl.accent }}
                >
                  <div className="w-3/4 h-2.5 rounded-sm" style={{ backgroundColor: tpl.primary }} />
                </div>
                <p className="text-[11px] font-bold text-slate-800">{tpl.label}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <ColorRow
          label={t(lang, 'মূল রঙ (Header/Table)', 'Primary Color')}
          value={value.primary_color}
          swatches={DESIGN_COLOR_SWATCHES}
          onChange={(hex) => onChange({ ...value, primary_color: hex })}
        />
        <ColorRow
          label={t(lang, 'অ্যাকসেন্ট রঙ (Border/Highlight)', 'Accent Color')}
          value={value.accent_color}
          swatches={ACCENT_COLOR_SWATCHES}
          onChange={(hex) => onChange({ ...value, accent_color: hex })}
        />
        <ColorRow
          label={t(lang, 'পেপার ব্যাকগ্রাউন্ড', 'Paper Background')}
          value={value.bg_color}
          swatches={PAPER_BG_SWATCHES}
          onChange={(hex) => onChange({ ...value, bg_color: hex })}
        />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'ডিফল্ট ফরম্যাট', 'Default Format')}
          </label>
          <select
            value={value.default_format}
            onChange={(e) => onChange({ ...value, default_format: e.target.value as AdmitCardFormat })}
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          >
            {formats.map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'কার্ড হেডিং টেক্সট', 'Card Heading Label')}
          </label>
          <input
            type="text"
            value={value.heading_label}
            onChange={(e) => onChange({ ...value, heading_label: e.target.value })}
            placeholder="Admit Card"
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-semibold text-slate-700">
            {t(lang, 'সময়সূচী শিরোনাম', 'Timetable Heading')}
          </label>
          <input
            type="text"
            value={value.timetable_label}
            onChange={(e) => onChange({ ...value, timetable_label: e.target.value })}
            placeholder="পরীক্ষার সময়সূচী"
            className="w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <ToggleChip label={t(lang, 'স্কুল লোগো', 'Show Logo')} checked={value.show_logo} onChange={(v) => onChange({ ...value, show_logo: v })} />
        <ToggleChip label={t(lang, 'ছাত্রের ছবি (A4)', 'Student Photo (A4)')} checked={value.show_photo} onChange={(v) => onChange({ ...value, show_photo: v })} />
        <ToggleChip label={t(lang, 'QR কোড', 'QR Code')} checked={value.show_qr} onChange={(v) => onChange({ ...value, show_qr: v })} />
        <ToggleChip label={t(lang, 'ওয়াটারমার্ক', 'Watermark')} checked={value.show_watermark} onChange={(v) => onChange({ ...value, show_watermark: v })} />
        <ToggleChip label={t(lang, 'ফলাফল তারিখ', 'Result Date')} checked={value.show_result_date} onChange={(v) => onChange({ ...value, show_result_date: v })} />
      </div>
    </CustomizerShell>
  );
}
