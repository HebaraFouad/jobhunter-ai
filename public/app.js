// Single page interface. Every value coming from the server is escaped before insertion.
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const link = (u) => (/^https?:\/\//i.test(String(u || '')) ? esc(u) : '#');
const day = (d) => (d ? new Date(d).toLocaleDateString('fr-FR', { dateStyle: 'medium' }) : 'date non fournie');
const when = (d) => (d ? new Date(d).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'jamais');
const split = (v) => String(v).split(',').map((x) => x.trim()).filter(Boolean);
const options = (map, value) => Object.entries(map).map(([k, v]) => `<option value="${esc(k)}" ${String(k) === String(value) ? 'selected' : ''}>${esc(v)}</option>`).join('');
const CONTRACTS = { CDI: 'CDI', CDD: 'CDD', MIS: 'Intérim', alternance: 'Alternance', stage: 'Stage', freelance: 'Freelance' };
const STATUS_CHIP = { a_faire: 'warn', envoi: 'warn', envoyee: 'info', reponse: 'info', entretien: 'good', offre: 'good', refus: 'bad', echec: 'bad', abandonnee: '' };

let overview = null;

async function api(path, body, method = body === undefined ? 'GET' : 'POST') {
  const res = await fetch(path, { method, headers: body === undefined ? {} : { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/api/login') { showAuth(false); }
  if (!res.ok) throw new Error(data.error || `Erreur ${res.status}`);
  return data;
}
let toastTimer;
function toast(text) {
  const el = $('#toast'); el.textContent = text; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}
// Runs an action while the button is disabled, and reports errors.
async function busy(button, fn) {
  const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = 'Patientez…'; }
  try { await fn(); } catch (e) { toast(e.message); } finally { if (button?.isConnected) { button.disabled = false; button.textContent = label; } }
}
const fileToBase64 = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1]); r.onerror = reject; r.readAsDataURL(blob); });

// ---------- sign in ----------
function showAuth(signupAllowed, mode = signupAllowed ? 'register' : 'login') {
  const register = mode === 'register';
  $('#root').innerHTML = `<div class="auth"><form class="card" id="authForm">
    <div class="brand" style="padding:0">Job<b>Hunter</b></div>
    <div><h1>${register ? 'Créer votre compte' : 'Connexion'}</h1><p class="muted">${register ? 'Votre compte reste sur votre serveur.' : 'Retrouvez vos offres et candidatures.'}</p></div>
    <label>E-mail<input name="email" type="email" autocomplete="email" required></label>
    <label>Mot de passe ${register ? '<small>10 caractères minimum</small>' : ''}<input name="password" type="password" autocomplete="${register ? 'new-password' : 'current-password'}" ${register ? 'minlength="10"' : ''} required></label>
    <button class="btn primary">${register ? 'Créer mon compte' : 'Se connecter'}</button>
    ${signupAllowed ? `<button type="button" class="btn" id="switchMode">${register ? 'J’ai déjà un compte' : 'Créer un compte'}</button>` : ''}
    <button type="button" class="btn" id="demoButton">Voir une démonstration (offres fictives)</button>
    <div id="demo"></div>
  </form></div>`;
  $('#switchMode')?.addEventListener('click', () => showAuth(signupAllowed, register ? 'login' : 'register'));
  $('#demoButton').addEventListener('click', (e) => busy(e.target, async () => {
    const { jobs } = await api('/api/demo');
    $('#demo').innerHTML = `<div class="note warn"><b>Démonstration :</b> ces annonces sont fictives et ne permettent pas de postuler.</div>${jobs.slice(0, 4).map((j) => `<p style="margin-top:10px"><b>${esc(j.title)}</b> <span class="chip warn">Démo</span><br><span class="muted">${esc(j.company)} · ${esc(j.location)}</span></p>`).join('')}`;
  }));
  $('#authForm').addEventListener('submit', (e) => {
    e.preventDefault();
    busy(e.submitter, async () => {
      await api(register ? '/api/register' : '/api/login', { email: e.target.email.value, password: e.target.password.value });
      location.hash = register ? '#situation' : '#accueil';
      await start();
    });
  });
}

// ---------- layout ----------
const PAGES = { accueil: 'Tableau de bord', situation: 'Ma situation', offres: 'Offres', candidatures: 'Candidatures', profil: 'Profil & CV', connexions: 'Connexions' };

function shell() {
  $('#root').innerHTML = `<div class="shell"><nav class="side"><div class="brand">Job<b>Hunter</b></div>
    ${Object.entries(PAGES).map(([k, v]) => `<a class="nav" href="#${k}" data-page="${k}">${v}<span class="count" data-count="${k}" hidden></span></a>`).join('')}
    <div class="foot"><span>${esc(overview.email)}</span><button class="btn small" id="theme">Thème clair / sombre</button><button class="btn small" id="logout">Se déconnecter</button></div>
  </nav><main id="main"></main></div>`;
  $('#theme').addEventListener('click', () => { const dark = document.documentElement.classList.toggle('dark'); localStorage.setItem('jha-theme', dark ? 'dark' : 'light'); });
  $('#logout').addEventListener('click', () => api('/api/logout', {}).then(start));
}

