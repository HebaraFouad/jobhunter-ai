// Just enough MIME decoding to read the sender, subject and text of an e-mail.
import { htmlToText } from '../text.js';

const decode = (bytes, charset = 'utf-8') => {
  try { return new TextDecoder(charset.toLowerCase()).decode(bytes); } catch { return new TextDecoder().decode(bytes); }
};
const fromQp = (s) => Buffer.from(s.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
const header = (value = '') => decode(Buffer.from(value, 'latin1'))
  .replace(/(\?=)\s+(=\?)/g, '$1$2')
  .replace(/=\?([^?]+)\?([bq])\?([^?]*)\?=/gi, (_, cs, enc, data) => decode(enc.toLowerCase() === 'b' ? Buffer.from(data, 'base64') : fromQp(data.replace(/_/g, ' ')), cs));

function parsePart(raw, depth = 0) {
  const split = raw.indexOf('\r\n\r\n');
  const head = (split < 0 ? raw : raw.slice(0, split)).replace(/\r\n[ \t]+/g, ' ');
  const body = split < 0 ? '' : raw.slice(split + 4);
  const headers = {};
  for (const line of head.split('\r\n')) { const i = line.indexOf(':'); if (i > 0) headers[line.slice(0, i).toLowerCase()] ??= line.slice(i + 1).trim(); }
  const type = headers['content-type'] || 'text/plain';
  const boundary = type.match(/boundary="?([^";]+)"?/i)?.[1];
  let plain = ''; let html = '';
  if (/^multipart\//i.test(type) && boundary && depth < 5) {
    for (const chunk of body.split(`--${boundary}`).slice(1)) {
      if (chunk.startsWith('--')) break;
      const part = parsePart(chunk.replace(/^\r\n/, ''), depth + 1);
      plain ||= part.plain; html ||= part.html;
    }
  } else if (/^text\//i.test(type) && !/attachment/i.test(headers['content-disposition'] || '')) {
    const encoding = String(headers['content-transfer-encoding'] || '').toLowerCase();
    const bytes = encoding === 'base64' ? Buffer.from(body.replace(/\s/g, ''), 'base64') : encoding === 'quoted-printable' ? fromQp(body) : Buffer.from(body, 'latin1');
    const value = decode(bytes, type.match(/charset="?([^";]+)"?/i)?.[1]);
    if (/^text\/html/i.test(type)) html = value; else plain = value;
  }
  return { headers, plain, html };
}

export function parseMessage(raw) {
  const { headers, plain, html } = parsePart(raw);
  const from = header(headers.from);
  const email = (from.match(/<([^>]+)>/)?.[1] || from.match(/[^\s<>]+@[^\s<>]+/)?.[0] || '').toLowerCase();
  const date = new Date(headers.date || Date.now());
  return {
    messageId: headers['message-id'] || '',
    references: `${headers['in-reply-to'] || ''} ${headers.references || ''}`,
    fromName: from.replace(/<[^>]*>/, '').replace(/"/g, '').trim(),
    fromEmail: email,
    subject: header(headers.subject),
    date: Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString(),
    text: (plain || htmlToText(html.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ''))).slice(0, 8000),
  };
}
