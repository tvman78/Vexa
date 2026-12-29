import React, { useMemo, useRef, useState } from 'react';
import { useI18n } from './context.js';
import { commonsThumb, useCatalog } from './Catalog.jsx';
import { ArtPanel } from './Visual.jsx';
import { readAiKey } from './aiKey.js';

// Lens: finds motorcycles in the catalog from a free-text query (brand, model, engine size, year), tolerating typos.
const fold = (s = '') => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').toLowerCase();
// "CBR600RR" also yields "cbr", "600" and "rr", so "cbr 600" finds it.
const tokens = (s) => {
  const words = fold(s).split(/[^a-z0-9]+/).filter(Boolean);
  // No regex lookbehind here: iOS Safari before 16.4 cannot parse it and the whole app would fail to load.
  const parts = words.flatMap((w) => w.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').split(' '));
  return [...new Set([...words, ...parts])];
};
function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
function tokenScore(q, hay) {
  let best = 0;
  for (const h of hay) {
    if (h === q) return 3;
    if (h.startsWith(q) && q.length >= 2) best = Math.max(best, 2);
    else if (q.length >= 3 && h.includes(q)) best = Math.max(best, 1.5);
    else if (q.length >= 4 && !/\d/.test(q)) {
      const max = q.length >= 7 ? 2 : 1;
      if (distance(q, h, max) <= max) best = Math.max(best, 1.2);
    }
  }
  return best;
}

export function searchLens(catalog, query) {
  const parts = tokens(query.replace(/(\d)\s*cc\b/gi, '$1'));
  if (!parts.length) return { exact: false, hits: [] };
  const years = parts.filter((p) => /^(18[89]\d|19\d\d|20[0-3]\d)$/.test(p)).map(Number);
  const words = parts.filter((p) => !years.includes(Number(p)) && !['motorcycle', 'motorbike', 'bike', 'motor', 'motosiklet', 'cc'].includes(p));
  const { brands, rows } = catalog.moto;
  const brandTokens = brands.map((b) => tokens(b[0]));
  const scored = [];
  for (const r of rows) {
    const hay = [...new Set([...brandTokens[r[2]], ...tokens(r[1])])];
    let score = 0, matched = 0;
    for (const w of words) { const s = tokenScore(w, hay); if (s) { score += s; matched++; } }
    let yearOk = true;
    if (years.length) {
      yearOk = !!r[3] && years.some((y) => y >= r[3] - 1 && y <= (r[4] || r[3] + 12) + 1);
      if (yearOk) { score += 2; matched++; }
    }
    if (!score) continue;
    const want = words.length + (years.length ? 1 : 0);
    scored.push({ row: r, brand: brands[r[2]][0], score: score + (r[5] ? 0.1 : 0), exact: matched === want, matched });
  }
  scored.sort((a, b) => b.exact - a.exact || b.score - a.score || (a.row[3] || 9999) - (b.row[3] || 9999));
  const exact = scored.length > 0 && scored[0].exact;
  return { exact, hits: (exact ? scored.filter((s) => s.exact) : scored).slice(0, 36) };
}

function LensPhoto({ file }) {
  const [failed, setFailed] = useState(false);
  return <span className="model-photo">{file && !failed ? <img src={commonsThumb(file, 330)} alt="" loading="lazy" onError={() => setFailed(true)} /> : <ArtPanel kind="moto" />}</span>;
}

const HINTS = ['honda cbr 600', 'ducati 916', 'kawasaki z1000', 'yamaha 1985', 'harley sportster', 'vespa'];

function Results({ result, openModel }) {
  const { t } = useI18n();
  if (!result) return null;
  if (!result.hits.length) return <p className="lens-status near">{t.lensNone}</p>;
  return (
    <>
      <p className={`lens-status ${result.exact ? 'exact' : 'near'}`}><b>{result.exact ? t.lensExact : t.lensNear}</b>{result.exact ? t.lensExactText : t.lensNearText}</p>
      <div className="lens-results">{result.hits.map(({ row, brand }) => (
        <button key={row[0]} type="button" className="lens-hit" onClick={() => openModel('moto', row[0])}>
          <LensPhoto file={row[5]} />
          <span><small>{brand}</small><b><bdi>{row[1]}</bdi></b><small>{row[3] ? `${row[3]}${row[4] ? ` – ${row[4]}` : ''}` : t.unknownYear}</small></span>
        </button>
      ))}</div>
    </>
  );
}

// Photo search: the photo is recognized by Claude, then the answer is looked up in the catalog with the text search.
function PhotoLens({ catalog, openModel, goSettings, setQuery }) {
  const { t, lang } = useI18n();
  const [state, setState] = useState({ step: 'idle' });
  const pickRef = useRef(null);
  const onFile = async (file) => {
    if (!file) return;
    if (!readAiKey()) { setState({ step: 'nokey' }); return; }
    // The AI library needs a newer browser engine than iOS 16.4 / old Android WebViews; fail with a message, not silently.
    let ai;
    try { ai = await import('./lensAi.js'); } catch { setState({ step: 'error', code: 'other' }); return; }
    let photo;
    try { photo = await ai.photoToJpeg(file); } catch { setState({ step: 'error', code: 'other' }); return; }
    setState({ step: 'busy', preview: photo.preview });
    const answer = await ai.identifyMotorcycle(photo.base64, lang);
    if (!answer.ok) { setState({ step: answer.error === 'nokey' ? 'nokey' : 'error', code: answer.error, preview: photo.preview }); return; }
    setState({ step: 'done', preview: photo.preview, id: answer.result });
  };
  const id = state.id;
  const found = id?.is_motorcycle && catalog ? searchLens(catalog, `${id.brand} ${id.model}`) : null;
  const years = id && id.year_from ? `${id.year_from}${id.year_to && id.year_to !== id.year_from ? ` – ${id.year_to}` : ''}` : '';
  return (
    <section className="lens-photo">
      <input ref={pickRef} type="file" accept="image/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="lens-photo-head">
        <button type="button" className="primary cta lens-shot" onClick={() => pickRef.current?.click()} disabled={state.step === 'busy'}>
          <span>{state.step === 'idle' || state.step === 'nokey' ? t.lensPhoto : t.lensOtherPhoto}</span>
          <span className="cta-ico"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.6" /></svg></span>
        </button>
        <p className="muted">{t.lensPhotoHint}</p>
      </div>
      {state.step === 'nokey' && <p className="lens-status near">{t.lensNeedKey} <button type="button" className="ghost" onClick={goSettings}>{t.lensOpenSettings}</button></p>}
      {state.preview && (
        <div className="lens-id">
          <img src={state.preview} alt="" />
          <div aria-live="polite">
            {state.step === 'busy' && <p className="lens-busy"><i />{t.lensAnalyzing}</p>}
            {state.step === 'error' && <p className="lens-err">{t[`lensErr_${state.code}`] || t.lensErr_other}</p>}
            {state.step === 'done' && !id.is_motorcycle && <p className="lens-err">{t.lensNotMoto}</p>}
            {state.step === 'done' && id.is_motorcycle && <>
              <small>{t.lensRecognized}</small>
              <h2><bdi>{id.brand} {id.model}</bdi></h2>
              <p className="lens-meta">{years && <span>{years}</span>}<b className={`conf ${id.confidence}`}>{t[`lensConf_${id.confidence}`]}</b></p>
              {id.note && <p className="muted">{id.note}</p>}
              {id.alternatives?.length > 0 && <div className="lens-hints"><span className="muted">{t.lensAlt}:</span>{id.alternatives.slice(0, 3).map((a) => <button key={`${a.brand} ${a.model}`} type="button" onClick={() => setQuery(`${a.brand} ${a.model}`)}>{a.brand} {a.model}</button>)}</div>}
            </>}
          </div>
        </div>
      )}
      {found && <Results result={found} openModel={openModel} />}
    </section>
  );
}

export function Lens({ openModel, goSettings }) {
  const { t } = useI18n();
  const catalog = useCatalog();
  const [q, setQ] = useState('');
  const result = useMemo(() => (catalog && q.trim().length >= 2 ? searchLens(catalog, q) : null), [catalog, q]);
  return (
    <div className="page">
      <h1>{t.lens}</h1>
      <PhotoLens catalog={catalog} openModel={openModel} goSettings={goSettings} setQuery={setQ} />
      <p className="muted">{t.lensIntro}</p>
      <label className="lens-box">
        <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.4" cy="10.4" r="6.4" /><path d="m15.2 15.2 5.2 5.2" /></svg>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.lensPlaceholder} aria-label={t.lens} />
      </label>
      <div className="lens-hints"><span className="muted">{t.lensTry}:</span>{HINTS.map((h) => <button key={h} type="button" onClick={() => setQ(h)}>{h}</button>)}</div>
      <Results result={result} openModel={openModel} />
    </div>
  );
}