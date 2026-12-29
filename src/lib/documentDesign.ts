import type {
  AdmitCardDesignConfig,
  AdmitCardFormat,
  AdmitCardTemplate,
  DocumentDesignConfig,
  IdCardDesignConfig,
  IdCardOrientation,
  IdCardPhotoShape,
  IdCardTemplate,
  MarksheetBorderStyle,
  MarksheetDesignConfig,
  MarksheetTemplate,
} from '../types';

export const DEFAULT_MARKSHEET_DESIGN: MarksheetDesignConfig = {
  template: 'royal_gold',
  primary_color: '#7d4a1c',
  accent_color: '#d99b1e',
  bg_color: '#fbfaf6',
  border_style: 'braided',
  custom_title: '',
  show_photo: true,
  show_watermark: false,
  show_grading_scale: true,
  grading_scale_note:
    'Grading Scale: AA (90–100%) · A+ (80–89%) · A (60–79%) · B+ (45–59%) · B (35–44%) · C (25–34%) · D (<25% Fail)',
  sig_left_label: 'Class Teacher',
  sig_center_label: 'Controller of Exams',
  sig_right_label: 'Headmaster',
};

export const DEFAULT_ID_CARD_DESIGN: IdCardDesignConfig = {
  template: 'curved_wave',
  orientation: 'vertical',
  primary_color: '#7d0a0a',
  accent_color: '#d99b1e',
  bg_color: '#ffffff',
  photo_shape: 'rectangle',
  badge_label: 'IDENTITY CARD',
  show_qr: true,
  show_blood_group: true,
  show_dob: true,
  show_father: true,
  show_address: true,
  show_watermark: true,
  show_signature: true,
};

export const DEFAULT_ADMIT_CARD_DESIGN: AdmitCardDesignConfig = {
  template: 'braided_gold',
  default_format: 'admit_two_up',
  primary_color: '#0d3440',
  accent_color: '#c87e34',
  bg_color: '#fbfaf6',
  heading_label: 'Admit Card',
  timetable_label: 'পরীক্ষার সময়সূচী',
  show_logo: true,
  show_photo: true,
  show_qr: true,
  show_watermark: true,
  show_result_date: true,
};

export const DEFAULT_DOCUMENT_DESIGN: DocumentDesignConfig = {
  marksheet: DEFAULT_MARKSHEET_DESIGN,
  id_card: DEFAULT_ID_CARD_DESIGN,
  admit_card: DEFAULT_ADMIT_CARD_DESIGN,
};

export const DESIGN_COLOR_SWATCHES = [
  { name: 'Maroon', hex: '#7d0a0a' },
  { name: 'Deep Teal', hex: '#0d3440' },
  { name: 'Royal Navy', hex: '#0f2a5c' },
  { name: 'Emerald', hex: '#065f46' },
  { name: 'Bronze', hex: '#7d4a1c' },
  { name: 'Indigo', hex: '#3730a3' },
  { name: 'Crimson', hex: '#9f1239' },
  { name: 'Slate', hex: '#1e293b' },
];

export const ACCENT_COLOR_SWATCHES = [
  { name: 'Gold', hex: '#d99b1e' },
  { name: 'Amber', hex: '#c87e34' },
  { name: 'Yellow', hex: '#facc15' },
  { name: 'Sky', hex: '#0284c7' },
  { name: 'Mint', hex: '#10b981' },
  { name: 'Rose', hex: '#e11d48' },
  { name: 'Silver', hex: '#94a3b8' },
  { name: 'Copper', hex: '#b45309' },
];

export const PAPER_BG_SWATCHES = [
  { name: 'Pure White', hex: '#ffffff' },
  { name: 'Warm Cream', hex: '#fbfaf6' },
  { name: 'Soft Slate', hex: '#f8fafc' },
  { name: 'Pale Mint', hex: '#f0fdf4' },
  { name: 'Soft Ivory', hex: '#fffbeb' },
  { name: 'Soft Sky', hex: '#f0f9ff' },
];

