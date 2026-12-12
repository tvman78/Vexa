// Adds logos picked by hand (scripts/logo-picks.json) and brand-name aliases (scripts/logo-aliases.json)
// to public/logos and src/data/logos.json. fetch-logos.mjs only reads the Wikidata logo property; these
// picks come from Commons categories, Wikipedia articles and Commons search, each checked on a contact sheet.
// Logos drawn in white on a transparent background get a dark backdrop, because the app's logo tile is white.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'logos');
const manifestPath = path.join(root, 'src', 'data', 'logos.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const picks = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'logo-picks.json'), 'utf8'));
const aliases = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'logo-aliases.json'), 'utf8'));
const UA = 'VexaLogoBuilder/1.0 (open-source vehicle reference app)';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const slug = (s) => fold(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'brand';

async function get(url, binary) {
  for (let a = 0; a < 12; a++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30000) });
      if (res.ok) return binary ? Buffer.from(await res.arrayBuffer()) : res.json();
      if (res.status !== 429 && res.status < 500) throw Object.assign(new Error(`HTTP ${res.status}`), { fatal: true });
      await sleep(Math.max(3000, Number(res.headers.get('retry-after')) * 1000 || 0) * (a + 1));
    } catch (e) { if (e.fatal) throw e; await sleep(3000 * (a + 1)); }
  }
  throw new Error('too many retries');
}

// Share of visible pixels that are near white, ignoring transparent ones.
async function lightShare(buf) {
  const { data } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let n = 0, light = 0, clear = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) { clear++; continue; }
    n++;
    if ((0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255 > 0.85) light++;
  }
  return { light: n ? light / n : 1, transparent: clear / (data.length / 4) };
}

// 1) Hand-picked Commons files.
const todo = Object.entries(picks).filter(([name, p]) => p.file && (!manifest[fold(name)] || manifest[fold(name)].title !== p.file));
for (let i = 0; i < todo.length; i += 40) {
  const batch = todo.slice(i, i + 40);
  const data = await get(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ format: 'json', formatversion: '2', action: 'query', titles: batch.map(([, p]) => `File:${p.file}`).join('|'), prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '320' })}`);
  const norm = new Map((data.query.normalized || []).map((n) => [n.to, n.from]));
  const byTitle = new Map(data.query.pages.map((p) => [norm.get(p.title) || p.title, p.imageinfo?.[0]]));
  for (const [name, p] of batch) {
    const info = byTitle.get(`File:${p.file}`);
    if (!info) { console.log('MISSING FILE', name, p.file); continue; }
    // Files smaller than the requested width have no thumbnail; use the original for those.
    const url = (info.thumburl?.includes('/thumb/') ? info.thumburl.replace('//upload.wikimedia.org/', '//thumb.wikimedia.org/') : info.url).replace(/\?utm_source=.*$/, '');
    const raw = await get(url, true);
    let img = sharp(raw, { animated: false });
    if (p.crop) { // [left, top, width, height] as fractions of the image, for files that show more than the logo
      const { width, height } = await sharp(raw).metadata();
      const [l, t, w, h] = p.crop;
      img = sharp(await img.extract({ left: Math.round(l * width), top: Math.round(t * height), width: Math.round(w * width), height: Math.round(h * height) }).png().toBuffer());
    }
    let buf = await img.trim({ threshold: 4 }).resize({ width: 160, height: 160, fit: 'inside' }).png().toBuffer();
    const { light, transparent } = await lightShare(buf);
    if (p.dark || (transparent > 0.2 && light > 0.8)) {
      const meta = await sharp(buf).metadata();
      const pad = 14;
      buf = await sharp({ create: { width: meta.width + pad * 2, height: meta.height + pad * 2, channels: 4, background: '#1d1f24' } }).composite([{ input: buf, left: pad, top: pad }]).png().toBuffer();
    }
    const file = `${slug(name)}.webp`;
    await sharp(buf).webp({ quality: 86, alphaQuality: 90 }).toFile(path.join(outDir, file));
    manifest[fold(name)] = { file, title: p.file, url: info.descriptionurl, license: info.extmetadata?.LicenseShortName?.value || '' };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
    console.log('added', name);
    await sleep(1200);
  }
}

// 2) Aliases: the same brand under another name uses the existing logo.
for (const [name, key] of Object.entries(aliases.same)) {
  if (!manifest[key]) throw new Error(`alias target missing: ${name} -> ${key}`);
  if (!picks[name]?.file) manifest[fold(name)] = { ...manifest[key] };
}
for (const [name, key] of Object.entries(aliases.fallback)) {
  if (!manifest[key]) throw new Error(`fallback target missing: ${name} -> ${key}`);
  if (!manifest[fold(name)]) manifest[fold(name)] = { ...manifest[key] };
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest));
console.log('DONE logos', Object.keys(manifest).length);
