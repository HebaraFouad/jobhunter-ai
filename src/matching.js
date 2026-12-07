// Scores an offer against the saved criteria. Every point comes with a readable reason;
// hard mismatches ("blockers") hide the offer from the matches list.
import { candidateCities, distanceKm, geocodeCommune, parseLocation } from './geo.js';
import { normalize, tokens } from './text.js';

const DAY = 86_400_000;
const has = (text, phrase) => ` ${tokens(text).join(' ')} `.includes(` ${tokens(phrase).join(' ')} `);
const allTokens = (text, phrase) => { const set = new Set(tokens(text)); const t = tokens(phrase); return t.length > 0 && t.every((w) => set.has(w)); };

function yearly(amount, period) {
  if (amount == null) return null;
  const p = normalize(period);
  if (/hour|heure/.test(p)) return amount * 1607;
  if (/month|mois/.test(p)) return amount * 12;
  if (/day|jour/.test(p)) return amount * 218;
  return amount;
}

function parseFrenchSalary(text) {
  // "Annuel de 38000.0 Euros à 42000.0 Euros", "Mensuel de 1900.00 Euros sur 12 mois"
  const t = normalize(text);
  const nums = (t.match(/\d[\d\s.]*\d|\d/g) || []).map((n) => Number(n.replace(/\s/g, ''))).filter((n) => n > 5);
  if (!nums.length) return null;
  const max = Math.max(...nums.slice(0, 2));
  return yearly(max, /mensuel|mois/.test(t) ? 'month' : /horaire|heure/.test(t) ? 'hour' : 'year');
}

async function locationCheck(job, c) {
  const loc = parseLocation(job.location, job.country);
  if (loc.foreignOnly && !(loc.isRemote && loc.emea && c.includeRemoteFrance)) return { blocker: `Poste situé hors de France (${job.location})` };
  if (c.radiusKm === 'national' || !c.city) {
    if (!loc.france && !loc.isRemote && !job.lat) return { penalty: 8, warning: `Localisation à vérifier : « ${job.location || 'non précisée'} »` };
    return { points: 15, reason: c.radiusKm === 'national' ? 'Toute la France' : 'Pas de ville définie' };
  }
  if (loc.isRemote && (loc.france || loc.emea) && c.includeRemoteFrance) return { points: 13, reason: 'Télétravail possible depuis la France' };
  const home = await geocodeCommune(c.city);
  if (!home) return { penalty: 5, warning: `Ville de recherche « ${c.city} » introuvable` };
  let best = null;
  if (job.lat != null && job.lon != null) best = distanceKm(home, { lat: job.lat, lon: job.lon });
  else if (loc.france || job.country === 'FR') {
    for (const city of candidateCities(job.location)) {
      const g = await geocodeCommune(city);
      if (g) { const d = distanceKm(home, g); best = best == null ? d : Math.min(best, d); }
    }
  }
  if (best == null) return { penalty: 8, warning: `Distance inconnue : « ${job.location || 'lieu non précisé'} »` };
  const km = Math.round(best);
  if (km > Number(c.radiusKm)) return { blocker: `À ${km} km de ${c.city} (rayon ${c.radiusKm} km)`, distanceKm: km };
  return { points: 15, reason: `À ${km} km de ${c.city}`, distanceKm: km };
}

export async function scoreJob(job, c, now = Date.now()) {
  const reasons = [], warnings = [], blockers = [];
  let score = 0;

  // 1. Keywords (55 points)
  const keywords = (c.keywords || []).filter(Boolean);
  if (!keywords.length) { score += 25; warnings.push('Aucun mot-clé défini dans vos critères'); }
  else {
    let best = 0, hit = '';
    for (const kw of keywords) {
      const v = has(job.title, kw) ? 1 : allTokens(job.title, kw) ? 0.85 : has(job.description, kw) ? 0.5 : allTokens(job.description, kw) ? 0.3 : 0;
      if (v > best) { best = v; hit = kw; }
    }
    if (!best) blockers.push('Aucun de vos mots-clés');
    else { score += Math.round(best * 55); reasons.push(best >= 0.85 ? `Intitulé : « ${hit} »` : `Description : « ${hit} »`); }
  }
  const excluded = (c.excludedKeywords || []).find((kw) => kw && has(job.title, kw));
  if (excluded) blockers.push(`Mot exclu dans l’intitulé : « ${excluded} »`);

  // 2. Location (15 points)
  const loc = await locationCheck(job, c);
  if (loc.blocker) blockers.push(loc.blocker);
  if (loc.points) { score += loc.points; reasons.push(loc.reason); }
  if (loc.penalty) { score -= loc.penalty; warnings.push(loc.warning); }

  // 3. Contract (10 points)
  if ((c.contracts || []).length) {
    if (!job.contract) warnings.push('Type de contrat non indiqué par la source');
    else if (c.contracts.includes(job.contract)) { score += 10; reasons.push(`Contrat ${job.contract}`); }
    else blockers.push(`Contrat ${job.contract} non recherché`);
  } else score += 5;

  // 4. Recency (15 points)
  const date = Date.parse(job.publishedAt || '');
  if (Number.isNaN(date)) warnings.push('Date de publication non fournie par la source');
  else {
    const age = Math.max(0, (now - date) / DAY);
    if (c.maxAgeDays && age > c.maxAgeDays) blockers.push(`Publiée il y a ${Math.round(age)} jours`);
    score += Math.round(15 * Math.max(0, 1 - age / Math.max(7, c.maxAgeDays || 30)));
  }

  // 5. Preferences (5 points, plus penalties)
  let prefs = 5;
  if (c.remote !== 'any' && job.workplace && job.workplace !== c.remote) { prefs -= 5; warnings.push(`Mode de travail : ${job.workplace}`); }
  if (c.salaryMinYearly) {
    const max = job.salaryMax != null ? yearly(job.salaryMax, job.salaryPeriod) : parseFrenchSalary(job.salaryText);
    if (max != null && max < c.salaryMinYearly) blockers.push(`Salaire max ≈ ${Math.round(max)} €/an`);
    else if (max == null) warnings.push('Salaire non communiqué');
    else reasons.push('Salaire compatible');
  }
  const title = normalize(job.title);
  const seniorTitle = /\b(senior|sr|lead|principal|staff|head|director|directeur|directrice|manager|vp)\b/.test(title);
  const juniorTitle = /\b(junior|jr|stagiaire|stage|intern|internship|alternance|apprenti|graduate|debutant)\b/.test(title);
  if (c.experience === 'junior' && seniorTitle) { prefs -= 15; warnings.push('Poste plutôt senior'); }
  if (c.experience === 'senior' && juniorTitle) { prefs -= 15; warnings.push('Poste plutôt junior'); }
  if (c.experience === 'confirme' && juniorTitle) { prefs -= 8; warnings.push('Poste plutôt junior'); }
  if (job.language && (c.languages || []).length && !c.languages.includes(job.language)) { prefs -= 10; warnings.push(`Annonce en ${job.language}`); }
  score += prefs;

  score = Math.max(0, Math.min(100, score));
  return { score, matches: !blockers.length && score >= (c.minScore ?? 0), reasons, warnings, blockers, distanceKm: loc.distanceKm ?? null };
}