const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function sanitizeHexColor(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  return HEX_RE.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

export function hexToRgba(hex: string, alpha: number): string {
  const safe = sanitizeHexColor(hex, '#1e293b');
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function lightenHex(hex: string, amount = 0.85): string {
  const safe = sanitizeHexColor(hex, '#e9c896');
  const r = parseInt(safe.slice(1, 3), 16);
  const g = parseInt(safe.slice(3, 5), 16);
  const b = parseInt(safe.slice(5, 7), 16);
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(mix(r))}${toHex(mix(g))}${toHex(mix(b))}`;
}

export function normalizeMarksheetDesign(raw?: Partial<MarksheetDesignConfig> | null): MarksheetDesignConfig {
  const templates: MarksheetTemplate[] = ['royal_gold', 'modern_clean', 'emerald_academic', 'classic_double'];
  const borders: MarksheetBorderStyle[] = ['braided', 'double', 'solid', 'minimal'];
  return {
    template: templates.includes(raw?.template as MarksheetTemplate)
      ? (raw!.template as MarksheetTemplate)
      : DEFAULT_MARKSHEET_DESIGN.template,
    primary_color: sanitizeHexColor(raw?.primary_color, DEFAULT_MARKSHEET_DESIGN.primary_color),
    accent_color: sanitizeHexColor(raw?.accent_color, DEFAULT_MARKSHEET_DESIGN.accent_color),
    bg_color: sanitizeHexColor(raw?.bg_color, DEFAULT_MARKSHEET_DESIGN.bg_color),
    border_style: borders.includes(raw?.border_style as MarksheetBorderStyle)
      ? (raw!.border_style as MarksheetBorderStyle)
      : DEFAULT_MARKSHEET_DESIGN.border_style,
    custom_title: typeof raw?.custom_title === 'string' ? raw.custom_title.slice(0, 120) : '',
    show_photo: typeof raw?.show_photo === 'boolean' ? raw.show_photo : DEFAULT_MARKSHEET_DESIGN.show_photo,
    show_watermark:
      typeof raw?.show_watermark === 'boolean' ? raw.show_watermark : DEFAULT_MARKSHEET_DESIGN.show_watermark,
    show_grading_scale:
      typeof raw?.show_grading_scale === 'boolean'
        ? raw.show_grading_scale
        : DEFAULT_MARKSHEET_DESIGN.show_grading_scale,
    grading_scale_note:
      typeof raw?.grading_scale_note === 'string'
        ? raw.grading_scale_note.slice(0, 320)
        : DEFAULT_MARKSHEET_DESIGN.grading_scale_note,
    sig_left_label:
      typeof raw?.sig_left_label === 'string' && raw.sig_left_label.trim()
        ? raw.sig_left_label.trim().slice(0, 50)
        : DEFAULT_MARKSHEET_DESIGN.sig_left_label,
    sig_center_label:
      typeof raw?.sig_center_label === 'string' && raw.sig_center_label.trim()
        ? raw.sig_center_label.trim().slice(0, 50)
        : DEFAULT_MARKSHEET_DESIGN.sig_center_label,
    sig_right_label:
      typeof raw?.sig_right_label === 'string' && raw.sig_right_label.trim()
        ? raw.sig_right_label.trim().slice(0, 50)
        : DEFAULT_MARKSHEET_DESIGN.sig_right_label,
  };
}

export function normalizeIdCardDesign(raw?: Partial<IdCardDesignConfig> | null): IdCardDesignConfig {
  const templates: IdCardTemplate[] = ['curved_wave', 'modern_band', 'minimal_edge', 'royal_crest'];
  const orientations: IdCardOrientation[] = ['vertical', 'horizontal'];
  const shapes: IdCardPhotoShape[] = ['rectangle', 'rounded', 'circle'];
  return {
    template: templates.includes(raw?.template as IdCardTemplate)
      ? (raw!.template as IdCardTemplate)
      : DEFAULT_ID_CARD_DESIGN.template,
    orientation: orientations.includes(raw?.orientation as IdCardOrientation)
      ? (raw!.orientation as IdCardOrientation)
      : DEFAULT_ID_CARD_DESIGN.orientation,
    primary_color: sanitizeHexColor(raw?.primary_color, DEFAULT_ID_CARD_DESIGN.primary_color),
    accent_color: sanitizeHexColor(raw?.accent_color, DEFAULT_ID_CARD_DESIGN.accent_color),
    bg_color: sanitizeHexColor(raw?.bg_color, DEFAULT_ID_CARD_DESIGN.bg_color),
    photo_shape: shapes.includes(raw?.photo_shape as IdCardPhotoShape)
      ? (raw!.photo_shape as IdCardPhotoShape)
      : DEFAULT_ID_CARD_DESIGN.photo_shape,
    badge_label:
      typeof raw?.badge_label === 'string' && raw.badge_label.trim()
        ? raw.badge_label.trim().slice(0, 40)
        : DEFAULT_ID_CARD_DESIGN.badge_label,
    show_qr: typeof raw?.show_qr === 'boolean' ? raw.show_qr : DEFAULT_ID_CARD_DESIGN.show_qr,
    show_blood_group:
      typeof raw?.show_blood_group === 'boolean' ? raw.show_blood_group : DEFAULT_ID_CARD_DESIGN.show_blood_group,
    show_dob: typeof raw?.show_dob === 'boolean' ? raw.show_dob : DEFAULT_ID_CARD_DESIGN.show_dob,
    show_father: typeof raw?.show_father === 'boolean' ? raw.show_father : DEFAULT_ID_CARD_DESIGN.show_father,
    show_address: typeof raw?.show_address === 'boolean' ? raw.show_address : DEFAULT_ID_CARD_DESIGN.show_address,
    show_watermark:
      typeof raw?.show_watermark === 'boolean' ? raw.show_watermark : DEFAULT_ID_CARD_DESIGN.show_watermark,
    show_signature:
      typeof raw?.show_signature === 'boolean' ? raw.show_signature : DEFAULT_ID_CARD_DESIGN.show_signature,
  };
}

export function normalizeAdmitCardDesign(raw?: Partial<AdmitCardDesignConfig> | null): AdmitCardDesignConfig {
  const templates: AdmitCardTemplate[] = ['braided_gold', 'classic_double', 'modern_stripe', 'minimal_clean'];
  const formats: AdmitCardFormat[] = ['admit_two_up', 'admit_card', 'hall_ticket'];
  return {
    template: templates.includes(raw?.template as AdmitCardTemplate)
      ? (raw!.template as AdmitCardTemplate)
      : DEFAULT_ADMIT_CARD_DESIGN.template,
    default_format: formats.includes(raw?.default_format as AdmitCardFormat)
      ? (raw!.default_format as AdmitCardFormat)
      : DEFAULT_ADMIT_CARD_DESIGN.default_format,
    primary_color: sanitizeHexColor(raw?.primary_color, DEFAULT_ADMIT_CARD_DESIGN.primary_color),
    accent_color: sanitizeHexColor(raw?.accent_color, DEFAULT_ADMIT_CARD_DESIGN.accent_color),
    bg_color: sanitizeHexColor(raw?.bg_color, DEFAULT_ADMIT_CARD_DESIGN.bg_color),
    heading_label:
      typeof raw?.heading_label === 'string' && raw.heading_label.trim()
        ? raw.heading_label.trim().slice(0, 50)
        : DEFAULT_ADMIT_CARD_DESIGN.heading_label,
    timetable_label:
      typeof raw?.timetable_label === 'string' && raw.timetable_label.trim()
        ? raw.timetable_label.trim().slice(0, 60)
        : DEFAULT_ADMIT_CARD_DESIGN.timetable_label,
    show_logo: typeof raw?.show_logo === 'boolean' ? raw.show_logo : DEFAULT_ADMIT_CARD_DESIGN.show_logo,
    show_photo: typeof raw?.show_photo === 'boolean' ? raw.show_photo : DEFAULT_ADMIT_CARD_DESIGN.show_photo,
    show_qr: typeof raw?.show_qr === 'boolean' ? raw.show_qr : DEFAULT_ADMIT_CARD_DESIGN.show_qr,
    show_watermark:
      typeof raw?.show_watermark === 'boolean' ? raw.show_watermark : DEFAULT_ADMIT_CARD_DESIGN.show_watermark,
    show_result_date:
      typeof raw?.show_result_date === 'boolean' ? raw.show_result_date : DEFAULT_ADMIT_CARD_DESIGN.show_result_date,
  };
}

export function normalizeDocumentDesign(raw?: Partial<DocumentDesignConfig> | null): DocumentDesignConfig {
  return {
    marksheet: normalizeMarksheetDesign(raw?.marksheet),
    id_card: normalizeIdCardDesign(raw?.id_card),
    admit_card: normalizeAdmitCardDesign(raw?.admit_card),
  };
}
