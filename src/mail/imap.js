// Minimal read-only IMAP client: EXAMINE + BODY.PEEK, so messages are never modified or marked read.
import net from 'node:net';
import tls from 'node:tls';

const quote = (v) => `"${String(v).replace(/[\r\n]/g, '').replace(/["\\]/g, '\\$&')}"`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const imapDate = (d) => `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;

function connect(host, port) {
  const local = ['127.0.0.1', 'localhost'].includes(host);
  const socket = local && port !== 993 ? net.connect({ host, port }) : tls.connect({ host, port, servername: host });
  let buffer = ''; let waiting = null; let counter = 0;
  // A response is complete when its tagged line is reached, skipping over {n} literals.
  const check = () => {
    if (!waiting) return;
    let pos = 0;
    for (;;) {
      const eol = buffer.indexOf('\r\n', pos);
      if (eol < 0) return;
      const line = buffer.slice(pos, eol);
      const literal = line.match(/\{(\d+)\}$/);
      if (literal) { pos = eol + 2 + Number(literal[1]); if (pos > buffer.length) return; continue; }
      if (line.startsWith(waiting.tag)) {
        const response = buffer.slice(0, eol + 2); buffer = buffer.slice(eol + 2);
        const { resolve } = waiting; waiting = null; resolve({ response });
        return;
      }
      pos = eol + 2;
    }
  };
  const abort = (error) => { waiting?.reject(error); waiting = null; };
  socket.setTimeout(45_000, () => socket.destroy(new Error('Le serveur de réception ne répond pas.')));
  socket.on('data', (d) => { buffer += d.toString('latin1'); if (buffer.length > 5_000_000) socket.destroy(new Error('Réponse trop volumineuse.')); check(); });
  socket.on('error', abort);
  socket.on('close', () => abort(new Error('Connexion au serveur de réception fermée.')));
  const wait = (tag) => new Promise((resolve, reject) => { waiting = { tag, resolve, reject }; check(); });
  return {
    greeting: () => wait('* '),
    async command(text, label = text.split(' ')[0]) {
      const tag = `A${++counter}`;
      socket.write(`${tag} ${text}\r\n`);
      const { response } = await wait(`${tag} `);
      if (!new RegExp(`(^|\\r\\n)${tag} OK`).test(response)) throw new Error(`Boîte mail : ${label} refusé. Vérifiez l’adresse et le mot de passe d’application.`);
      return response;
    },
    close: () => socket.end(),
  };
}

// Returns new raw messages since the last check (at most 100 per run).
export async function fetchMessages(config, { lastUid = 0, uidValidity = '', since }) {
  const host = String(config.imapHost || '').trim();
  const imap = connect(host, Number(config.imapPort) || 993);
  try {
    await imap.greeting();
    await imap.command(`LOGIN ${quote(config.user)} ${quote(config.password)}`, 'connexion');
    const box = await imap.command('EXAMINE INBOX');
    const validity = box.match(/UIDVALIDITY (\d+)/)?.[1] || '';
    const from = validity === uidValidity ? lastUid : 0;
    const search = await imap.command(from ? `UID SEARCH UID ${from + 1}:*` : `UID SEARCH SINCE ${imapDate(since)}`);
    const uids = (search.match(/\* SEARCH([ \d]*)/)?.[1] || '').trim().split(/\s+/).map(Number).filter((n) => n > from).sort((a, b) => a - b).slice(0, 100);
    const messages = [];
    for (const uid of uids) {
      const res = await imap.command(`UID FETCH ${uid} (BODY.PEEK[]<0.80000>)`);
      const m = res.match(/\{(\d+)\}\r\n/);
      if (m) messages.push({ uid, raw: res.slice(m.index + m[0].length, m.index + m[0].length + Number(m[1])) });
    }
    return { messages, uidValidity: validity, lastUid: uids.at(-1) || from };
  } finally {
    imap.close();
  }
}
