// Local accounts: scrypt password hashes and random session tokens (only their hash is stored).
import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { getSessions, getUsers, saveSessions, saveUsers } from './store.js';

const derive = promisify(scrypt);
const SESSION_DAYS = 30;
const failures = new Map();
const fail = (status, message) => Object.assign(new Error(message), { status });
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export async function signupAllowed() {
  // The first account owns the server. Further accounts need ALLOW_SIGNUP=true.
  return process.env.ALLOW_SIGNUP === 'true' || (await getUsers()).length === 0;
}

async function createSession(userId) {
  const token = randomBytes(32).toString('hex');
  const sessions = await getSessions();
  for (const [key, s] of Object.entries(sessions)) if (s.until < Date.now()) delete sessions[key];
  sessions[hashToken(token)] = { userId, until: Date.now() + SESSION_DAYS * 86_400_000 };
  await saveSessions(sessions);
  return { token, maxAge: SESSION_DAYS * 86_400 };
}

export async function register(email, password) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)) throw fail(400, 'Adresse e-mail invalide.');
  if (String(password || '').length < 10) throw fail(400, 'Le mot de passe doit contenir au moins 10 caractères.');
  if (!(await signupAllowed())) throw fail(403, 'Les inscriptions sont fermées sur ce serveur.');
  const salt = randomBytes(16).toString('hex');
  const hash = (await derive(String(password), salt, 64)).toString('hex');
  const users = await getUsers();
  if (users.some((u) => u.email === email)) throw fail(409, 'Un compte existe déjà avec cette adresse.');
  if (users.length && process.env.ALLOW_SIGNUP !== 'true') throw fail(403, 'Les inscriptions sont fermées sur ce serveur.');
  const user = { id: randomUUID(), email, salt, hash, owner: users.length === 0, createdAt: new Date().toISOString() };
  users.push(user);
  await saveUsers(users);
  return { user, session: await createSession(user.id) };
}

export async function login(email, password) {
  email = String(email || '').trim().toLowerCase();
  const f = failures.get(email);
  if (f && f.count >= 8 && f.until > Date.now()) throw fail(429, 'Trop d’essais. Réessayez dans 15 minutes.');
  const user = (await getUsers()).find((u) => u.email === email);
  const candidate = await derive(String(password || ''), user?.salt || 'none', 64);
  if (!user || !timingSafeEqual(candidate, Buffer.from(user.hash, 'hex'))) {
    failures.set(email, { count: (f && f.until > Date.now() ? f.count : 0) + 1, until: Date.now() + 15 * 60_000 });
    throw fail(401, 'E-mail ou mot de passe incorrect.');
  }
  failures.delete(email);
  return { user, session: await createSession(user.id) };
}

export const readToken = (req) => String(req.headers.cookie || '').match(/(?:^|;\s*)jh_session=([a-f0-9]{64})/)?.[1] || '';

export async function userFromRequest(req) {
  const token = readToken(req);
  if (!token) return null;
  const session = (await getSessions())[hashToken(token)];
  if (!session || session.until < Date.now()) return null;
  return (await getUsers()).find((u) => u.id === session.userId) || null;
}

export async function logout(req) {
  const sessions = await getSessions();
  delete sessions[hashToken(readToken(req))];
  await saveSessions(sessions);
}
