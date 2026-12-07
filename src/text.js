// Small text helpers shared by sources and matching.
export const normalize = (value) => String(value || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const tokens = (value) => normalize(value).match(/[a-z0-9+#]+/g) || [];

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };
export function htmlToText(html) {
  let s = String(html || '');
  // Greenhouse returns escaped HTML: decode once, strip tags, then decode again.
  s = s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => entities[e]);
  s = s.replace(/<\s*(br|\/p|\/li|\/div|\/h\d)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ');
  s = s.replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e) => entities[e]).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
  return s.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

export function fingerprint(job) {
  // Cross-source duplicate key: same title, company and first location segment.
  const city = normalize(String(job.location || '').split(/[,;/(-]/)[0]).trim();
  return [job.title, job.company].map((v) => tokens(v).join(' ')).concat(city).join('|');
}

export function contractFromText(text) {
  const t = normalize(text);
  if (/alternan|apprenti|work.?study|contrat pro/.test(t)) return 'alternance';
  if (/\bstage\b|stagiaire|intern(ship)?\b/.test(t)) return 'stage';
  if (/interim|\bmis\b|temporary agency/.test(t)) return 'MIS';
  if (/\bcdd\b|fixed.?term|temporary|contract(or)?\b|duree determinee/.test(t)) return 'CDD';
  if (/freelance|independant/.test(t)) return 'freelance';
  // "Full time" says nothing about the contract type, so it is deliberately not mapped to CDI.
  if (/\bcdi\b|permanent|duree indeterminee/.test(t)) return 'CDI';
  return '';
}