async function refresh() {
  overview = await api('/api/overview');
  for (const [page, n] of [['offres', overview.stats.new], ['candidatures', overview.stats.todo + overview.stats.toReview]]) {
    const el = $(`[data-count="${page}"]`); if (el) { el.textContent = n; el.hidden = !n; }
  }
}

async function route() {
  if (!$('#main')) return;
  const page = location.hash.slice(1) in PAGES ? location.hash.slice(1) : 'accueil';
  $$('.nav').forEach((a) => a.classList.toggle('on', a.dataset.page === page));
  try { await refresh(); await views[page]($('#main')); } catch (e) { toast(e.message); }
  window.scrollTo(0, 0);
}
const head = (title, subtitle, actions = '') => `<div class="head"><div><h1>${title}</h1><p>${subtitle}</p></div><div class="row">${actions}</div></div>`;

async function syncNow(button) {
  await busy(button, async () => {
    const r = await api('/api/sync', {});
    const failed = r.sources.filter((s) => !s.ok).length;
    toast(r.note || `${r.totalNew} nouvelle(s) offre(s)${r.auto?.sent ? ` · ${r.auto.sent} envoyée(s)` : ''}${failed ? ` · ${failed} source(s) en erreur` : ''}`);
    await route();
  });
}

const views = {
  // ---------- dashboard ----------
  async accueil(main) {
    const o = overview; const s = o.stats;
    const log = await api('/api/sync/log');
    const steps = [
      ['sources', 'Connecter une source d’offres', '#connexions'], ['ai', 'Brancher une IA (lettres et analyse)', '#connexions'],
      ['situation', 'Décrire votre situation', '#situation'], ['cv', 'Importer votre CV', '#profil'], ['mail', 'Relier votre boîte mail (envoi et réponses)', '#connexions'],
    ];
    const todo = steps.filter(([k]) => !o.steps[k]);
    const errors = (log[0]?.sources || []).filter((x) => !x.ok);
    main.innerHTML = head('Tableau de bord', `Dernière vérification : ${when(o.sync.last?.finishedAt)}${o.sync.next ? ` · prochaine : ${when(o.sync.next)}` : ''}`, '<button class="btn primary" id="sync">Vérifier les offres</button>') + `<div class="stack">
      ${todo.length ? `<div class="card"><h2>Pour démarrer</h2><p class="muted">${steps.length - todo.length} étape(s) sur ${steps.length} terminée(s)</p><ul class="steps">${steps.map(([k, label, href]) => `<li><span>${o.steps[k] ? '✅' : '⬜'} ${label}</span>${o.steps[k] ? '' : `<a class="btn small" href="${href}">Faire</a>`}</li>`).join('')}</ul></div>` : ''}
      <div class="grid4">
        <a class="card stat" href="#offres"><b>${s.new}</b><span>nouvelles offres</span></a>
        <a class="card stat" href="#offres"><b>${s.matches}</b><span>offres pour vous</span></a>
        <a class="card stat" href="#candidatures"><b>${s.sent}</b><span>candidatures envoyées</span></a>
        <a class="card stat" href="#candidatures"><b>${s.interviews}</b><span>entretiens / propositions</span></a>
      </div>
      ${s.todo ? `<div class="note warn">${s.todo} candidature(s) préparée(s) attendent votre envoi. <a href="#candidatures">Voir</a></div>` : ''}
      ${s.toReview ? `<div class="note">${s.toReview} réponse(s) à rattacher à une candidature. <a href="#candidatures">Voir</a></div>` : ''}
      ${errors.map((x) => `<div class="note bad">${esc(x.label)} : ${esc(x.error)}</div>`).join('')}
      ${(log[0]?.auto?.errors || []).map((x) => `<div class="note bad">${esc(x)}</div>`).join('')}
      ${o.mail.lastError ? `<div class="note bad">Boîte mail : ${esc(o.mail.lastError)}</div>` : ''}
      <div class="card"><h2>Automatisation</h2><p class="muted">Envoi automatique par e-mail : <b>${o.autoSend ? 'activé' : 'désactivé'}</b>. Les offres à formulaire restent à envoyer vous-même. <a href="#connexions">Régler</a></p></div>
    </div>`;
    $('#sync').addEventListener('click', (e) => syncNow(e.target));
  },

  // ---------- situation ----------
  async situation(main) {
    const [profile, settings] = await Promise.all([api('/api/profile'), api('/api/settings')]);
    main.innerHTML = head('Ma situation', 'Parlez ou écrivez : métier recherché, ville, contrat, expérience, disponibilité, salaire souhaité.') + `<div class="stack">
      <div class="card stack">
        <textarea id="text" rows="7" placeholder="Ex. Je cherche un CDI de préparateur de commandes autour de Villejuif, à 20 km maximum. J’ai deux ans d’expérience et je suis disponible tout de suite.">${esc(profile.situation)}</textarea>
        <div class="row between"><button class="btn mic" id="mic" type="button">🎙️ Dicter</button><button class="btn primary" id="analyse">Analyser avec l’IA</button></div>
        <p class="hint" id="micHint"></p>
      </div>
      <div id="proposal"></div>
      <div id="criteria"></div>
    </div>`;
    setupMic($('#mic'), $('#text'), $('#micHint'));
    renderCriteria($('#criteria'), settings.criteria);
    $('#analyse').addEventListener('click', (e) => busy(e.target, async () => {
      const result = await api('/api/situation', { text: $('#text').value });
      const found = Object.fromEntries(Object.entries(result.criteria).filter(([, v]) => v !== null && v !== '' && v !== 'any' && !(Array.isArray(v) && !v.length)));
      renderCriteria($('#criteria'), { ...settings.criteria, ...found });
      const profileFields = Object.entries(result.profile).filter(([, v]) => v);
      const labels = { firstName: 'Prénom', lastName: 'Nom', phone: 'Téléphone', city: 'Ville', headline: 'Titre', summary: 'Résumé', experience: 'Expériences', education: 'Formation', skills: 'Compétences', availability: 'Disponibilité' };
      $('#proposal').innerHTML = `<div class="card stack"><div><h2>Ce que l’IA a compris</h2><p class="muted">Vérifiez : les critères ci-dessous sont préremplis et le profil n’est modifié que si vous cliquez.</p></div>
        ${profileFields.map(([k, v]) => `<label class="check"><input type="checkbox" data-field="${k}" checked><span><b>${labels[k]} :</b> ${esc(v)}</span></label>`).join('')}
        ${result.missing.length ? `<div class="note warn">À préciser : ${result.missing.map(esc).join(', ')}</div>` : ''}
        ${profileFields.length ? '<button class="btn" id="applyProfile">Ajouter à mon profil</button>' : ''}</div>`;
      $('#applyProfile')?.addEventListener('click', (ev) => busy(ev.target, async () => {
        const patch = Object.fromEntries($$('[data-field]:checked').map((x) => [x.dataset.field, result.profile[x.dataset.field]]));
        await api('/api/profile', patch, 'PUT'); toast('Profil mis à jour.');
      }));
      toast('Vérifiez les critères puis enregistrez.');
    }));
  },

  // ---------- offers ----------
  async offres(main) {
    main.innerHTML = head('Offres', 'Offres réelles issues de vos sources. Couverture limitée à ces sources.', '<button class="btn" id="seen">Tout marquer comme vu</button><button class="btn primary" id="sync">Vérifier les offres</button>') + `
      <div class="row" style="margin-bottom:14px">
        <select id="view" style="width:auto">${options({ matches: 'Pour moi', new: 'Nouvelles', all: 'Toutes', closed: 'Retirées' }, 'matches')}</select>
        <select id="sort" style="width:auto">${options({ score: 'Pertinence', date: 'Plus récentes' }, 'score')}</select>
        <input id="q" placeholder="Filtrer par intitulé, entreprise, ville" style="flex:1;min-width:180px">
      </div><div id="list" class="stack"></div>`;
    let statuses = (await api('/api/applications')).statuses;
    const load = async () => {
      const r = await api(`/api/jobs?${new URLSearchParams({ view: $('#view').value, sort: $('#sort').value, q: $('#q').value })}`);
      $('#list').innerHTML = (r.total > r.jobs.length ? `<p class="muted">${r.jobs.length} affichées sur ${r.total}.</p>` : '') + (r.jobs.map((j) => {
        const m = j.match || { score: 0, reasons: [], warnings: [], blockers: [] };
        const salary = j.salaryText || (j.salaryMin || j.salaryMax ? `${Math.round(j.salaryMin || 0) || '?'}–${Math.round(j.salaryMax || 0) || '?'} € ${j.salaryPeriod === 'year' ? '/ an' : ''}` : '');
        return `<article class="card">
          <div class="job-head"><div class="score" title="Pertinence sur 100">${m.score}</div><div>
            <h3>${!j.seenByUser && !j.baseline ? '<span class="chip good">Nouveau</span> ' : ''}${esc(j.title)}</h3>
            <div class="muted">${esc(j.company)} · ${esc(j.location)}${m.distanceKm != null ? ` · ${m.distanceKm} km` : ''}</div>
            <div class="row" style="margin-top:6px;gap:6px"><span class="chip info">${esc(j.sourceLabel)}</span><span class="chip">${esc(CONTRACTS[j.contract] || 'Contrat à vérifier')}</span>${salary ? `<span class="chip">${esc(salary)}</span>` : ''}<span class="chip">Publiée : ${esc(day(j.publishedAt))}</span>${j.byEmail ? '<span class="chip good">Envoi par e-mail possible</span>' : ''}${j.active ? '' : '<span class="chip bad">Retirée</span>'}</div>
          </div></div>
          <details><summary>Pourquoi ce score et description</summary>
            <div class="row" style="gap:6px;margin:8px 0">${m.reasons.map((x) => `<span class="chip good">${esc(x)}</span>`).join('')}${m.warnings.map((x) => `<span class="chip warn">${esc(x)}</span>`).join('')}${m.blockers.map((x) => `<span class="chip bad">${esc(x)}</span>`).join('')}</div>
            <p class="desc">${esc(j.description || 'Description non fournie.')}</p><p class="muted">Détectée : ${esc(when(j.firstSeenAt))} · dernière présence à la source : ${esc(when(j.lastSeenAt))}</p></details>
          <div class="row" style="margin-top:12px;justify-content:flex-end">
            <a class="btn small" href="${link(j.url)}" target="_blank" rel="noopener noreferrer" data-seen="${esc(j.key)}">Annonce d’origine ↗</a>
            ${j.application ? `<a class="btn small" href="#candidatures">${esc(statuses[j.application] || j.application)}</a>` : `<button class="btn small primary" data-prepare="${esc(j.key)}">Préparer ma candidature</button>`}
          </div></article>`;
      }).join('') || '<div class="card"><h2>Aucune offre ici</h2><p class="muted">Vérifiez vos <a href="#situation">critères</a> et vos <a href="#connexions">sources</a>, puis lancez une vérification.</p></div>');
    };
    $('#view').addEventListener('change', load); $('#sort').addEventListener('change', load);
    let timer; $('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 250); });
    $('#sync').addEventListener('click', (e) => syncNow(e.target));
    $('#seen').addEventListener('click', (e) => busy(e.target, async () => { await api('/api/jobs/seen', { all: true }); await refresh(); await load(); }));
    $('#list').addEventListener('click', (e) => {
      const prepare = e.target.closest('[data-prepare]');
      if (prepare) busy(prepare, async () => { await api('/api/applications', { jobKey: prepare.dataset.prepare }); location.hash = '#candidatures'; });
      const seen = e.target.closest('[data-seen]');
      if (seen) api('/api/jobs/seen', { key: seen.dataset.seen }).catch(() => {});
    });
    await load();
  },

  // ---------- applications ----------
  async candidatures(main) {
    const r = await api('/api/applications');
    const byId = new Map(r.applications.map((a) => [a.id, a]));
    main.innerHTML = head('Candidatures', `Dernière lecture de la boîte mail : ${when(overview.mail.lastCheckAt)}`, '<button class="btn primary" id="mail">Relever les réponses</button>') + `<div class="stack">
      ${r.toReview.map((m) => `<div class="card stack" data-message="${esc(m.id)}"><div><span class="chip warn">À rattacher</span> <b>${esc(m.subject)}</b><div class="muted">${esc(m.fromName)} &lt;${esc(m.fromEmail)}&gt; · ${esc(when(m.date))} · ${esc(r.categories[m.category])}</div></div><p class="desc">${esc(m.text)}</p>
        <div class="row"><select style="flex:1">${options(Object.fromEntries(r.applications.map((a) => [a.id, `${a.job.company} — ${a.job.title}`])), m.suggested)}</select><button class="btn small primary" data-link>Rattacher</button><button class="btn small" data-ignore>Ignorer</button></div></div>`).join('')}
      <select id="filter" style="width:auto;justify-self:start">${options({ '': 'Tous les statuts', ...r.statuses }, '')}</select>
      ${r.applications.map((a) => `<article class="card" data-app="${esc(a.id)}" data-status="${esc(a.status)}">
        <div class="job-head"><div><h3>${esc(a.job.title)}</h3><div class="muted">${esc(a.job.company)} · ${esc(a.job.location)} · ${esc(a.job.source)}</div>
          <div class="row" style="margin-top:6px;gap:6px"><span class="chip ${STATUS_CHIP[a.status]}">${esc(r.statuses[a.status])}</span><span class="chip">${a.sentAt ? `Envoyée le ${esc(day(a.sentAt))} ${a.method === 'auto' ? '(automatique)' : ''}` : `Préparée le ${esc(day(a.createdAt))}`}</span></div></div>
          <select style="width:auto" data-set-status>${options(r.statuses, a.status)}</select></div>
        ${(a.replies || []).slice().reverse().map((m) => `<div class="note" style="margin-top:12px"><b>${esc(r.categories[m.category])}</b> · ${esc(m.subject)}<br><span class="muted">${esc(m.from)} · ${esc(when(m.date))}</span><details><summary>Lire l’extrait</summary><p class="desc">${esc(m.excerpt)}</p></details></div>`).join('')}
        ${a.sentAt ? '' : `<p class="muted" style="margin-top:10px">${esc(a.channel.reason)}</p>`}
        <details><summary>Lettre de motivation ${a.letterMode === 'ai' ? '(IA)' : '(modèle)'}</summary><textarea rows="13" data-letter style="margin:8px 0">${esc(a.letter)}</textarea><div class="row"><button class="btn small" data-save>Enregistrer</button><button class="btn small" data-copy>Copier</button></div></details>
        <details><summary>Historique</summary><ul class="muted">${a.history.map((h) => `<li>${esc(when(h.at))} — ${esc(r.statuses[h.status] || h.status)} : ${esc(h.note)}</li>`).join('')}</ul></details>
        <div class="row" style="margin-top:12px;justify-content:flex-end"><a class="btn small" href="${link(a.job.url)}" target="_blank" rel="noopener noreferrer">Annonce ↗</a>
          ${!a.sentAt && a.applyEmail ? '<button class="btn small primary" data-send>Envoyer par e-mail avec mon CV</button>' : ''}
          ${!a.sentAt && !a.applyEmail ? `<a class="btn small primary" href="${link(a.job.applyUrl)}" target="_blank" rel="noopener noreferrer">Postuler sur le site ↗</a><button class="btn small" data-done>Je l’ai envoyée</button>` : ''}</div>
      </article>`).join('') || '<div class="card"><h2>Aucune candidature</h2><p class="muted">Préparez-en une depuis les <a href="#offres">offres</a>.</p></div>'}
    </div>`;
    $('#mail').addEventListener('click', (e) => busy(e.target, async () => { const x = await api('/api/mail/check', {}); toast(`${x.matched} réponse(s) rattachée(s), ${x.toReview} à vérifier.`); await route(); }));
    $('#filter').addEventListener('change', (e) => $$('[data-app]').forEach((c) => { c.hidden = Boolean(e.target.value) && c.dataset.status !== e.target.value; }));
    $$('[data-app]').forEach((card) => {
      const id = card.dataset.app; const app = byId.get(id); const letter = $('[data-letter]', card);
      const patch = (body) => api(`/api/applications/${id}`, body, 'PATCH');
      $('[data-set-status]', card).addEventListener('change', (e) => busy(null, async () => { await patch({ status: e.target.value }); await route(); }));
      $('[data-save]', card).addEventListener('click', (e) => busy(e.target, async () => { await patch({ letter: letter.value }); toast('Lettre enregistrée.'); }));
      $('[data-copy]', card).addEventListener('click', () => navigator.clipboard?.writeText(letter.value).then(() => toast('Lettre copiée.')) ?? (letter.select(), toast('Copiez avec Ctrl/Cmd + C.')));
      $('[data-done]', card)?.addEventListener('click', (e) => busy(e.target, async () => { await patch({ status: 'envoyee' }); await route(); }));
      $('[data-send]', card)?.addEventListener('click', (e) => {
        if (!confirm(`Envoyer la lettre et votre CV à ${app.applyEmail} ?`)) return;
        busy(e.target, async () => { await patch({ letter: letter.value }); await api(`/api/applications/${id}/send`, {}); toast('Candidature envoyée.'); await route(); });
      });
    });
    $$('[data-message]').forEach((card) => {
      const resolve = (applicationId) => busy(null, async () => { await api('/api/mail/resolve', { id: card.dataset.message, applicationId }); await route(); });
      $('[data-link]', card).addEventListener('click', () => resolve($('select', card).value));
      $('[data-ignore]', card).addEventListener('click', () => resolve(''));
    });
  },

  // ---------- profile ----------
  async profil(main) {
    const p = await api('/api/profile');
    const field = (name, label, extra = '') => `<label>${label}<input name="${name}" value="${esc(p[name])}" ${extra}></label>`;
    const area = (name, label, rows = 3) => `<label class="full">${label}<textarea name="${name}" rows="${rows}">${esc(p[name])}</textarea></label>`;
    main.innerHTML = head('Profil & CV', 'Seules ces informations sont utilisées pour vos candidatures. Rien n’est inventé.') + `<div class="stack">
      <div class="card stack"><div><h2>Mon CV</h2><p class="muted">${p.cvFileName ? `${esc(p.cvFileName)} · <a href="/api/cv">télécharger</a> · ${p.cvTextExtracted ? 'texte lu par l’application' : 'texte non lu : complétez les champs ci-dessous'}` : 'Aucun CV. Format PDF, 5 Mo maximum.'}</p></div><input type="file" id="cv" accept="application/pdf"></div>
      <form class="card grid2" id="profile">
        ${field('firstName', 'Prénom')}${field('lastName', 'Nom')}${field('email', 'E-mail de contact', 'type="email"')}${field('phone', 'Téléphone', 'type="tel"')}${field('city', 'Ville')}${field('availability', 'Disponibilité')}
        ${field('workAuthorization', 'Autorisation de travail')}${field('linkedinUrl', 'LinkedIn ou site')}
        <label class="full">Titre professionnel<input name="headline" value="${esc(p.headline)}"></label>
        ${area('summary', 'Résumé')}${area('experience', 'Expériences', 5)}${area('education', 'Formation et diplômes')}${area('skills', 'Compétences', 2)}
        <div class="full stack"><div><h2>Réponses types</h2><p class="muted">Questions fréquentes des formulaires, à copier.</p></div><div id="answers" class="stack"></div><button type="button" class="btn small" id="add" style="justify-self:start">Ajouter une réponse</button></div>
        <button class="btn primary full">Enregistrer</button>
      </form></div>`;
    const add = (a = { question: '', answer: '' }) => {
      const row = document.createElement('div'); row.className = 'grid2 answer';
      row.innerHTML = `<input placeholder="Question" value="${esc(a.question)}"><textarea rows="2" placeholder="Votre réponse">${esc(a.answer)}</textarea>`;
      $('#answers').append(row);
    };
    p.answers.forEach(add); $('#add').addEventListener('click', () => add());
    $('#cv').addEventListener('change', (e) => busy(null, async () => {
      const file = e.target.files[0]; if (!file) return;
      if (file.size > 5_000_000) throw new Error('CV trop lourd (5 Mo maximum).');
      toast('Import du CV…');
      await api('/api/cv', { name: file.name, data: await fileToBase64(file) });
      await route(); toast('CV importé.');
    }));
    $('#profile').addEventListener('submit', (e) => {
      e.preventDefault();
      busy(e.submitter, async () => {
        const body = Object.fromEntries(new FormData(e.target));
        body.answers = $$('.answer').map((r) => ({ question: $('input', r).value, answer: $('textarea', r).value }));
        await api('/api/profile', body, 'PUT'); toast('Profil enregistré.');
      });
    });
  },

  // ---------- connections ----------
  async connexions(main) {
    const [k, s, log] = await Promise.all([api('/api/keys'), api('/api/settings'), api('/api/sync/log')]);
    const { keys } = k;
    const input = (name, label, value, extra = '') => `<label>${label}<input name="${name}" value="${esc(value)}" ${extra}></label>`;
    const secret = (name, label, has) => `<label>${label}<input name="${name}" type="password" autocomplete="new-password" placeholder="${has ? '•••••• enregistré (laisser vide pour garder)' : ''}"></label>`;
    const state = (ok) => `<span class="chip ${ok ? 'good' : 'warn'}">${ok ? 'Configuré' : 'À configurer'}</span>`;
    const boards = ['greenhouse', 'lever', 'ashby'].flatMap((p) => s.sources[p].boards.map((b) => ({ p, ...b })));
    const last = new Map((log[0]?.sources || []).map((x) => [x.name, x]));
    const result = (name) => { const r = last.get(name); return r ? `<span class="chip ${r.ok ? 'good' : 'bad'}">${r.ok ? `${r.fetched} offres lues` : esc(r.error)}</span>` : ''; };
    const actions = (section) => `<div class="row full"><button class="btn primary">Enregistrer</button><button type="button" class="btn" data-clear="${section}">Effacer</button></div>`;
    main.innerHTML = head('Connexions', 'Vos clés sont chiffrées sur votre serveur et jamais renvoyées au navigateur.') + `<div class="stack">
      <form class="card grid2" data-keys="adzuna"><div class="full"><h2>Adzuna — offres en France ${state(keys.adzuna.appId && keys.adzuna.has_appKey)} ${result('adzuna')}</h2><p class="muted">Gratuit, source recommandée. Créez vos identifiants sur <a href="https://developer.adzuna.com/" target="_blank" rel="noopener">developer.adzuna.com</a> et lisez leurs conditions d’usage.</p></div>
        ${input('appId', 'App ID', keys.adzuna.appId)}${secret('appKey', 'App Key', keys.adzuna.has_appKey)}${actions('adzuna')}</form>
      <div class="card stack"><div><h2>Pages carrières d’entreprises — gratuit, sans clé</h2><p class="muted">Greenhouse, Lever et Ashby. Collez l’adresse de la page carrières (ex. https://jobs.ashbyhq.com/qonto).</p></div>
        <form class="row" id="board"><select name="p" style="width:auto">${options({ greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }, 'greenhouse')}</select><input name="id" placeholder="Adresse ou identifiant" required style="flex:1;min-width:200px"><button class="btn primary">Ajouter</button></form>
        ${boards.map((b) => `<div class="row between"><span>${esc(b.name || b.id)} <span class="muted">${esc(b.p)}</span> ${result(`${b.p}:${b.id}`)}</span><button class="btn small" data-remove="${esc(b.p)}|${esc(b.id)}">Retirer</button></div>`).join('')}</div>
      <form class="card grid2" data-keys="franceTravail"><div class="full"><h2>France Travail ${state(keys.franceTravail.clientId && keys.franceTravail.has_clientSecret)} ${result('franceTravail')}</h2><p class="note warn">L’API Offres d’emploi est actuellement en accès restreint : il faut la demander à France Travail par le formulaire de contact de francetravail.io.</p></div>
        ${input('clientId', 'Identifiant client', keys.franceTravail.clientId)}${secret('clientSecret', 'Clé secrète', keys.franceTravail.has_clientSecret)}${actions('franceTravail')}</form>
      <form class="card grid2" data-keys="ai"><div class="full"><h2>Intelligence artificielle ${state(overview.steps.ai)}</h2><p class="muted">Pour comprendre votre situation et rédiger les lettres. Votre CV et votre description sont envoyés au fournisseur choisi ; certaines offres gratuites (dont Gemini) réutilisent ces données. Un abonnement ChatGPT ne donne pas de clé API.</p></div>
        <label>Fournisseur<select name="provider">${options(Object.fromEntries(Object.entries(k.providers).map(([id, v]) => [id, v.label])), keys.ai.provider || 'groq')}</select><small id="keyLink"></small></label>
        ${secret('key', 'Clé API', keys.ai.has_key)}
        <label>Modèle<input name="model" value="${esc(keys.ai.model)}" list="models" placeholder="Enregistrez la clé, puis « Lister les modèles »"><datalist id="models"></datalist></label>
        <label>Adresse du serveur <small>seulement pour « Autre »</small><input name="baseUrl" value="${esc(keys.ai.baseUrl)}" placeholder="http://192.168.1.10:11434/v1"></label>
        <div class="row full"><button class="btn primary">Enregistrer</button><button type="button" class="btn" id="listModels">Lister les modèles</button><button type="button" class="btn" data-clear="ai">Effacer</button></div></form>
      <form class="card grid2" data-keys="mail"><div class="full"><h2>Boîte mail ${state(keys.mail.has_password)}</h2><p class="muted">Pour envoyer les candidatures et relever les réponses (lecture seule, rien n’est modifié ni supprimé). Avec Gmail, utilisez un <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">mot de passe d’application</a>, jamais votre mot de passe principal.</p><button type="button" class="btn small" id="gmail">Préremplir pour Gmail</button></div>
        ${input('user', 'Adresse e-mail', keys.mail.user, 'type="email"')}${secret('password', 'Mot de passe d’application', keys.mail.has_password)}
        ${input('smtpHost', 'Serveur d’envoi (SMTP)', keys.mail.smtpHost)}${input('smtpPort', 'Port SMTP', keys.mail.smtpPort || '465')}
        ${input('imapHost', 'Serveur de réception (IMAP)', keys.mail.imapHost)}${input('imapPort', 'Port IMAP', keys.mail.imapPort || '993')}${actions('mail')}</form>
      <form class="card grid2" id="auto"><div class="full"><h2>Automatisation</h2><p class="muted">L’envoi automatique concerne uniquement les offres qui demandent une candidature par e-mail, détectées après l’activation. Les formulaires des sites ne sont jamais remplis automatiquement.</p></div>
        <label class="check full"><input type="checkbox" name="autoSend" ${s.automation.autoSend ? 'checked' : ''}> Envoyer automatiquement ma lettre et mon CV, sans me demander à chaque fois</label>
        ${input('minScore', 'Pertinence minimale pour l’envoi (50–100)', s.automation.minScore, 'type="number" min="50" max="100"')}${input('dailyLimit', 'Maximum d’envois par jour (1–20)', s.automation.dailyLimit, 'type="number" min="1" max="20"')}
        <label>Vérifier les offres<select name="interval">${options({ 0: 'Manuellement seulement', 30: 'Toutes les 30 minutes', 60: 'Toutes les heures', 180: 'Toutes les 3 heures', 720: 'Toutes les 12 heures', 1440: 'Une fois par jour' }, s.schedule.enabled ? s.schedule.intervalMinutes : 0)}</select></label>
        ${k.apify ? `<label class="check"><input type="checkbox" name="apify" ${s.sources.apify.enabled ? 'checked' : ''}> Inclure Apify (chaque vérification est facturée)</label>` : ''}
        <button class="btn primary full">Enregistrer</button></form>
    </div>`;

    const settingsPut = async (body) => { await api('/api/settings', body, 'PUT'); };
    $$('[data-keys]').forEach((form) => form.addEventListener('submit', (e) => {
      e.preventDefault();
      busy(e.submitter, async () => { await api(`/api/keys/${form.dataset.keys}`, Object.fromEntries(new FormData(form)), 'PUT'); await route(); toast('Enregistré.'); });
    }));
    $$('[data-clear]').forEach((b) => b.addEventListener('click', () => { if (confirm('Effacer ces identifiants ?')) busy(b, async () => { await api(`/api/keys/${b.dataset.clear}`, { clear: true }, 'PUT'); await route(); }); }));
    const provider = $('[name=provider]');
    const keyLink = () => { const url = k.providers[provider.value].keyUrl; $('#keyLink').innerHTML = url ? `<a href="${link(url)}" target="_blank" rel="noopener">Obtenir une clé ↗</a>` : ''; };
    provider.addEventListener('change', keyLink); keyLink();
    $('#listModels').addEventListener('click', (e) => busy(e.target, async () => {
      const { models } = await api('/api/ai/models');
      $('#models').innerHTML = models.map((m) => `<option value="${esc(m)}">`).join('');
      const field = $('[name=model]'); field.value = ''; field.focus(); toast(`${models.length} modèles : choisissez dans la liste puis enregistrez.`);
    }));
    $('#gmail').addEventListener('click', () => { const f = $('[data-keys=mail]'); f.smtpHost.value = 'smtp.gmail.com'; f.smtpPort.value = '465'; f.imapHost.value = 'imap.gmail.com'; f.imapPort.value = '993'; });
    $('#board').addEventListener('submit', (e) => {
      e.preventDefault();
      busy(e.submitter, async () => { const sources = structuredClone(s.sources); sources[e.target.p.value].boards.push({ id: e.target.id.value }); await settingsPut({ sources }); await route(); toast('Page ajoutée. Lancez une vérification.'); });
    });
    $$('[data-remove]').forEach((b) => b.addEventListener('click', () => busy(b, async () => {
      const [p, id] = b.dataset.remove.split('|'); const sources = structuredClone(s.sources);
      sources[p].boards = sources[p].boards.filter((x) => x.id !== id); await settingsPut({ sources }); await route();
    })));
    $('#auto').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target;
      if (f.autoSend.checked && !s.automation.autoSend && !confirm('Vos candidatures partiront sans validation, avec votre nom et votre CV. Activer ?')) return;
      busy(e.submitter, async () => {
        const interval = Number(f.interval.value);
        await settingsPut({
          automation: { autoSend: f.autoSend.checked, minScore: f.minScore.value, dailyLimit: f.dailyLimit.value },
          schedule: { enabled: interval > 0, intervalMinutes: interval || s.schedule.intervalMinutes },
          ...(f.apify ? { sources: { apify: { enabled: f.apify.checked } } } : {}),
        });
        await route(); toast('Réglages enregistrés.');
      });
    });
  },
};

