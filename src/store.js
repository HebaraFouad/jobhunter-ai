// Persistent JSON storage for offers, settings, profile, applications and sync logs.
// Data lives in DATA_DIR (default ./data), which is excluded from git and Docker images.
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
export const dataDir = process.env.DATA_DIR || join(root, 'data');

const cache = new Map();
const queues = new Map();

// Every per-account file lives in data/users/<id>/. The current account is carried through
// async calls, so the rest of the code never has to pass it around.
const context = new AsyncLocalStorage();
export const withUser = (userId, fn) => context.run(userId, fn);
export const currentUser = () => context.getStore();
export function userDir() {
  const id = context.getStore();
  if (!/^[\w-]{36}$/.test(id || '')) throw new Error('Aucun compte actif.');
  return join(dataDir, 'users', id);
}
const GLOBAL_FILES = new Set(['users', 'sessions', 'geocache']);
const dirFor = (name) => (GLOBAL_FILES.has(name) ? dataDir : userDir());

export const defaultSettings = () => ({
  criteria: {
    keywords: [],          // job titles or skills; at least one must appear
    excludedKeywords: [],  // any match removes the offer
    city: '',
    radiusKm: 30,          // number, or 'national' for the whole of France
    includeRemoteFrance: true,
    contracts: [],         // CDI, CDD, MIS (intérim), alternance, stage, freelance
    salaryMinYearly: null, // gross yearly amount in EUR
    remote: 'any',         // any | remote | hybrid | onsite
    experience: 'any',     // any | junior | confirme | senior
    languages: ['fr', 'en'],
    maxAgeDays: 30,
    minScore: 50,
  },
  sources: {
    greenhouse: { enabled: true, boards: [] },
    lever: { enabled: true, boards: [] },
    ashby: { enabled: true, boards: [] },
    franceTravail: { enabled: true },
    adzuna: { enabled: true },
    apify: { enabled: false },
  },
  automation: { autoSend: false, enabledAt: null, minScore: 75, dailyLimit: 5 },
  schedule: { enabled: true, intervalMinutes: 180 },
});

async function load(name, fallback) {
  const file = join(dirFor(name), `${name}.json`);
  if (cache.has(file)) return cache.get(file);
  let value;
  try {
    value = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Fichier de données illisible : ${name}.json (${error.message})`);
    value = fallback();
  }
  if (!cache.has(file)) cache.set(file, value);
  return cache.get(file);
}

async function save(name, value) {
  const dir = dirFor(name);
  const file = join(dir, `${name}.json`);
  cache.set(file, value);
  // Serialize writes per file and write atomically through a temporary file.
  const previous = queues.get(file) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const tmp = `${file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(cache.get(file), null, 2), { mode: 0o600 });
    await rename(tmp, file);
  });
  queues.set(file, next);
  return next;
}

function mergeDefaults(base, value) {
  if (Array.isArray(base) || base === null || typeof base !== 'object') return value === undefined ? base : value;
  const out = { ...base };
  for (const [key, v] of Object.entries(value || {})) out[key] = key in base ? mergeDefaults(base[key], v) : v;
  return out;
}

export async function getSettings() {
  return mergeDefaults(defaultSettings(), await load('settings', defaultSettings));
}
export const saveSettings = (settings) => save('settings', settings);

export const getJobs = () => load('jobs', () => ({}));
export const saveJobs = (jobs) => save('jobs', jobs);

export const getSyncLog = () => load('sync-log', () => []);
export const saveSyncLog = (log) => save('sync-log', log.slice(0, 200));

export const getApplications = () => load('applications', () => []);
export const saveApplications = (apps) => save('applications', apps);

export const emptyProfile = () => ({
  firstName: '', lastName: '', email: '', phone: '', city: '',
  headline: '', summary: '', experience: '', education: '', skills: '',
  availability: '', workAuthorization: '', linkedinUrl: '', cvFileName: '', cvText: '', situation: '',
  answers: [], // [{ question, answer }] the candidate wrote themselves
});
export async function getProfile() {
  return { ...emptyProfile(), ...(await load('profile', emptyProfile)) };
}
export const saveProfile = (profile) => save('profile', profile);

export const getGeoCache = () => load('geocache', () => ({}));
export const saveGeoCache = (geo) => save('geocache', geo);

export const getUsers = () => load('users', () => []);
export const saveUsers = (users) => save('users', users);
export const getSessions = () => load('sessions', () => ({}));
export const saveSessions = (sessions) => save('sessions', sessions);
export const getKeys = () => load('keys', () => ({}));
export const saveKeys = (keys) => save('keys', keys);
export const getMailState = () => load('mail-state', () => ({ lastUid: 0, uidValidity: '', lastCheckAt: null, lastError: '', messages: [] }));
export const saveMailState = (state) => save('mail-state', state);
