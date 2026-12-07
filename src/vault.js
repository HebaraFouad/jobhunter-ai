// Per-account API keys and mail password, encrypted at rest (AES-256-GCM).
// The key comes from APP_SECRET, or is generated once in data/secret.key.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dataDir, getKeys, saveKeys } from './store.js';

let master = null;
function key() {
  if (master) return master;
  let secret = process.env.APP_SECRET;
  if (!secret) {
    const file = join(dataDir, 'secret.key');
    try { secret = readFileSync(file, 'utf8'); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      secret = randomBytes(32).toString('hex');
      writeFileSync(file, secret, { mode: 0o600, flag: 'wx' });
    }
  }
  return (master = createHash('sha256').update(secret).digest());
}

function seal(text) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
function open(value) {
  if (!value) return '';
  const raw = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
}

const SECRET_FIELDS = { ai: ['key'], adzuna: ['appKey'], franceTravail: ['clientSecret'], mail: ['password'] };
const PLAIN_FIELDS = { ai: ['provider', 'model', 'baseUrl'], adzuna: ['appId'], franceTravail: ['clientId'], mail: ['user', 'smtpHost', 'smtpPort', 'imapHost', 'imapPort'] };

// Decrypted view, for server-side use only.
export async function secrets() {
  const stored = await getKeys();
  const out = {};
  for (const section of Object.keys(SECRET_FIELDS)) {
    out[section] = { ...(stored[section] || {}) };
    for (const field of SECRET_FIELDS[section]) out[section][field] = open(out[section][field]);
  }
  return out;
}

// Browser view: secrets are replaced by a boolean.
export async function publicKeys() {
  const stored = await getKeys();
  const out = {};
  for (const section of Object.keys(SECRET_FIELDS)) {
    out[section] = {};
    for (const f of PLAIN_FIELDS[section]) out[section][f] = stored[section]?.[f] ?? '';
    for (const f of SECRET_FIELDS[section]) out[section][`has_${f}`] = Boolean(stored[section]?.[f]);
  }
  return out;
}

// An empty secret keeps the stored one; clear=true removes the whole section.
export async function updateKeys(section, input) {
  if (!SECRET_FIELDS[section]) throw Object.assign(new Error('Section inconnue.'), { status: 400 });
  const stored = await getKeys();
  if (input.clear) delete stored[section];
  else {
    const next = { ...(stored[section] || {}) };
    for (const f of PLAIN_FIELDS[section]) if (f in input) next[f] = String(input[f] ?? '').trim().slice(0, 200);
    for (const f of SECRET_FIELDS[section]) if (input[f]) next[f] = seal(String(input[f]).trim().slice(0, 500));
    stored[section] = next;
  }
  await saveKeys(stored);
}
