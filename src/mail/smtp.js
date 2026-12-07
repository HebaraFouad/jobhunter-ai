// Minimal SMTP submission client (implicit TLS on 465, STARTTLS otherwise) with one PDF attachment.
import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';

const isLocal = (host) => ['127.0.0.1', 'localhost'].includes(host); // plain text allowed for local testing only
const address = (value) => {
  const v = String(value || '').trim();
  if (!/^[^\s<>(),;:"\\]+@[^\s<>(),;:"\\]+\.[^\s<>(),;:"\\]+$/.test(v)) throw new Error(`Adresse e-mail invalide : ${v.slice(0, 80)}`);
  return v;
};
const clean = (v) => String(v || '').replace(/[\r\n]+/g, ' ').trim();
const word = (v) => (/^[\x20-\x7e]*$/.test(clean(v)) ? clean(v) : (clean(v).match(/.{1,30}/gu) || []).map((p) => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n '));
const b64 = (buf) => Buffer.from(buf).toString('base64').replace(/.{76}/g, '$&\r\n');

export function buildMessage({ from, fromName, to, subject, text, attachment }) {
  const boundary = `jh-${randomBytes(12).toString('hex')}`;
  const messageId = `<${randomBytes(16).toString('hex')}@${address(from).split('@')[1]}>`;
  const lines = [
    `From: ${fromName ? `${word(fromName.replace(/["<>,]/g, ''))} ` : ''}<${address(from)}>`, `To: <${address(to)}>`, `Subject: ${word(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: ${messageId}`, 'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`, '',
    `--${boundary}`, 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', b64(text),
  ];
  if (attachment) {
    const name = clean(attachment.name).replace(/[^A-Za-z0-9 ._()-]/g, '_') || 'CV.pdf';
    lines.push(`--${boundary}`, `Content-Type: application/pdf; name="${name}"`, `Content-Disposition: attachment; filename="${name}"`, 'Content-Transfer-Encoding: base64', '', b64(attachment.data));
  }
  lines.push(`--${boundary}--`, '');
  return { raw: lines.join('\r\n'), messageId };
}

function session(socket) {
  let buffer = '';
  let waiting = null;
  const check = () => {
    const m = buffer.match(/^(?:\d{3}-[^\r\n]*\r\n)*(\d{3}) [^\r\n]*\r\n/);
    if (m && waiting) { const { resolve } = waiting; waiting = null; const reply = { code: Number(m[1]), text: m[0] }; buffer = buffer.slice(m[0].length); resolve(reply); }
  };
  const abort = (error) => { waiting?.reject(error); waiting = null; };
  const attach = (s) => {
    s.setTimeout(30_000, () => s.destroy(new Error('Le serveur d’envoi ne répond pas.')));
    s.on('data', (d) => { buffer += d.toString('latin1'); check(); });
    s.on('error', abort);
    s.on('close', () => abort(new Error('Connexion au serveur d’envoi fermée.')));
  };
  attach(socket);
  const read = () => new Promise((resolve, reject) => { waiting = { resolve, reject }; check(); });
  return {
    read,
    attach,
    async command(line, expected, label) {
      if (line !== null) socket.write(`${line}\r\n`);
      const reply = await read();
      if (!expected.includes(reply.code)) throw new Error(`Envoi refusé (${label} : ${reply.text.trim().slice(0, 160)})`);
      return reply;
    },
    use(next) { socket = next; },
  };
}

export async function sendMail(config, message) {
  const host = String(config.smtpHost || '').trim();
  const port = Number(config.smtpPort) || 465;
  if (!host || !config.user || !config.password) throw new Error('Configurez votre boîte mail dans « Connexions ».');
  const { raw, messageId } = buildMessage({ ...message, from: config.user });
  let socket = port === 465 ? tls.connect({ host, port, servername: host }) : net.connect({ host, port });
  const smtp = session(socket);
  try {
    await smtp.command(null, [220], 'connexion');
    let hello = await smtp.command('EHLO jobhunter.local', [250], 'EHLO');
    if (port !== 465 && /STARTTLS/i.test(hello.text)) {
      await smtp.command('STARTTLS', [220], 'STARTTLS');
      socket.removeAllListeners('data');
      socket = tls.connect({ socket, servername: host });
      smtp.use(socket); smtp.attach(socket);
      await new Promise((resolve, reject) => { socket.once('secureConnect', resolve); socket.once('error', reject); });
      hello = await smtp.command('EHLO jobhunter.local', [250], 'EHLO');
    } else if (port !== 465 && !isLocal(host)) throw new Error('Le serveur d’envoi ne propose pas de chiffrement : envoi annulé.');
    await smtp.command(`AUTH PLAIN ${Buffer.from(`\0${config.user}\0${config.password}`).toString('base64')}`, [235], 'authentification');
    await smtp.command(`MAIL FROM:<${address(config.user)}>`, [250], 'expéditeur');
    await smtp.command(`RCPT TO:<${address(message.to)}>`, [250, 251], 'destinataire');
    await smtp.command('DATA', [354], 'DATA');
    await smtp.command(`${raw.replace(/^\./gm, '..')}\r\n.`, [250], 'message');
    socket.write('QUIT\r\n');
    return { messageId };
  } finally {
    socket.end();
  }
}