function renderCriteria(el, c) {
  el.innerHTML = `<form class="card grid2"><div class="full"><h2>Mes critères</h2></div>
    <label class="full">Métiers recherchés <small>séparés par des virgules</small><input name="keywords" value="${esc(c.keywords.join(', '))}" required></label>
    <label class="full">Mots à exclure<input name="excludedKeywords" value="${esc(c.excludedKeywords.join(', '))}"></label>
    <label>Ville<input name="city" value="${esc(c.city)}"></label>
    <label>Rayon<select name="radiusKm">${options({ 5: '5 km', 10: '10 km', 20: '20 km', 30: '30 km', 50: '50 km', 100: '100 km', national: 'Toute la France', ...([5, 10, 20, 30, 50, 100, 'national'].includes(c.radiusKm) ? {} : { [c.radiusKm]: `${c.radiusKm} km` }) }, c.radiusKm)}</select></label>
    <div class="full row">${Object.entries(CONTRACTS).map(([k, v]) => `<label class="check"><input type="checkbox" name="contracts" value="${k}" ${c.contracts.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</div>
    <label>Salaire minimum <small>€ brut par an</small><input type="number" name="salaryMinYearly" value="${esc(c.salaryMinYearly ?? '')}"></label>
    <label>Télétravail<select name="remote">${options({ any: 'Indifférent', remote: 'Complet', hybrid: 'Hybride', onsite: 'Sur site' }, c.remote)}</select></label>
    <label>Expérience<select name="experience">${options({ any: 'Indifférent', junior: 'Débutant', confirme: 'Confirmé', senior: 'Senior' }, c.experience)}</select></label>
    <label>Offres de moins de <small>jours</small><input type="number" name="maxAgeDays" value="${esc(c.maxAgeDays)}"></label>
    <button class="btn primary full">Enregistrer mes critères</button></form>`;
  $('form', el).addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    busy(e.submitter, async () => {
      await api('/api/settings', { criteria: {
        ...Object.fromEntries(new FormData(f)), keywords: split(f.keywords.value), excludedKeywords: split(f.excludedKeywords.value),
        contracts: $$('[name=contracts]:checked', f).map((x) => x.value), radiusKm: f.radiusKm.value === 'national' ? 'national' : Number(f.radiusKm.value),
      } }, 'PUT');
      toast('Critères enregistrés. Lancez une vérification des offres.');
      location.hash = '#accueil';
    });
  });
}

// Browser speech recognition when available, otherwise record and transcribe on the server.
function setupMic(button, area, hint) {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!window.isSecureContext) { button.disabled = true; hint.textContent = 'Le micro exige une adresse en https (ou localhost). Vous pouvez écrire, ou utiliser le micro du clavier de votre téléphone.'; return; }
  let active = null;
  const stopped = () => { active = null; button.classList.remove('rec'); button.textContent = '🎙️ Dicter'; };
  const started = (stop) => { active = stop; button.classList.add('rec'); button.textContent = '■ Arrêter'; };
  const append = (text) => { area.value = `${area.value.trim()} ${text.trim()}`.trim(); };
  const record = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const recorder = new MediaRecorder(stream); const chunks = [];
    recorder.ondataavailable = (e) => chunks.push(e.data);
    recorder.onstop = () => { stream.getTracks().forEach((t) => t.stop()); stopped(); busy(button, async () => { const blob = new Blob(chunks, { type: recorder.mimeType }); append((await api('/api/transcribe', { type: blob.type, data: await fileToBase64(blob) })).text); }); };
    recorder.start(); started(() => recorder.stop());
    setTimeout(() => recorder.state === 'recording' && recorder.stop(), 180_000);
  };
  button.addEventListener('click', async () => {
    if (active) return active();
    try {
      const { stt } = await api('/api/keys');
      if (stt) return await record();
      if (!Recognition) throw new Error('Dictée indisponible ici : branchez Groq ou OpenAI dans « Connexions ».');
      const rec = new Recognition(); rec.lang = 'fr-FR'; rec.continuous = true;
      rec.onresult = (e) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) append(e.results[i][0].transcript); };
      rec.onend = stopped; rec.onerror = (e) => toast(`Micro : ${e.error}`);
      rec.start(); started(() => rec.stop());
      hint.textContent = 'Dictée du navigateur : l’audio peut être traité par son éditeur.';
    } catch (e) { toast(e.message); }
  });
}

// ---------- start ----------
async function start() {
  const session = await api('/api/session');
  if (!session.user) return showAuth(session.signupAllowed);
  overview = await api('/api/overview');
  shell();
  await route();
}
if (localStorage.getItem('jha-theme') === 'dark' || (!localStorage.getItem('jha-theme') && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
window.addEventListener('hashchange', route);
start().catch((e) => toast(e.message));
