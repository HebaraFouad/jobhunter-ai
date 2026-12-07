// Fetches every enabled source, stores offers with first/last seen dates, removes duplicates,
// flags new offers, scores them against the criteria and keeps a sync log.
import { atsFetchers, boardSlug } from './sources/ats.js';
import { fetchFranceTravail } from './sources/franceTravail.js';
import { fetchAdzuna } from './sources/adzuna.js';
import { secrets } from './vault.js';
import { apifyIsConfigured, searchApifyATS } from './apify.js';
import { scoreJob } from './matching.js';
import { autoApply } from './applications.js';
import { currentUser, getJobs, getSettings, getSyncLog, saveJobs, saveSyncLog } from './store.js';
import { contractFromText, fingerprint } from './text.js';

const KEEP_CLOSED_DAYS = 60;
const running = new Map(); // one sync at a time per account

export const jobKey = (j) => [j.source, j.board, j.sourceId].filter(Boolean).join(':');
const prettyName = (slug) => String(slug).replace(/[-_.]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

function sourceTasks(settings, keys) {
  const tasks = [];
  for (const provider of ['greenhouse', 'lever', 'ashby']) {
    const cfg = settings.sources[provider];
    if (!cfg?.enabled) continue;
    for (const board of cfg.boards || []) {
      const id = boardSlug(board.id, provider);
      tasks.push({
        name: `${provider}:${id}`, label: `${{ greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }[provider]} · ${board.name || id}`,
        fullList: true, // the board API returns every open posting, so absence means closed
        run: async () => (await atsFetchers[provider](board.id)).map((j) => ({ ...j, company: board.name || (provider === 'greenhouse' ? j.company : prettyName(id)) })),
      });
    }
  }
  if (settings.sources.franceTravail?.enabled && keys.franceTravail.clientId && keys.franceTravail.clientSecret) {
    tasks.push({ name: 'franceTravail', label: 'France Travail', fullList: false, run: () => fetchFranceTravail(settings.criteria, keys.franceTravail) });
  }
  if (settings.sources.adzuna?.enabled && keys.adzuna.appId && keys.adzuna.appKey) {
    tasks.push({ name: 'adzuna', label: 'Adzuna', fullList: false, run: () => fetchAdzuna(settings.criteria, keys.adzuna) });
  }
  if (settings.sources.apify?.enabled && apifyIsConfigured()) {
    tasks.push({
      name: 'apify', label: 'Apify · acteur ATS (payant à l’usage)', fullList: false,
      run: async () => (await searchApifyATS({ description: settings.criteria.keywords.join(' '), city: settings.criteria.radiusKm === 'national' ? '' : settings.criteria.city }) || []).map((j) => ({
        source: 'apify', sourceLabel: `Apify · ${j.source}`, board: '', sourceId: j.id, title: j.title, company: j.company, location: j.location,
        contract: contractFromText(j.contract), contractText: j.contract, workplace: '', salaryText: j.salary, salaryMin: null, salaryMax: null,
        description: j.description, language: '', publishedAt: j.date || null, updatedAt: null, url: j.url, applyUrl: j.url,
      })),
    });
  }
  return tasks;
}

export const syncStatus = () => ({ running: running.has(currentUser()) });

export async function runSync(trigger = 'manuel') {
  const user = currentUser();
  if (running.has(user)) return running.get(user);
  const job = (async () => {
    const settings = await getSettings();
    const jobs = await getJobs();
    const now = new Date().toISOString();
    const byFingerprint = new Map(Object.values(jobs).filter((j) => !j.duplicateOf).map((j) => [j.fingerprint, j.key]));
    const entry = { at: now, trigger, sources: [], totalNew: 0, finishedAt: null };
    const tasks = sourceTasks(settings, await secrets());

    for (const task of tasks) {
      const started = Date.now();
      const result = { name: task.name, label: task.label, ok: false, fetched: 0, new: 0, closed: 0, error: '', ms: 0 };
      try {
        const fetched = (await task.run()) || [];
        const firstTime = !Object.values(jobs).some((j) => j.task === task.name);
        const seen = new Set();
        for (const raw of fetched) {
          if (!raw.url || !raw.title) continue;
          const key = jobKey(raw);
          seen.add(key);
          const existing = jobs[key];
          if (existing) {
            Object.assign(existing, raw, { key, task: task.name, lastSeenAt: now, active: true, closedAt: null, fingerprint: existing.fingerprint });
            continue;
          }
          const fp = fingerprint(raw);
          const twin = byFingerprint.get(fp);
          jobs[key] = { ...raw, key, task: task.name, fingerprint: fp, firstSeenAt: now, lastSeenAt: now, active: true, closedAt: null, baseline: firstTime, seenByUser: firstTime, duplicateOf: twin && twin !== key ? twin : null };
          if (!twin) byFingerprint.set(fp, key);
          if (!firstTime && !jobs[key].duplicateOf) result.new += 1;
        }
        if (task.fullList) {
          for (const j of Object.values(jobs)) if (j.task === task.name && j.active && !seen.has(j.key)) { j.active = false; j.closedAt = now; result.closed += 1; }
        }
        result.fetched = fetched.length;
        result.ok = true;
        result.baseline = firstTime;
      } catch (error) {
        result.error = error.message || String(error);
      }
      result.ms = Date.now() - started;
      entry.sources.push(result);
      entry.totalNew += result.new;
    }

    // Prune long-closed offers.
    const limit = Date.now() - KEEP_CLOSED_DAYS * 86_400_000;
    for (const [key, j] of Object.entries(jobs)) if (!j.active && Date.parse(j.closedAt) < limit) delete jobs[key];

    await rescore(jobs, settings);
    await saveJobs(jobs);
    entry.auto = await autoApply();
    entry.finishedAt = new Date().toISOString();
    if (!tasks.length) entry.note = 'Aucune source configurée : ajoutez une clé Adzuna ou des pages carrières dans « Connexions ».';
    const log = await getSyncLog();
    log.unshift(entry);
    await saveSyncLog(log);
    return entry;
  })().finally(() => running.delete(user));
  running.set(user, job);
  return job;
}

export async function rescore(jobs, settings) {
  jobs = jobs || await getJobs();
  settings = settings || await getSettings();
  for (const j of Object.values(jobs)) j.match = await scoreJob(j, settings.criteria);
  return jobs;
}

export async function rescoreAndSave() {
  const jobs = await rescore();
  await saveJobs(jobs);
}
