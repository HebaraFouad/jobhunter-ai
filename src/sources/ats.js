// Official public job board APIs published by Greenhouse, Lever and Ashby for building
// career pages. They need no key and are free. Only boards configured by the user are read,
// and every offer links back to its original posting.
import { contractFromText, htmlToText } from '../text.js';

const TIMEOUT = 30_000;
const DESCRIPTION_MAX = 6000;

async function getJson(url) {
  const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'JobHunterAI/1.0 (personal job search)' }, signal: AbortSignal.timeout(TIMEOUT) });
  if (res.status === 404) throw new Error(`job board introuvable (404) : vérifiez l’identifiant`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

const iso = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// Accepts a bare slug or a pasted board URL.
export function boardSlug(input, provider) {
  const s = String(input || '').trim();
  const patterns = {
    greenhouse: /(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/(?:embed\/job_board\?for=)?([\w-]+)/i,
    lever: /jobs\.(?:eu\.)?lever\.co\/([\w.-]+)/i,
    ashby: /jobs\.ashbyhq\.com\/([\w.%-]+)/i,
  };
  const m = s.match(patterns[provider]);
  return (m ? m[1] : s).replace(/\/$/, '');
}

export async function fetchGreenhouse(board) {
  const slug = boardSlug(board, 'greenhouse');
  const data = await getJson(`https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`);
  return (data.jobs || []).map((j) => {
    const meta = Object.fromEntries((j.metadata || []).map((m) => [String(m.name || '').toLowerCase(), Array.isArray(m.value) ? m.value.join(', ') : m.value]));
    const typeHint = [meta['employment type'], meta['time type'], meta['contract type'], j.title].filter(Boolean).join(' ');
    const description = htmlToText(j.content).slice(0, DESCRIPTION_MAX);
    return {
      source: 'greenhouse', sourceLabel: 'Greenhouse', board: slug, sourceId: String(j.id),
      title: j.title, company: j.company_name || slug,
      location: j.location?.name || (j.offices || []).map((o) => o.location || o.name).join(' ; '),
      contract: contractFromText(typeHint), contractText: meta['employment type'] || meta['time type'] || '',
      workplace: /remote|t[ée]l[ée]travail/i.test(`${j.location?.name} ${(j.offices || []).map((o) => o.name).join(' ')}`) ? 'remote' : '',
      salaryText: '', salaryMin: null, salaryMax: null, salaryCurrency: '', salaryPeriod: '',
      description, language: j.language || '',
      publishedAt: iso(j.first_published), updatedAt: iso(j.updated_at),
      url: j.absolute_url, applyUrl: j.absolute_url,
    };
  });
}

export async function fetchLever(board) {
  const slug = boardSlug(board, 'lever');
  const host = /jobs\.eu\.lever\.co/i.test(String(board)) ? 'api.eu.lever.co' : 'api.lever.co';
  const data = await getJson(`https://${host}/v0/postings/${encodeURIComponent(slug)}?mode=json`);
  if (!Array.isArray(data)) throw new Error('réponse Lever inattendue');
  return data.map((j) => {
    const c = j.categories || {};
    const sr = j.salaryRange;
    const lists = (j.lists || []).map((l) => `${l.text}\n${htmlToText(l.content)}`).join('\n');
    return {
      source: 'lever', sourceLabel: 'Lever', board: slug, sourceId: String(j.id),
      title: j.text, company: slug,
      location: (c.allLocations?.length ? c.allLocations : [c.location]).filter(Boolean).join(' ; '),
      country: j.country || '',
      contract: contractFromText(`${c.commitment || ''} ${j.text}`), contractText: c.commitment || '',
      workplace: { remote: 'remote', hybrid: 'hybrid', 'on-site': 'onsite', onsite: 'onsite' }[String(j.workplaceType || '').toLowerCase()] || '',
      salaryText: '', salaryMin: sr?.min ?? null, salaryMax: sr?.max ?? null, salaryCurrency: sr?.currency || '', salaryPeriod: sr?.interval || '',
      description: [j.descriptionPlain, lists, j.additionalPlain].filter(Boolean).join('\n').slice(0, DESCRIPTION_MAX),
      language: '',
      publishedAt: iso(j.createdAt), updatedAt: null,
      url: j.hostedUrl, applyUrl: j.applyUrl || j.hostedUrl,
    };
  });
}

export async function fetchAshby(board) {
  const slug = boardSlug(board, 'ashby');
  const data = await getJson(`https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}?includeCompensation=true`);
  return (data.jobs || []).filter((j) => j.isListed !== false).map((j) => {
    const addr = j.address?.postalAddress || {};
    const tiers = j.compensation?.summaryComponents || [];
    const salary = tiers.find((t) => String(t.compensationType).toLowerCase() === 'salary');
    return {
      source: 'ashby', sourceLabel: 'Ashby', board: slug, sourceId: String(j.id),
      title: j.title, company: slug,
      location: [j.location, ...(j.secondaryLocations || []).map((l) => l.location)].filter(Boolean).join(' ; '),
      country: addr.addressCountry || '',
      contract: contractFromText(`${j.employmentType || ''} ${j.title}`), contractText: j.employmentType || '',
      workplace: j.isRemote ? 'remote' : { hybrid: 'hybrid', onsite: 'onsite', remote: 'remote' }[String(j.workplaceType || '').toLowerCase()] || '',
      salaryText: j.compensation?.compensationTierSummary || '',
      salaryMin: salary?.minValue ?? null, salaryMax: salary?.maxValue ?? null, salaryCurrency: salary?.currencyCode || '', salaryPeriod: salary?.interval || '',
      description: String(j.descriptionPlain || htmlToText(j.descriptionHtml)).slice(0, DESCRIPTION_MAX),
      language: '',
      publishedAt: iso(j.publishedAt), updatedAt: null,
      url: j.jobUrl, applyUrl: j.applyUrl || j.jobUrl,
    };
  });
}

export const atsFetchers = { greenhouse: fetchGreenhouse, lever: fetchLever, ashby: fetchAshby };
