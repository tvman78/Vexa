// Finds a photo for catalog models that have none (fetch-catalog.mjs only reads the Wikidata image property).
// Sources, best first: the lead image of the model's own Wikipedia article in any of several languages,
// then the model's own Commons category, then a Commons search for "brand model".
// Results go to scripts/photos-extra.json ({qid: [file, source]}), which patch-catalog.mjs applies.
// Picks from Commons search are less certain; review them on a contact sheet before release.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'src', 'data', 'catalog.json'), 'utf8'));
const outPath = path.join(root, 'scripts', 'photos-extra.json');
const UA = 'VexaDataBuilder/1.0 (open-source vehicle reference app)';
const LANGS = ['en', 'de', 'fr', 'it', 'es', 'ja', 'ru', 'pl', 'cs', 'nl', 'sv', 'pt', 'hu', 'zh', 'tr'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const qid = (u) => u.split('/').pop();
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

async function getJson(url, opts = {}) {
  for (let a = 0; a < 6; a++) {
    try {
      const res = await fetch(url, { ...opts, headers: { 'User-Agent': UA, ...(opts.headers || {}) }, signal: AbortSignal.timeout(30000) });
      if (res.ok) return await res.json();
      if (res.status !== 429 && res.status < 500) return null;
      await sleep(Math.min(30000, Math.max(3000, Number(res.headers.get('retry-after')) * 1000 || 4000) * (a + 1)));
    } catch { await sleep(3000 * (a + 1)); }
  }
  return null;
}
const sparql = async (q) => (await getJson('https://query.wikidata.org/sparql', { method: 'POST', headers: { Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ query: q }) }))?.results?.bindings || [];
const api = async (host, params) => { await sleep(2500); return getJson(`https://${host}/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', ...params })}`); };

// Photos only: no drawings, logos, maps, interiors, engines or detail shots.
const NOT_PHOTO = /\.(svg|gif|tiff?|pdf|djvu|webm|ogv)$|logo|emblem|badge|wordmark|\bmaps?\b|diagram|drawing|schema|sketch|blueprint|patent|advert|poster|brochure|stamp|interior|innenraum|dashboard|cockpit|\bengine|moteur|motore\b|motorraum|\bwheels?\b|\brims?\b|detail|tail ?light|headlight|\bseats\b|\bicon\b|\bflag\b|coat of arms|mascot|ornament|\btoy\b|model car|diecast|die-cast|scale model|\blego\b|modellauto|miniature/i;
const isPhoto = (f) => f && !NOT_PHOTO.test(f);

const rows = [];
for (const kind of ['car', 'moto']) for (const r of catalog[kind].rows) if (!r[5] && /^Q\d+$/.test(r[0])) rows.push({ kind, q: r[0], name: r[1], brand: catalog[kind].brands[r[2]][0] });
console.log('models without a photo:', rows.length);
const byQ = new Map(rows.map((r) => [r.q, r]));
const found = fs.existsSync(outPath) ? JSON.parse(fs.readFileSync(outPath, 'utf8')) : {};
const save = () => fs.writeFileSync(outPath, JSON.stringify(Object.fromEntries(Object.entries(found).sort()), null, 0));

// 1) Sitelinks and Commons categories.
const links = new Map(); const cats = new Map();
for (const part of chunks(rows.map((r) => r.q), 250)) {
  const vals = part.map((q) => 'wd:' + q).join(' ');
  const sites = LANGS.map((l) => `<https://${l}.wikipedia.org/>`).join(' ');
  for (const r of await sparql(`SELECT ?m ?site ?t WHERE { VALUES ?m { ${vals} } VALUES ?site { ${sites} } ?a schema:about ?m ; schema:isPartOf ?site ; schema:name ?t }`)) {
    const q = qid(r.m.value), lang = r.site.value.match(/\/\/(\w+)\./)[1];
    if (!links.has(q)) links.set(q, {});
    links.get(q)[lang] = r.t.value;
  }
  for (const r of await sparql(`SELECT ?m ?c WHERE { VALUES ?m { ${vals} } ?m wdt:P373 ?c }`)) cats.set(qid(r.m.value), r.c.value);
  await sleep(800);
}
console.log('with articles', links.size, 'with Commons category', cats.size);

// 2) Lead images of the model's own articles (redirects are not followed, so a link to a general page gives nothing).
for (const lang of LANGS) {
  const items = rows.filter((r) => !found[r.q] && links.get(r.q)?.[lang]);
  for (const part of chunks(items, 50)) {
    const d = await api(`${lang}.wikipedia.org`, { action: 'query', prop: 'pageimages', piprop: 'name', titles: part.map((r) => links.get(r.q)[lang]).join('|') });
    if (!d?.query) continue;
    const norm = new Map((d.query.normalized || []).map((n) => [n.to, n.from]));
    for (const p of d.query.pages || []) {
      const title = norm.get(p.title) || p.title;
      const r = part.find((x) => links.get(x.q)[lang] === title);
      if (r && !found[r.q] && isPhoto(p.pageimage)) found[r.q] = [p.pageimage.replace(/_/g, ' '), `lead:${lang}`];
    }
    await sleep(250);
  }
  save();
  console.log(`after ${lang}:`, Object.keys(found).length);
}

// 3) The model's own Commons category, then 4) Commons search. Both checked against the model name.
const tokensOf = (r) => {
  const brandWords = new Set(fold(r.brand).split(/[^a-z0-9]+/));
  return fold(r.name).split(/[^a-z0-9]+/).filter((w) => w.length >= 2 && !brandWords.has(w));
};
let n = 0;
for (const r of rows) {
  if (found[r.q]) continue;
  const cat = cats.get(r.q);
  if (cat) {
    const d = await api('commons.wikimedia.org', { action: 'query', generator: 'categorymembers', gcmtitle: 'Category:' + cat, gcmtype: 'file', gcmlimit: '50', prop: 'imageinfo', iiprop: 'size|mime' });
    const files = (d?.query?.pages || []).filter((p) => p.imageinfo?.[0]?.mime === 'image/jpeg' && p.imageinfo[0].width >= 800 && isPhoto(p.title));
    // Prefer three-quarter or side views named as such, else the first photo.
    const pick = files.find((p) => /front|side|3\/4|three|seitenansicht|frontansicht|vorne|avant|profile/i.test(p.title) && !/rear|heck|arrière/i.test(p.title)) || files[0];
    if (pick) found[r.q] = [pick.title.replace(/^File:/, ''), 'category'];
  }
  if (!found[r.q]) {
    const tokens = tokensOf(r);
    const d = await api('commons.wikimedia.org', { action: 'query', list: 'search', srnamespace: '6', srlimit: '15', srsearch: `"${r.brand}" "${r.name}" filetype:bitmap` });
    const hit = (d?.query?.search || []).find((s) => {
      const t = fold(s.title);
      return isPhoto(s.title) && /\.jpe?g$/i.test(s.title) && t.includes(fold(r.brand).split(/[^a-z0-9]+/)[0]) && tokens.length && tokens.every((w) => new RegExp(`(^|[^a-z0-9])${w}([^a-z0-9]|$)`).test(t));
    });
    if (hit) found[r.q] = [hit.title.replace(/^File:/, ''), 'search'];
  }
  if (++n % 50 === 0) { save(); console.log('category/search', n, 'found', Object.keys(found).length); }
  await sleep(200);
}
save();
const bySrc = Object.values(found).reduce((a, [, s]) => ({ ...a, [s.split(':')[0]]: (a[s.split(':')[0]] || 0) + 1 }), {});
console.log('DONE', Object.keys(found).length, 'of', rows.length, JSON.stringify(bySrc));
