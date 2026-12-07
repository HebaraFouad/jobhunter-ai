import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
// Load .env before importing modules that read process.env at load time.
const envFile = await readFile(join(root, '.env'), 'utf8').catch(() => '');
for (const line of envFile.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}

const store = await import('./src/store.js');
const auth = await import('./src/auth.js');
const vault = await import('./src/vault.js');
const ai = await import('./src/ai.js');
const apps = await import('./src/applications.js');
const inbox = await import('./src/mail/inbox.js');
const { analyseSituation } = await import('./src/situation.js');
const { saveCv, readCv } = await import('./src/cv.js');
const { demoJobs } = await import('./src/demo.js');
const { apifyIsConfigured } = await import('./src/apify.js');
const { boardSlug } = await import('./src/sources/ats.js');
const { rescoreAndSave, runSync, syncStatus } = await import('./src/sync.js');
const { startScheduler, nextRunAt, MIN_INTERVAL_MINUTES } = await import('./src/scheduler.js');

const publicDir = join(root, 'public');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT) || 3000;
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
const security = {
  'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer',
  'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }

const json = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...security, ...headers });
  res.end(JSON.stringify(data));
};

async function readBody(req, max = 200_000) {
  // Requiring JSON blocks cross-site form posts (together with the SameSite cookie).
  if (!String(req.headers['content-type'] || '').startsWith('application/json')) throw new HttpError(415, 'JSON attendu');
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, 'Fichier ou requête trop volumineux');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') || {}; } catch { throw new HttpError(400, 'JSON invalide'); }
}

