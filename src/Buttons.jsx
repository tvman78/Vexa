import React from 'react';
import { useI18n } from './context.js';

// Arrow drawn as SVG so it stays sharp at any size; points right, mirrored by CSS for back buttons and RTL.
export function ArrowIcon({ className = '' }) {
  return (
    <svg className={`arrow-ico ${className}`} viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
      <path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Pill-shaped glass back button used on every detail page.
export function BackButton({ onClick }) {
  const { t } = useI18n();
  return (
    <button type="button" className="back-btn" onClick={onClick}>
      <span className="back-ico"><ArrowIcon /></span>
      <span>{t.back}</span>
    </button>
  );
}
