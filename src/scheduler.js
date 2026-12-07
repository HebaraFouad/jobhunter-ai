// One tick per minute: for each account, sync offers and read replies when due.
import { checkMail } from './mail/inbox.js';
import { getMailState, getSettings, getSyncLog, getUsers, withUser } from './store.js';
import { runSync } from './sync.js';
import { secrets } from './vault.js';

export const MIN_INTERVAL_MINUTES = 15;
const MAIL_INTERVAL = 15 * 60_000;
let busy = false;

export async function nextRunAt() {
  const { schedule } = await getSettings();
  if (!schedule.enabled) return null;
  const last = Date.parse((await getSyncLog())[0]?.at || '') || 0;
  return new Date(Math.max(Date.now(), last + Math.max(MIN_INTERVAL_MINUTES, schedule.intervalMinutes) * 60_000)).toISOString();
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    for (const user of await getUsers()) {
      await withUser(user.id, async () => {
        const { schedule, criteria } = await getSettings();
        if (schedule.enabled && criteria.keywords.length && Date.parse(await nextRunAt()) <= Date.now()) await runSync('automatique');
        const { mail } = await secrets();
        const state = await getMailState();
        if (mail.imapHost && mail.password && Date.now() - (Date.parse(state.lastCheckAt || '') || 0) >= MAIL_INTERVAL) await checkMail();
      }).catch((error) => console.error('Tâche automatique :', error.message));
    }
  } finally { busy = false; }
}

export function startScheduler() {
  setInterval(() => tick().catch((error) => console.error(error.message)), 60_000).unref();
}
