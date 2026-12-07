// Official Adzuna job search API (free key from developer.adzuna.com). Descriptions are
// excerpts; the link goes through Adzuna to the original posting.
import { contractFromText, htmlToText } from '../text.js';

const CONTRACTS = { permanent: 'CDI', contract: 'CDD' };

export async function fetchAdzuna(criteria, { appId, appKey }) {
  const keywords = (criteria.keywords || []).slice(0, 5);
  if (!keywords.length) throw new Error('ajoutez au moins un métier ou mot-clé dans vos critères');
  const out = [];
  for (const what of keywords) {
    const url = new URL('https://api.adzuna.com/v1/api/jobs/fr/search/1');
    const params = { app_id: appId, app_key: appKey, what, results_per_page: '50', max_days_old: String(criteria.maxAgeDays || 30), sort_by: 'date' };
    if (criteria.radiusKm !== 'national' && criteria.city) { params.where = criteria.city; params.distance = String(criteria.radiusKm); }
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30_000) });
    if (res.status === 401 || res.status === 403) throw new Error('clé Adzuna refusée');
    if (res.status === 429) throw new Error('limite d’appels Adzuna atteinte : réduisez la fréquence');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    for (const j of (await res.json()).results || []) {
      const title = htmlToText(j.title);
      out.push({
        source: 'adzuna', sourceLabel: 'Adzuna', board: '', sourceId: String(j.id),
        title, company: j.company?.display_name || 'Entreprise non communiquée',
        location: j.location?.display_name || 'France', country: 'FR', lat: j.latitude ?? null, lon: j.longitude ?? null,
        contract: contractFromText(title) || CONTRACTS[j.contract_type] || '', contractText: '', workplace: '',
        salaryText: '', salaryMin: j.salary_min ?? null, salaryMax: j.salary_max ?? null, salaryCurrency: 'EUR', salaryPeriod: 'year',
        description: htmlToText(j.description), language: 'fr',
        publishedAt: j.created || null, updatedAt: null, url: j.redirect_url, applyUrl: j.redirect_url,
      });
    }
  }
  return out;
}
