import { School } from 'lucide-react';
import type { SchoolSettings } from '../types';

interface SchoolHeaderBlockProps {
  settings: SchoolSettings;
  documentTitle?: string;
  compact?: boolean;
  primaryColor?: string;
  accentColor?: string;
  showLogo?: boolean;
}

export default function SchoolHeaderBlock({
  settings,
  documentTitle,
  compact = false,
  primaryColor,
  accentColor,
  showLogo = true,
}: SchoolHeaderBlockProps) {
  const mainColor = primaryColor || '#0f172a';
  const badgeBg = primaryColor || '#0f172a';
  const dividerColor = accentColor || primaryColor || '#0f172a';

  return (
    <div
      className={`border-b-2 ${compact ? 'pb-3 mb-4' : 'pb-4 mb-5'}`}
      style={{ borderColor: dividerColor }}
    >
      <div className="flex items-center gap-4">
        {showLogo && (
          <div
            className={`${
              compact ? 'w-14 h-14' : 'w-20 h-20'
            } shrink-0 rounded-lg border border-slate-200 bg-white flex items-center justify-center overflow-hidden p-1`}
          >
            {settings.logo_url ? (
              <img
                src={settings.logo_url}
                alt={settings.school_name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            ) : (
              <School className="w-8 h-8" style={{ color: mainColor }} />
            )}
          </div>
        )}

        <div className="flex-1 text-center">
          <h1
            className={`${
              compact ? 'text-lg' : 'text-2xl'
            } font-bold tracking-tight leading-tight`}
            style={{ color: mainColor }}
          >
            {settings.school_name}
          </h1>
          {settings.address?.trim() && (
            <p className="text-xs text-slate-700 mt-1">{settings.address}</p>
          )}
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 text-xs text-slate-600 mt-1 tabular-nums">
            {[
              settings.registration_no?.trim() ? (
                <span key="reg" className="font-mono font-semibold text-slate-800">
                  Reg. No.: {settings.registration_no.trim()}
                </span>
              ) : null,
              settings.phone?.trim() ? <span key="ph">Ph: {settings.phone.trim()}</span> : null,
              settings.email?.trim() ? <span key="em">Email: {settings.email.trim()}</span> : null,
              settings.academic_session?.trim() ? (
                <span key="ses">Session: {settings.academic_session.trim()}</span>
              ) : null,
            ]
              .filter(Boolean)
              .flatMap((node, idx, arr) =>
                idx < arr.length - 1 ? [node, <span key={`sep-${idx}`} aria-hidden="true">·</span>] : [node]
              )}
          </div>
        </div>

        {showLogo && (
          <div className={`${compact ? 'w-14' : 'w-20'} shrink-0 hidden sm:block`} aria-hidden="true" />
        )}
      </div>

      {documentTitle && (
        <div className="mt-3 pt-2 border-t border-slate-200 text-center">
          <span
            className="inline-block px-4 py-1 text-white text-xs font-semibold tracking-wide rounded"
            style={{ backgroundColor: badgeBg }}
          >
            {documentTitle}
          </span>
        </div>
      )}
    </div>
  );
}
