// Location helpers: French commune geocoding through the official geo.api.gouv.fr API,
// cached in data/geocache.json, plus a light parser for free-text ATS locations.
import { getGeoCache, saveGeoCache } from './store.js';
import { normalize } from './text.js';

const FRANCE_HINTS = /\bfrance\b|\bfr\b|ile[- ]de[- ]france|paris|lyon|marseille|toulouse|lille|bordeaux|nantes|nice|strasbourg|montpellier|rennes|grenoble|sophia|la defense|aix[- ]en[- ]provence/;
const REMOTE = /remote|teletravail|full[- ]?remote|work from home|a distance|distanciel/;
const FOREIGN = /\b(united states|usa|\bus\b|uk|united kingdom|london|germany|berlin|munich|spain|madrid|barcelona|italy|milan|netherlands|amsterdam|belgium|brussels|portugal|lisbon|ireland|dublin|switzerland|zurich|geneva|canada|toronto|new york|san francisco|brazil|sao paulo|india|singapore|australia|japan|tokyo|poland|warsaw|sweden|stockholm|denmark|copenhagen|austria|vienna|israel|tel aviv|mexico|argentina|colombia|morocco|tunisia|romania|czech|prague|greece|athens)\b/;

export function parseLocation(location, country = '') {
  const text = normalize(location);
  const isRemote = REMOTE.test(text);
  const c = normalize(country);
  const france = c ? (c === 'fr' || c === 'france') : FRANCE_HINTS.test(text);
  const foreignOnly = !france && FOREIGN.test(text);
  const emea = /emea|europe|\beu\b/.test(text);
  return { isRemote, france, foreignOnly, emea };
}

const pending = new Map();
export async function geocodeCommune(name) {
  const key = normalize(name).trim();
  if (!key) return null;
  const cache = await getGeoCache();
  if (key in cache) return cache[key];
  if (pending.has(key)) return pending.get(key);
  const job = (async () => {
    try {
      const u = new URL('https://geo.api.gouv.fr/communes');
      u.searchParams.set('nom', name); u.searchParams.set('fields', 'centre,nom,codeDepartement'); u.searchParams.set('boost', 'population'); u.searchParams.set('limit', '1');
      const res = await fetch(u, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) return null; // do not cache transient errors
      const hit = (await res.json())[0];
      // Only accept an exact commune name, so a foreign city never maps to a homonym.
      const exact = hit && normalize(hit.nom).replace(/[-']/g, ' ') === key.replace(/[-']/g, ' ');
      const value = exact && hit.centre ? { lat: hit.centre.coordinates[1], lon: hit.centre.coordinates[0], nom: hit.nom, dep: hit.codeDepartement } : null;
      cache[key] = value;
      await saveGeoCache(cache);
      return value;
    } catch { return null; } finally { pending.delete(key); }
  })();
  pending.set(key, job);
  return job;
}

// First city-looking segment of each location ("Paris, France ; Lyon" -> ["Paris", "Lyon"]).
export function candidateCities(location) {
  return String(location || '').split(/;| \/ |\|/).filter((part) => !FOREIGN.test(normalize(part))).map((part) => part.split(',')[0].replace(/\(.*?\)|remote|hybrid|hybride|télétravail|teletravail|france/gi, '').replace(/^\s*\d{2,3}\s*-\s*/, '').trim()).filter((s) => s.length > 1).slice(0, 4);
}

export function distanceKm(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
