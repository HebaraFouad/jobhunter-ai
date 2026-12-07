// AI providers with an OpenAI-compatible API. Keys are per account and stay on the server.
import { secrets } from './vault.js';

export const PROVIDERS = {
  groq: { label: 'Groq (offre gratuite)', base: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys', stt: 'whisper-large-v3-turbo' },
  gemini: { label: 'Google Gemini (offre gratuite)', base: 'https://generativelanguage.googleapis.com/v1beta/openai', keyUrl: 'https://aistudio.google.com/apikey' },
  openrouter: { label: 'OpenRouter (modèles « :free »)', base: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys' },
  mistral: { label: 'Mistral', base: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/' },
  openai: { label: 'OpenAI API (payant)', base: 'https://api.openai.com/v1', keyUrl: 'https://platform.openai.com/api-keys', stt: 'whisper-1' },
  custom: { label: 'Autre serveur compatible OpenAI (Ollama…)', base: '', keyUrl: '' },
};

async function config() {
  const { ai } = await secrets();
  const provider = PROVIDERS[ai.provider];
  if (!provider) return null;
  const base = (ai.provider === 'custom' ? ai.baseUrl : provider.base || '').replace(/\/$/, '');
  if (!base || (!ai.key && ai.provider !== 'custom')) return null;
  return { ...ai, base, stt: provider.stt, headers: ai.key ? { authorization: `Bearer ${ai.key}` } : {} };
}

async function request(c, path, options = {}) {
  const res = await fetch(`${c.base}${path}`, { ...options, headers: { ...c.headers, ...options.headers }, signal: AbortSignal.timeout(90_000), redirect: 'error' });
  if (!res.ok) throw Object.assign(new Error(`Le service d’IA a répondu ${res.status}. Vérifiez la clé et le modèle.`), { status: 502 });
  return res.json();
}

export const aiReady = async () => { const c = await config(); return Boolean(c?.model); };
export const sttReady = async () => Boolean((await config())?.stt);

export async function listModels() {
  const c = await config();
  if (!c) throw Object.assign(new Error('Enregistrez d’abord le fournisseur et la clé.'), { status: 400 });
  const data = await request(c, '/models');
  return (data.data || []).map((m) => String(m.id).replace(/^models\//, '')).filter((id) => !/whisper|embed|tts|guard|image|moderation/i.test(id)).sort();
}

export async function callAI(messages, { temperature = 0.4 } = {}) {
  const c = await config();
  if (!c?.model) return null;
  const data = await request(c, '/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: c.model, messages, temperature }) });
  return data.choices?.[0]?.message?.content || '';
}

export async function transcribe(buffer, mimeType) {
  const c = await config();
  if (!c?.stt) throw Object.assign(new Error('La transcription audio nécessite Groq ou OpenAI.'), { status: 400 });
  const form = new FormData();
  const ext = /mp4/.test(mimeType) ? 'mp4' : /ogg/.test(mimeType) ? 'ogg' : 'webm';
  form.set('file', new Blob([buffer], { type: mimeType }), `voix.${ext}`);
  form.set('model', c.stt);
  form.set('language', 'fr');
  return (await request(c, '/audio/transcriptions', { method: 'POST', body: form })).text || '';
}
