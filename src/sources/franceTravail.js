// Official France Travail "Offres d'emploi v2" API. Requires an application with an active
// habilitation; access status is reported as-is in the sync log.
const tokens = new Map();
const TOKEN_URL = process.env.FRANCE_TRAVAIL_TOKEN_URL || 'https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=/partenaire';
const API_URL = process.env.FRANCE_TRAVAIL_API_URL || 'https://api.francetravail.io/partenaire/offresdemploi/v2';

async function accessToken({ clientId, clientSecret }) {
  const cached = tokens.get(clientId);
  if (cached && cached.until > Date.now()) return cached.value;
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: clientId, client_secret: clientSecret, scope: process.env.FRANCE_TRAVAIL_SCOPE || 'api_offresdemploiv2 o2dsoffre' }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`authentification refusée (${res.status}) : vérifiez que France Travail vous a accordé l’accès à l’API Offres d’emploi`);
  const data = await res.json();
  tokens.set(clientId, { value: data.access_token, until: Date.now() + Math.max(60, (data.expires_in || 600) - 60) * 1000 });
  return data.access_token;
}

export async function communeCode(place) {
  if (!place) return '';
  const u = new URL('https://geo.api.gouv.fr/communes');
  u.searchParams.set('nom', place); u.searchParams.set('fields', 'code'); u.searchParams.set('boost', 'population'); u.searchParams.set('limit', '1');
  try { const r = await fetch(u, { signal: AbortSignal.timeout(10_000) }); return r.ok ? (await r.json())[0]?.code || '' : ''; } catch { return ''; }
}

const contractCodes = { CDI: 'CDI', CDD: 'CDD', MIS: 'MIS', freelance: 'LIB' };

function mapOffer(o) {
  const salaryText = o.salaire?.libelle || o.salaire?.commentaire || '';
  return {
    source: 'franceTravail', sourceLabel: 'France Travail', board: '', sourceId: String(o.id),
    title: o.intitule || 'Offre d’emploi', company: o.entreprise?.nom || 'Entreprise non communiquée',
    location: o.lieuTravail?.libelle || 'France',
    lat: o.lieuTravail?.latitude ?? null, lon: o.lieuTravail?.longitude ?? null, country: 'FR',
    contract: { CDI: 'CDI', CDD: 'CDD', MIS: 'MIS', LIB: 'freelance' }[o.typeContrat] || (o.alternance ? 'alternance' : ''),
    contractText: [o.typeContratLibelle, o.dureeTravailLibelle].filter(Boolean).join(' · '),
    workplace: '', salaryText, salaryMin: null, salaryMax: null, salaryCurrency: 'EUR', salaryPeriod: '',
    experience: o.experienceLibelle || '',
    description: String(o.description || '').slice(0, 6000), language: 'fr',
    publishedAt: o.dateCreation || null, updatedAt: o.dateActualisation || null,
    url: o.origineOffre?.urlOrigine || `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
    applyUrl: o.contact?.urlPostulation || o.origineOffre?.urlOrigine || `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
    contactEmail: o.contact?.courriel && /@/.test(o.contact.courriel) ? o.contact.courriel : '',
  };
}

// One request per keyword (max 5) built from the saved criteria.
export async function fetchFranceTravail(criteria, credentials) {
  const bearer = await accessToken(credentials);
  const keywords = (criteria.keywords || []).slice(0, 5);
  if (!keywords.length) throw new Error('ajoutez au moins un métier ou mot-clé dans vos critères');
  const commune = criteria.radiusKm !== 'national' ? await communeCode(criteria.city) : '';
  const days = [1, 3, 7, 14, 31].find((d) => d >= (criteria.maxAgeDays || 31)) || 31;
  const types = (criteria.contracts || []).map((c) => contractCodes[c]).filter(Boolean);
  const out = [];
  for (const kw of keywords) {
    const url = new URL(`${API_URL}/offres/search`);
    url.searchParams.set('motsCles', kw);
    url.searchParams.set('range', '0-149');
    url.searchParams.set('publieeDepuis', String(days));
    url.searchParams.set('sort', '1');
    if (commune) { url.searchParams.set('commune', commune); url.searchParams.set('distance', String(criteria.radiusKm || 10)); }
    if (types.length) url.searchParams.set('typeContrat', types.join(','));
    const res = await fetch(url, { headers: { authorization: `Bearer ${bearer}`, accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (res.status === 204) continue;
    if (!res.ok) throw new Error(`API Offres d’emploi (${res.status})`);
    out.push(...((await res.json()).resultats || []).map(mapOffer));
  }
  return out;
}