const cookie = (req, token, maxAge) => `jh_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

// ---------- input sanitizing ----------
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const list = (v, max = 30) => (Array.isArray(v) ? v : String(v || '').split(/[,\n]/)).map((x) => str(x, 80)).filter(Boolean).slice(0, max);
const num = (v, min, max, fallback) => Math.min(max, Math.max(min, Number.isFinite(Number(v)) && v !== '' && v !== null ? Number(v) : fallback));
const CONTRACTS = ['CDI', 'CDD', 'MIS', 'alternance', 'stage', 'freelance'];

function cleanSettings(input, current) {
  const c = { ...current.criteria, ...(input.criteria || {}) };
  const criteria = {
    keywords: list(c.keywords),
    excludedKeywords: list(c.excludedKeywords),
    city: str(c.city, 80),
    radiusKm: c.radiusKm === 'national' ? 'national' : num(c.radiusKm, 1, 200, 30),
    includeRemoteFrance: c.includeRemoteFrance !== false,
    contracts: list(c.contracts).filter((x) => CONTRACTS.includes(x)),
    salaryMinYearly: Number(c.salaryMinYearly) > 0 ? Math.round(Number(c.salaryMinYearly)) : null,
    remote: ['any', 'remote', 'hybrid', 'onsite'].includes(c.remote) ? c.remote : 'any',
    experience: ['any', 'junior', 'confirme', 'senior'].includes(c.experience) ? c.experience : 'any',
    languages: list(c.languages).filter((x) => /^[a-z]{2}$/.test(x)),
    maxAgeDays: num(c.maxAgeDays, 1, 365, 30),
    minScore: num(c.minScore, 0, 100, 50),
  };
  const s = { ...current.sources, ...(input.sources || {}) };
  const boards = (provider) => (Array.isArray(s[provider]?.boards) ? s[provider].boards : []).map((b) => {
    const id = boardSlug(typeof b === 'string' ? b : b?.id, provider);
    return /^[\w.%-]{1,80}$/.test(id) ? { id, name: str(b?.name, 80) } : null;
  }).filter(Boolean).slice(0, 100);
  const sources = {
    greenhouse: { enabled: true, boards: boards('greenhouse') },
    lever: { enabled: true, boards: boards('lever') },
    ashby: { enabled: true, boards: boards('ashby') },
    franceTravail: { enabled: s.franceTravail?.enabled !== false },
    adzuna: { enabled: s.adzuna?.enabled !== false },
    apify: { enabled: Boolean(s.apify?.enabled) },
  };
  const a = { ...current.automation, ...(input.automation || {}) };
  const autoSend = a.autoSend === true;
  const automation = {
    autoSend,
    // Only offers detected after activation are sent automatically.
    enabledAt: autoSend ? (current.automation.autoSend && current.automation.enabledAt) || new Date().toISOString() : null,
    minScore: num(a.minScore, 50, 100, 75),
    dailyLimit: num(a.dailyLimit, 1, 20, 5),
  };
  const sc = { ...current.schedule, ...(input.schedule || {}) };
  const schedule = { enabled: Boolean(sc.enabled), intervalMinutes: num(sc.intervalMinutes, MIN_INTERVAL_MINUTES, 10_080, 180) };
  return { criteria, sources, automation, schedule };
}

function cleanProfile(input, current) {
  const out = { ...current };
  for (const key of Object.keys(store.emptyProfile())) {
    if (!(key in input) || ['answers', 'cvFileName', 'cvText'].includes(key)) continue;
    out[key] = str(input[key], ['summary', 'experience', 'education', 'skills', 'situation'].includes(key) ? 4000 : 300);
  }
  if (Array.isArray(input.answers)) out.answers = input.answers.map((a) => ({ question: str(a?.question, 300), answer: str(a?.answer, 2000) })).filter((a) => a.question && a.answer).slice(0, 50);
  return out;
}

const publicProfile = ({ cvText, ...p }) => ({ ...p, cvTextExtracted: Boolean(cvText) });

// ---------- overview ----------
async function overview(user) {
  const [settings, profile, keys, log, jobs, applications, mail] = await Promise.all([
    store.getSettings(), store.getProfile(), vault.publicKeys(), store.getSyncLog(), store.getJobs(), store.getApplications(), store.getMailState(),
  ]);
  const boards = ['greenhouse', 'lever', 'ashby'].reduce((n, p) => n + settings.sources[p].boards.length, 0);
  const adzuna = Boolean(keys.adzuna.appId && keys.adzuna.has_appKey);
  const franceTravail = Boolean(keys.franceTravail.clientId && keys.franceTravail.has_clientSecret);
  const live = Object.values(jobs).filter((j) => j.active && !j.duplicateOf && j.match?.matches);
  const count = (...s) => applications.filter((a) => s.includes(a.status)).length;
  return {
    email: user.email, owner: user.owner,
    steps: {
      ai: await ai.aiReady(),
      situation: settings.criteria.keywords.length > 0,
      cv: Boolean(profile.cvFileName),
      sources: boards > 0 || adzuna || franceTravail,
      mail: Boolean(keys.mail.has_password && keys.mail.smtpHost),
    },
    missingProfile: apps.missingProfileFields(profile),
    stats: {
      matches: live.length, new: live.filter((j) => !j.seenByUser).length,
      todo: count('a_faire', 'echec'), sent: applications.filter((a) => a.sentAt).length,
      replies: count('reponse', 'entretien', 'offre', 'refus'), interviews: count('entretien', 'offre'),
      toReview: mail.messages.length,
    },
    sync: { ...syncStatus(), last: log[0] || null, next: await nextRunAt() },
    mail: { lastCheckAt: mail.lastCheckAt, lastError: mail.lastError },
    autoSend: settings.automation.autoSend,
  };
}

async function listJobs(params) {
  const view = params.get('view') || 'matches';
  const all = Object.values(await store.getJobs()).filter((j) => !j.duplicateOf);
  let jobs = view === 'closed' ? all.filter((j) => !j.active) : all.filter((j) => j.active);
  if (view === 'matches' || view === 'new') jobs = jobs.filter((j) => j.match?.matches);
  if (view === 'new') jobs = jobs.filter((j) => !j.seenByUser);
  const q = String(params.get('q') || '').toLowerCase();
  if (q) jobs = jobs.filter((j) => `${j.title} ${j.company} ${j.location}`.toLowerCase().includes(q));
  const byDate = (a, b) => String(b.publishedAt || b.firstSeenAt).localeCompare(String(a.publishedAt || a.firstSeenAt));
  jobs.sort(params.get('sort') === 'date' ? byDate : (a, b) => (b.match?.score || 0) - (a.match?.score || 0) || byDate(a, b));
  const applied = new Map((await store.getApplications()).map((a) => [a.jobKey, a.status]));
  return {
    total: jobs.length,
    jobs: jobs.slice(0, 200).map(({ fingerprint, task, contactEmail, ...j }) => ({
      ...j, description: String(j.description || '').slice(0, 1500), application: applied.get(j.key) || null,
      byEmail: Boolean(apps.applyEmailFor({ ...j, contactEmail })),
    })),
  };
}

// ---------- routes ----------
async function publicRoute(req, res, m, pathname) {
  if (m === 'GET' && pathname === '/api/session') {
    const user = await auth.userFromRequest(req);
    return json(res, 200, { user: user ? { email: user.email } : null, signupAllowed: await auth.signupAllowed() });
  }
  if (m === 'POST' && (pathname === '/api/register' || pathname === '/api/login')) {
    const b = await readBody(req);
    const { user, session } = await (pathname === '/api/register' ? auth.register : auth.login)(b.email, b.password);
    if (pathname === '/api/register') await store.withUser(user.id, () => store.saveProfile({ ...store.emptyProfile(), email: user.email }));
    return json(res, 200, { email: user.email }, { 'set-cookie': cookie(req, session.token, session.maxAge) });
  }
  // Demonstration data is fictitious and always flagged as such.
  if (m === 'GET' && pathname === '/api/demo') return json(res, 200, { demo: true, jobs: demoJobs.map(({ keywords, ...j }) => j) });
  return false;
}

async function privateRoute(req, res, u, user) {
  const { pathname } = u;
  const m = req.method;
  if (m === 'POST' && pathname === '/api/logout') { await readBody(req); await auth.logout(req); return json(res, 200, { ok: true }, { 'set-cookie': cookie(req, '', 0) }); }
  if (m === 'GET' && pathname === '/api/overview') return json(res, 200, await overview(user));

  if (m === 'GET' && pathname === '/api/settings') return json(res, 200, await store.getSettings());
  if (m === 'PUT' && pathname === '/api/settings') {
    const body = await readBody(req);
    const settings = cleanSettings(body, await store.getSettings());
    await store.saveSettings(settings);
    if (body.criteria) await rescoreAndSave();
    return json(res, 200, settings);
  }
  if (m === 'POST' && pathname === '/api/sync') { await readBody(req); return json(res, 200, await runSync('manuel')); }
  if (m === 'GET' && pathname === '/api/sync/log') return json(res, 200, (await store.getSyncLog()).slice(0, 20));
  if (m === 'GET' && pathname === '/api/jobs') return json(res, 200, await listJobs(u.searchParams));
  if (m === 'POST' && pathname === '/api/jobs/seen') {
    const b = await readBody(req);
    const jobs = await store.getJobs();
    for (const k of b.all ? Object.keys(jobs) : [str(b.key, 300)]) if (jobs[k]) jobs[k].seenByUser = true;
    await store.saveJobs(jobs);
    return json(res, 200, { ok: true });
  }

  if (m === 'GET' && pathname === '/api/profile') return json(res, 200, publicProfile(await store.getProfile()));
  if (m === 'PUT' && pathname === '/api/profile') {
    const profile = cleanProfile(await readBody(req), await store.getProfile());
    await store.saveProfile(profile);
    return json(res, 200, publicProfile(profile));
  }
  if (m === 'POST' && pathname === '/api/cv') { const b = await readBody(req, 7_000_000); return json(res, 200, await saveCv(b.name, b.data)); }
  if (m === 'GET' && pathname === '/api/cv') {
    const cv = await readCv();
    if (!cv) throw new HttpError(404, 'Aucun CV');
    res.writeHead(200, { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="CV.pdf"', 'cache-control': 'no-store', ...security });
    return res.end(cv);
  }
  if (m === 'POST' && pathname === '/api/situation') {
    const b = await readBody(req);
    const text = str(b.text, 4000);
    const profile = await store.getProfile();
    if (!text && !profile.cvText) throw new HttpError(400, 'Décrivez votre situation (ou importez un CV lisible).');
    await store.saveProfile({ ...profile, situation: text });
    return json(res, 200, await analyseSituation(text, profile.cvText));
  }
  if (m === 'POST' && pathname === '/api/transcribe') {
    const b = await readBody(req, 14_000_000);
    const type = /^audio\/[\w.+-]+/.exec(String(b.type))?.[0] || 'audio/webm';
    return json(res, 200, { text: await ai.transcribe(Buffer.from(String(b.data || ''), 'base64'), type) });
  }

  if (m === 'GET' && pathname === '/api/keys') return json(res, 200, { keys: await vault.publicKeys(), providers: ai.PROVIDERS, apify: apifyIsConfigured(), stt: await ai.sttReady() });
  const keyMatch = pathname.match(/^\/api\/keys\/(\w+)$/);
  if (m === 'PUT' && keyMatch) {
    const b = await readBody(req);
    // Free-form server addresses are reserved to the server owner.
    if (!user.owner && keyMatch[1] === 'ai' && b.provider === 'custom') throw new HttpError(403, 'Réservé au propriétaire du serveur.');
    // A stored password must never be sent to a different server than the one it was typed for.
    const previous = await vault.publicKeys();
    if (keyMatch[1] === 'mail' && !b.password && !b.clear && ['smtpHost', 'imapHost', 'user'].some((f) => f in b && str(b[f]) !== previous.mail[f]) && previous.mail.has_password) throw new HttpError(400, 'Ressaisissez le mot de passe pour changer de serveur.');
    if (keyMatch[1] === 'ai' && !b.key && !b.clear && previous.ai.has_key && (b.provider !== previous.ai.provider || str(b.baseUrl) !== previous.ai.baseUrl)) throw new HttpError(400, 'Ressaisissez la clé pour changer de fournisseur.');
    await vault.updateKeys(keyMatch[1], b);
    return json(res, 200, { keys: await vault.publicKeys() });
  }
  if (m === 'GET' && pathname === '/api/ai/models') return json(res, 200, { models: await ai.listModels() });

  if (m === 'GET' && pathname === '/api/applications') {
    const mail = await store.getMailState();
    return json(res, 200, { applications: await apps.listApplications(), statuses: apps.STATUSES, categories: inbox.CATEGORIES, toReview: mail.messages });
  }
  if (m === 'POST' && pathname === '/api/applications') { const b = await readBody(req); return json(res, 200, await apps.prepareApplication(str(b.jobKey, 300))); }
  const appMatch = pathname.match(/^\/api\/applications\/([\w-]{36})(\/send)?$/);
  if (m === 'PATCH' && appMatch && !appMatch[2]) return json(res, 200, await apps.updateApplication(appMatch[1], await readBody(req)));
  if (m === 'POST' && appMatch?.[2]) { await readBody(req); return json(res, 200, await apps.sendApplication(appMatch[1])); }
  if (m === 'POST' && pathname === '/api/mail/check') { await readBody(req); return json(res, 200, await inbox.checkMail()); }
  if (m === 'POST' && pathname === '/api/mail/resolve') { const b = await readBody(req); await inbox.resolveMessage(str(b.id, 60), str(b.applicationId, 40)); return json(res, 200, { ok: true }); }

  throw new HttpError(404, 'Route introuvable');
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://localhost');
    if (u.pathname.startsWith('/api/')) {
      if ((await publicRoute(req, res, req.method, u.pathname)) !== false) return;
      const user = await auth.userFromRequest(req);
      if (!user) throw new HttpError(401, 'Connectez-vous.');
      return await store.withUser(user.id, () => privateRoute(req, res, u, user));
    }
    if (req.method !== 'GET') throw new HttpError(404, 'Route introuvable');
    let rel;
    try { rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname); } catch { throw new HttpError(400, 'URL invalide'); }
    const file = resolve(publicDir, `.${rel}`);
    if (!file.startsWith(publicDir + sep)) throw new HttpError(404, 'Page introuvable');
    const content = await readFile(file).catch(() => { throw new HttpError(404, 'Page introuvable'); });
    res.writeHead(200, { 'content-type': mime[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache', ...security });
    res.end(content);
  } catch (e) {
    if (!e.status) console.error(e);
    if (!res.headersSent) json(res, e.status || 500, { error: e.message || 'Erreur interne' });
  }
});

startScheduler();
server.listen(PORT, HOST, () => console.log(`JobHunter AI disponible sur http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));
