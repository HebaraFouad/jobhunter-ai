const APIFY_ACTOR = process.env.APIFY_ATS_ACTOR_ID || 'nichedata-lab/ats-jobs';
const cache = new Map();
const stopWords = new Set('je cherche recherche trouver emploi poste travail job un une des de du la le les en au aux a autour pres pour avec dans comme qui et ou suis disponible rapidement experience secteur cdi cdd mis stage alternance interim contrat'.split(' '));
const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function queryKeywords(description) {
  const words = normalize(description).match(/[a-z0-9]+/g) || [];
  return [...new Set(words.filter((word) => word.length > 2 && !stopWords.has(word)))].slice(0, 6);
}

function mapJob(job, index) {
  const locations = Array.isArray(job.locations) ? job.locations.join(', ') : String(job.location || '');
  const applyUrl = job.applyUrl || job.jobUrl || job.hostedUrl || '';
  return {
    id: `apify-${job.provider || 'ats'}-${job.jobId || index}`,
    title: job.title || 'Offre d’emploi',
    company: job.companyName || job.company || job.companySlug || 'Entreprise',
    location: locations || 'Lieu à préciser sur l’annonce',
    contract: job.employmentType || 'À vérifier sur l’annonce',
    salary: job.salaryMin != null || job.salaryMax != null
      ? `${job.salaryMin ?? '?'}–${job.salaryMax ?? '?'} ${job.salaryCurrency || ''}`.trim()
      : 'Rémunération non précisée',
    description: job.description || '',
    date: job.postedAt || job.updatedAt || new Date().toISOString(),
    url: applyUrl,
    source: job.provider === 'greenhouse' ? 'Greenhouse' : job.provider === 'lever' ? 'Lever' : 'ATS public',
    demo: false,
    score: 75,
  };
}

export async function searchApifyATS({ description, city = '' }) {
  const token = process.env.APIFY_API_TOKEN;
  if (!token) return null;
  const companies = String(process.env.APIFY_ATS_COMPANIES || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20);
  if (!companies.length) throw new Error('Ajoutez des URL ou identifiants de job boards dans APIFY_ATS_COMPANIES pour activer la recherche Apify.');

  const keywords = queryKeywords(description);
  if (!keywords.length) return [];
  const key = JSON.stringify({ companies, keywords, city: normalize(city) });
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.jobs;

  const response = await fetch(`https://api.apify.com/v2/acts/${APIFY_ACTOR.replace('/', '~')}/run-sync-get-dataset-items?timeout=120`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ companies, provider: 'auto', keywords, location: city || undefined, workplace: 'any', maxItems: 50 }),
    signal: AbortSignal.timeout(125_000),
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(`Apify (${response.status})${detail ? ` : ${detail.slice(0, 240)}` : ''}`);
  }
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error('Réponse Apify inattendue : le jeu de résultats n’est pas une liste.');
  const jobs = rows.map(mapJob).filter((job) => job.url && (!city || normalize(job.location).includes(normalize(city))));
  cache.set(key, { jobs, until: Date.now() + 3 * 60_000 });
  return jobs;
}

export function apifyIsConfigured() {
  return Boolean(process.env.APIFY_API_TOKEN && String(process.env.APIFY_ATS_COMPANIES || '').trim());
}
