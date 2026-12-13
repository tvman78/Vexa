import React, { useEffect, useRef } from 'react';
import { useI18n } from './context.js';

// Side-view silhouettes used wherever a logo or photo is missing, instead of letter badges.
export function Silhouette({ kind = 'car' }) {
  if (kind === 'moto') {
    return (
      <svg viewBox="0 0 120 72" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="25" cy="52" r="14" /><circle cx="95" cy="52" r="14" />
        <path d="M25 52 44 38h20l10 6M95 52 84 22M78 19h10" />
        <path d="M30 31h20l4 5H34z" fill="currentColor" />
        <path d="M54 30c6-7 18-8 26-3l-3 8H56z" fill="currentColor" />
        <rect x="52" y="38" width="16" height="11" rx="3" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 120 60" aria-hidden="true" focusable="false" fill="currentColor">
      <path d="M6 40c0-6 2-10 8-12l14-3 13-11c4-3 8-4 13-4h22c6 0 10 2 14 6l9 9 11 2c5 1 8 5 8 10v5H6z" />
      <path d="M44 16h14v10H33zM62 16h14c3 0 5 1 7 3l6 7H62z" fill="var(--photo-bg)" opacity=".85" />
      <circle cx="31" cy="45" r="10" fill="var(--photo-bg)" stroke="currentColor" strokeWidth="5" />
      <circle cx="91" cy="45" r="10" fill="var(--photo-bg)" stroke="currentColor" strokeWidth="5" />
    </svg>
  );
}

// Large fallback panel (cards, galleries), with an optional message.
export function ArtPanel({ kind, message }) {
  return <span className="art"><Silhouette kind={kind} />{message && <span className="art-msg">{message}</span>}</span>;
}

export function ZoomIcon() {
  return <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></svg>;
}

// Full-screen photo viewer. Closes with Escape, the close button or a click outside the photo; arrow keys browse.
export function Lightbox({ photos, index, setIndex, onClose, title }) {
  const { t, lang } = useI18n();
  const closeRef = useRef(null);
  const photo = photos[index];
  const many = photos.length > 1;
  const step = (d) => setIndex((i) => (i + d + photos.length) % photos.length);
  useEffect(() => {
    const before = document.activeElement;
    closeRef.current?.focus();
    const rtl = lang === 'ar' ? -1 : 1;
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); }
      else if (many && e.key === 'ArrowRight') step(rtl);
      else if (many && e.key === 'ArrowLeft') step(-rtl);
      else if (e.key === 'Tab') {
        // Keep keyboard focus inside the viewer.
        const items = [...document.querySelectorAll('.lightbox button, .lightbox a')];
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, [photos.length]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!photo) return null;
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => { if (e.target === e.currentTarget || e.target.classList.contains('lb-stage')) onClose(); }}>
      <header>
        <b><bdi>{title}</bdi>{many && ` · ${index + 1}/${photos.length}`}</b>
        <button ref={closeRef} type="button" className="lb-btn" aria-label={t.close} onClick={onClose}>×</button>
      </header>
      <div className="lb-stage">
        <img src={photo.large || photo.src} alt={title} />
        {many && <>
          <button type="button" className="lb-btn lb-prev" aria-label={t.prevPhoto} onClick={() => step(-1)}><span className="flip">‹</span></button>
          <button type="button" className="lb-btn lb-next" aria-label={t.nextPhoto} onClick={() => step(1)}><span className="flip">›</span></button>
        </>}
      </div>
      <footer>{photo.url ? <a href={photo.url} target="_blank" rel="noreferrer">{t.photoBy}: <bdi>{photo.author || 'Wikimedia Commons'}</bdi>{photo.license && photo.license !== photo.author ? <> · <bdi>{photo.license}</bdi></> : null} · Wikimedia Commons</a> : null}</footer>
    </div>
  );
}

// Theme: stored on this device and applied to the <html> element.
export const THEMES = ['dark', 'light', 'carbon'];
export function readTheme() {
  try { const v = localStorage.getItem('vexa.theme'); return THEMES.includes(v) ? v : 'dark'; } catch { return 'dark'; }
}
export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem('vexa.theme', theme); } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#f2f3f6' : theme === 'carbon' ? '#060606' : '#0a0b10';
}
