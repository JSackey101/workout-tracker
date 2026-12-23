'use strict';

/* ============================================================
   Workout Tracker — offline, single-user, data in localStorage.
   Spec: _bmad-output/specs/spec-workout-tracker/SPEC.md
   ============================================================ */

const KEY = 'workout-tracker-v1';
const SCHEMA = 1;

const view = document.getElementById('view');
const nav = document.getElementById('nav');
const restbar = document.getElementById('restbar');
const toastEl = document.getElementById('toast');
const importInput = document.getElementById('importfile');

/* ---------- utils ---------- */
const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);
const now = () => Date.now();
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function num(v) {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
function fmtDur(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
const fmtDate = ts => new Date(ts).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const fmtShort = ts => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const fmtTime = ts => new Date(ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const fmtW = w => (w == null ? '—' : String(+w.toFixed(2)));

/* Weeks run Monday–Sunday, local time. */
function weekStart(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}
function addDays(ts, n) { const d = new Date(ts); d.setDate(d.getDate() + n); return d.getTime(); }

/* ---------- accent colour ---------- */
// null = theme default (lime in dark mode, olive in light mode).
const ACCENTS = [['Lime', null], ['Orange', '#ff7a1a'], ['Sky', '#38bdf8'], ['Pink', '#ff4fa3'], ['Violet', '#a78bfa'], ['Teal', '#2dd4bf']];
function inkFor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const lin = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const L = 0.2126 * lin(n >> 16) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.179 ? '#121212' : '#ffffff';
}
function applyAccent() {
  const st = document.documentElement.style, c = state.settings.accent;
  if (c && /^#[0-9a-f]{6}$/i.test(c)) { st.setProperty('--accent', c); st.setProperty('--accent-ink', inkFor(c)); }
  else { st.removeProperty('--accent'); st.removeProperty('--accent-ink'); }
}

/* ---------- state ---------- */
function defaultState() {
  return {
    version: SCHEMA,
    exercises: {},
    plans: [
      { id: uid(), name: 'Plan A', target: null, items: [] },
      { id: uid(), name: 'Plan B', target: null, items: [] },
    ],
    sessions: [],
    settings: { unit: 'kg', accent: null, defaultRest: 90, sound: true, vibrate: true, keepAwake: true, lastExport: null },
    active: null,
  };
}
function migrate(s) {
  const d = defaultState();
  s.settings = { ...d.settings, ...(s.settings || {}) };
  s.exercises = s.exercises || {};
  s.plans = Array.isArray(s.plans) ? s.plans : d.plans;
  s.sessions = Array.isArray(s.sessions) ? s.sessions : [];
  if (!s.sessions.some(x => x.id === s.active && x.status === 'active')) s.active = null;
  s.version = SCHEMA;
  return s;
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (e) { console.error(e); }
  return defaultState();
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('Could not save — storage blocked or full'); }
}
let state = load();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

const plan = id => state.plans.find(p => p.id === id);
const activeSession = () => state.sessions.find(s => s.id === state.active && s.status === 'active') || null;
const finished = () => state.sessions.filter(s => s.status === 'finished').sort((a, b) => b.startedAt - a.startedAt);
const unit = () => state.settings.unit;

function weekCounts(ws) {
  const we = addDays(ws, 7), c = {};
  for (const s of state.sessions) {
    if (s.status === 'finished' && s.startedAt >= ws && s.startedAt < we) c[s.planId] = (c[s.planId] || 0) + 1;
  }
  return c;
}

/* Most recent done sets for an exercise (shared across plans). */
function lastDone(exId) {
  for (const s of finished()) {
    for (const e of s.entries) {
      if (e.exerciseId !== exId) continue;
      const d = e.sets.filter(x => x.status === 'done');
      if (d.length) return { sets: d, at: s.startedAt };
    }
  }
  return null;
}
function usedIn(exId) { return state.plans.filter(p => p.items.some(i => i.exerciseId === exId)); }

/* ---------- session logic ---------- */
function startSession(planId) {
  if (activeSession()) return go('#/session');
  const p = plan(planId);
  if (!p || !p.items.length) return;
  const s = {
    id: uid(), planId: p.id, planName: p.name,
    startedAt: now(), endedAt: null, status: 'active', rest: null, timed: null,
    entries: p.items.filter(it => state.exercises[it.exerciseId]).map(it => {
      const ex = state.exercises[it.exerciseId];
      const prev = lastDone(ex.id);
      const timed = ex.type === 'timed';
      return {
        exerciseId: ex.id, name: ex.name, type: ex.type, rest: ex.rest,
        target: timed ? it.seconds : it.reps,
        sets: Array.from({ length: it.sets }, (_, i) => {
          const pr = prev ? prev.sets[Math.min(i, prev.sets.length - 1)] : null;
          return {
            weight: pr && pr.weight != null ? pr.weight : (it.weight ?? null),
            reps: timed ? null : (pr && pr.reps != null ? pr.reps : it.reps),
            seconds: timed ? it.seconds : null,
            status: 'pending',
          };
        }),
      };
    }),
  };
  state.sessions.push(s);
  state.active = s.id;
  save();
  if (Native) Native.setup(); // ask for notification permission when it is first needed
  go('#/session');
}

const pendingCount = s => s.entries.reduce((n, e) => n + e.sets.filter(x => x.status === 'pending').length, 0);
const totalSets = s => s.entries.reduce((n, e) => n + e.sets.length, 0);
const doneCount = s => s.entries.reduce((n, e) => n + e.sets.filter(x => x.status === 'done').length, 0);

function startRest(s, e, from = now()) {
  if (!pendingCount(s)) { s.rest = null; return; }
  const secs = s.entries[e].rest ?? state.settings.defaultRest;
  if (!secs) { s.rest = null; return; }
  s.rest = { endsAt: from + secs * 1000, total: secs * 1000 };
}

function markDone(s, e, si, at = now()) {
  s.entries[e].sets[si].status = 'done';
  s.entries[e].sets[si].doneAt = at;
  startRest(s, e, at);
}

function nextUp(s) {
  for (const e of s.entries) {
    const i = e.sets.findIndex(x => x.status === 'pending');
    if (i >= 0) return `Next: ${e.name} · set ${i + 1}`;
  }
  return 'Next set';
}

function finishSession() {
  const s = activeSession();
  if (!s) return;
  const p = pendingCount(s);
  const msg = p ? `${p} set${p > 1 ? 's' : ''} not done — they'll be logged as skipped. Finish workout?` : 'Finish workout?';
  if (!confirm(msg)) return;
  s.entries.forEach(e => e.sets.forEach(x => { if (x.status === 'pending') x.status = 'skipped'; }));
  s.status = 'finished';
  s.endedAt = now();
  s.rest = null;
  s.timed = null;
  state.active = null;
  save();
  go('#/history/' + s.id);
}

/* ---------- native (Android app via Capacitor) ---------- */
// null in the browser. In the app, timers that end while it is in the
// background are delivered as scheduled system notifications.
const Native = (() => {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform || !C.isNativePlatform()) return null;
  const LN = window.capacitorLocalNotifications?.LocalNotifications;
  const H = window.capacitorHaptics?.Haptics;
  const KA = window.capacitorKeepAwake?.KeepAwake;
  const REST_ID = 1001, TIMED_ID = 1002;
  let ready = null, exact = false;
  const setup = () => {
    if (!ready && LN) ready = (async () => {
      try {
        const p = await LN.checkPermissions();
        if (p.display !== 'granted') await LN.requestPermissions();
        await LN.createChannel({ id: 'timers', name: 'Workout timers', description: 'Rest and timed-set alerts', importance: 5, visibility: 1, vibration: true });
        // Only ask for exact alarms if already allowed; otherwise the plugin would open
        // the settings screen the moment the app is backgrounded. USE_EXACT_ALARM grants it.
        exact = (await LN.checkExactNotificationSetting()).exact_alarm === 'granted';
      } catch (e) { console.warn('notifications setup', e); }
    })();
    return ready;
  };
  let queue = Promise.resolve();
  const schedule = list => (queue = queue.then(async () => {
    if (!LN) return;
    await setup();
    try {
      await LN.cancel({ notifications: [{ id: REST_ID }, { id: TIMED_ID }] });
      const n = list.filter(x => x.at > now() + 500).map(x => ({
        id: x.id, title: x.title, body: x.body, channelId: 'timers',
        schedule: { at: new Date(x.at), allowWhileIdle: true }, isExactNotification: exact,
      }));
      if (n.length) await LN.schedule({ notifications: n });
    } catch (e) { console.warn('notifications schedule', e); }
  }));
  return {
    REST_ID, TIMED_ID, setup, schedule,
    vibrate: () => H?.vibrate({ duration: 700 }).catch(() => {}),
    keepAwake: on => (on ? KA?.keepAwake() : KA?.allowSleep())?.catch(() => {}),
  };
})();

function syncNativeTimers(hidden) {
  if (!Native) return;
  const s = activeSession();
  if (!hidden || !s) { Native.schedule([]); return; }
  const list = [];
  if (s.rest) list.push({ id: Native.REST_ID, at: s.rest.endsAt, title: 'Rest over', body: nextUp(s) });
  if (s.timed) list.push({ id: Native.TIMED_ID, at: s.timed.endsAt, title: `${s.entries[s.timed.e].name} done`, body: 'Timed set complete' });
  Native.schedule(list);
}

/* ---------- alerts ---------- */
let actx = null;
function unlockAudio() {
  if (!actx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (C) actx = new C();
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
document.addEventListener('pointerdown', unlockAudio, { passive: true });
function beep() {
  if (!actx) return;
  const t0 = actx.currentTime;
  [0, 0.25, 0.5].forEach((d, i) => {
    const o = actx.createOscillator(), g = actx.createGain();
    o.frequency.value = i === 2 ? 1320 : 880;
    o.connect(g); g.connect(actx.destination);
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.5, t0 + d + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.2);
    o.start(t0 + d); o.stop(t0 + d + 0.22);
  });
}
function alertUser() {
  if (state.settings.sound) beep();
  if (state.settings.vibrate) {
    if (Native) Native.vibrate();
    else if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
  }
  document.body.classList.remove('flash');
  void document.body.offsetWidth;
  document.body.classList.add('flash');
  setTimeout(() => document.body.classList.remove('flash'), 2600);
}

/* Keep the screen on during a workout so timers can alert. */
let wl = null, wantWake = false;
async function syncWakeLock() {
  wantWake = !!activeSession() && state.settings.keepAwake && document.visibilityState === 'visible';
  if (Native) { Native.keepAwake(wantWake); return; }
  try {
    if (wantWake && !wl && 'wakeLock' in navigator) {
      wl = await navigator.wakeLock.request('screen');
      wl.addEventListener('release', () => { wl = null; });
    } else if (!wantWake && wl) {
      const l = wl; wl = null; await l.release();
    }
  } catch (e) { /* not supported or denied */ }
}
document.addEventListener('visibilitychange', () => {
  syncWakeLock();
  tick();
  syncNativeTimers(document.visibilityState !== 'visible');
});
// Capacitor fires these on app background/foreground, possibly before visibility changes.
document.addEventListener('pause', () => syncNativeTimers(true));
document.addEventListener('resume', () => { syncNativeTimers(false); tick(); });

let toastT;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { toastEl.hidden = true; }, 2500);
}

/* ---------- timers (timestamp-based) ---------- */
function tick() {
  const s = activeSession();
  if (!s) { restbar.hidden = true; restbar.innerHTML = ''; return; }
  const t = now();
  let changed = false;
  // Timers that ended >5s ago (app was in background) are settled silently.
  if (s.timed && t >= s.timed.endsAt) {
    const { e, s: si, endsAt } = s.timed;
    s.timed = null;
    markDone(s, e, si, endsAt);
    if (t - endsAt < 5000) alertUser();
    changed = true;
  }
  if (s.rest && t >= s.rest.endsAt) {
    const late = t - s.rest.endsAt >= 5000;
    s.rest = null;
    if (!late) alertUser();
    changed = true;
  }
  if (changed) { save(); if (route()[0] === 'session') return render(); }

  document.querySelectorAll('.js-sw').forEach(el => { el.textContent = fmtDur(t - s.startedAt); });
  const cd = document.getElementById('timed-left');
  if (cd && s.timed) cd.textContent = fmtDur(s.timed.endsAt - t + 999);

  if (!s.rest) { restbar.hidden = true; restbar.innerHTML = ''; return; }
  if (!restbar.firstChild) {
    restbar.innerHTML = `<div class="rest-fill"></div><span class="muted">Rest</span><strong id="rest-left"></strong>
      <button data-act="restAdd">+15s</button><button data-act="restSkip">Skip</button>`;
  }
  restbar.hidden = false;
  const left = s.rest.endsAt - t;
  restbar.querySelector('#rest-left').textContent = fmtDur(left + 999);
  restbar.querySelector('.rest-fill').style.transform = `scaleX(${Math.max(0, Math.min(1, left / s.rest.total))})`;
}
setInterval(tick, 250);

/* ---------- routing ---------- */
const route = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/');
function go(h) { if (location.hash === h) render(); else location.hash = h; }
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

function render() {
  const [r, a, b] = route();
  let html;
  switch (r) {
    case 'plans': html = vPlans(); break;
    case 'plan': html = vPlan(a); break;
    case 'item': html = vItem(a, b); break;
    case 'session': html = vSession(); break;
    case 'history': html = a ? vSessionDetail(a) : vHistory(); break;
    case 'settings': html = vSettings(); break;
    default: html = vHome();
  }
  applyAccent();
  view.innerHTML = html;
  renderNav(r);
  tick();
  syncWakeLock();
}

function renderNav(r) {
  const s = activeSession();
  const tabs = [
    ['home', '⌂', 'Home'],
    ...(s ? [['session', '●', 'Workout']] : []),
    ['plans', '☰', 'Plans'],
    ['history', '◷', 'History'],
    ['settings', '⚙', 'Settings'],
  ];
  const cur = r === 'plan' || r === 'item' ? 'plans' : r;
  nav.innerHTML = tabs.map(([k, i, l]) =>
    `<a href="#/${k}" class="${cur === k ? 'on' : ''} ${k === 'session' ? 'live' : ''}">
       <span class="i">${i}</span>${k === 'session' ? `<span class="js-sw">${l}</span>` : l}</a>`).join('');
}

/* ---------- views ---------- */
function weekCard() {
  const ws = weekStart(now());
  const c = weekCounts(ws);
  const rows = state.plans.map(p => {
    const n = c[p.id] || 0;
    const pct = p.target ? Math.min(100, (n / p.target) * 100) : 0;
    return `<div class="plan-count">
      <span>${esc(p.name)}</span>
      <strong class="${p.target && n >= p.target ? 'hit' : ''}">${n}${p.target ? `<span class="muted small"> / ${p.target}</span>` : ''}</strong>
      ${p.target ? `<div class="bar"><i style="width:${pct}%"></i></div>` : ''}
    </div>`;
  }).join('');
  return `<section class="card">
    <div class="row spread"><h2>This week</h2><span class="muted small">${fmtShort(ws)} – ${fmtShort(addDays(ws, 6))}</span></div>
    ${rows}
  </section>`;
}

function vHome() {
  const s = activeSession();
  const last = finished()[0];
  const ready = state.plans.filter(p => p.items.length);
  let next = ready[0];
  if (last && ready.length > 1) {
    const idx = ready.findIndex(p => p.id === last.planId);
    if (idx >= 0) next = ready[(idx + 1) % ready.length];
  }
  const backupDue = state.sessions.length && (!state.settings.lastExport || now() - state.settings.lastExport > 14 * 864e5);

  let body;
  if (s) {
    body = `<a class="card link resume" href="#/session">
      <div class="row spread"><h2>${esc(s.planName)} in progress</h2><span class="sw js-sw"></span></div>
      <p class="muted">${doneCount(s)} / ${totalSets(s)} sets done — tap to resume</p>
    </a>`;
  } else {
    body = state.plans.map(p => p.items.length
      ? `<button class="big ${next && p.id === next.id ? 'primary' : ''}" data-act="start" data-plan="${p.id}" style="margin:6px 0">
           Start ${esc(p.name)} <span class="small" style="opacity:.75">· ${p.items.length} exercises</span>
         </button>`
      : `<a class="card link" href="#/plan/${p.id}"><strong>${esc(p.name)}</strong> has no exercises yet — <span style="color:var(--accent)">add some</span></a>`
    ).join('');
  }
  return `<h1>Workout</h1>
    ${body}
    ${weekCard()}
    ${last ? `<p class="muted small">Last: ${esc(last.planName)} on ${fmtDate(last.startedAt)}</p>` : ''}
    ${backupDue ? `<p class="small"><a href="#/settings">Back up your data</a> <span class="muted">— last backup ${state.settings.lastExport ? fmtDate(state.settings.lastExport) : 'never'}</span></p>` : ''}`;
}

function itemSummary(it, ex) {
  const reps = ex.type === 'timed' ? `${it.seconds}s` : `${it.reps}`;
  const w = it.weight != null ? ` @ ${fmtW(it.weight)} ${unit()}` : '';
  return `${it.sets} × ${reps}${w}`;
}

function vPlans() {
  return `<h1>Plans</h1>
    ${state.plans.map(p => `<a class="card link" href="#/plan/${p.id}">
      <div class="row spread"><h2>${esc(p.name)}</h2><span class="muted">›</span></div>
      <div class="muted small">${p.items.length} exercises${p.target ? ` · target ${p.target}/week` : ''}</div>
      ${p.items.length ? `<div class="small" style="margin-top:6px">${p.items.map(i => esc(state.exercises[i.exerciseId]?.name)).join(' · ')}</div>` : ''}
    </a>`).join('')}
    <button data-act="addPlan">+ Add plan</button>`;
}

function vPlan(id) {
  const p = plan(id);
  if (!p) return `<p>Plan not found. <a href="#/plans">Back</a></p>`;
  const items = p.items.map((it, i) => {
    const ex = state.exercises[it.exerciseId];
    if (!ex) return '';
    return `<div class="item">
      <a class="grow" href="#/item/${p.id}/${it.id}" style="color:inherit;text-decoration:none">
        <div><strong>${esc(ex.name)}</strong>${ex.type === 'timed' ? ' <span class="muted small">timed</span>' : ''}</div>
        <div class="muted small">${itemSummary(it, ex)}${ex.notes ? ' · ⚙ ' + esc(ex.notes.split('\n')[0]) : ''}</div>
      </a>
      <button class="icon" data-act="itemMove" data-plan="${p.id}" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
      <button class="icon" data-act="itemMove" data-plan="${p.id}" data-i="${i}" data-d="1" ${i === p.items.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      <button class="icon danger" data-act="itemRemove" data-plan="${p.id}" data-i="${i}" aria-label="Remove">✕</button>
    </div>`;
  }).join('');
  return `<p><a href="#/plans">‹ Plans</a></p>
    <div class="grid2">
      <label class="field"><span>Plan name</span><input data-pfield="name" data-plan="${p.id}" value="${esc(p.name)}"></label>
      <label class="field"><span>Weekly target (optional)</span>
        <input data-pfield="target" data-plan="${p.id}" inputmode="numeric" placeholder="none" value="${p.target ?? ''}"></label>
    </div>
    <section class="card">${items || '<p class="muted">No exercises yet.</p>'}</section>
    <a class="btn primary big" href="#/item/${p.id}/new">+ Add exercise</a>
    <p style="margin-top:32px"><button class="danger" data-act="deletePlan" data-plan="${p.id}">Delete plan</button></p>`;
}

function vItem(planId, itemId) {
  const p = plan(planId);
  if (!p) return `<p>Plan not found.</p>`;
  const it = itemId === 'new' ? null : p.items.find(i => i.id === itemId);
  const ex = it ? state.exercises[it.exerciseId] : null;
  const type = ex?.type || 'reps';
  const shared = ex ? usedIn(ex.id).filter(x => x.id !== p.id) : [];
  const existing = Object.values(state.exercises).sort((a, b) => a.name.localeCompare(b.name));
  return `<p><a href="#/plan/${p.id}">‹ ${esc(p.name)}</a></p>
    <h1>${it ? 'Edit exercise' : 'Add exercise'}</h1>
    <form id="itemform" data-type="${type}" data-plan="${p.id}" data-item="${it ? it.id : ''}" onsubmit="return false">
      ${!it && existing.length ? `<label class="field"><span>Use an exercise from another plan</span>
        <select id="exsel"><option value="">+ New exercise</option>
          ${existing.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>` : ''}
      <label class="field"><span>Name</span><input id="f-name" required value="${esc(ex?.name)}" placeholder="e.g. Leg press"></label>
      <div class="seg">
        <label><input type="radio" name="type" value="reps" ${type === 'reps' ? 'checked' : ''}><span>Sets × reps</span></label>
        <label><input type="radio" name="type" value="timed" ${type === 'timed' ? 'checked' : ''}><span>Timed</span></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Sets</span><input id="f-sets" inputmode="numeric" value="${it?.sets ?? 3}"></label>
        <label class="field only-reps"><span>Target reps</span><input id="f-reps" inputmode="numeric" value="${it?.reps ?? 10}"></label>
        <label class="field only-timed"><span>Seconds per set</span><input id="f-secs" inputmode="numeric" value="${it?.seconds ?? 60}"></label>
        <label class="field"><span>Starting weight (${unit()})</span><input id="f-weight" inputmode="decimal" placeholder="optional" value="${it?.weight ?? ''}"></label>
        <label class="field"><span>Rest after set (s)</span><input id="f-rest" inputmode="numeric" value="${ex?.rest ?? state.settings.defaultRest}"></label>
      </div>
      <label class="field"><span>Machine settings & notes</span>
        <textarea id="f-notes" placeholder="Seat 4, back pad 2, pin at 7, neutral grip…">${esc(ex?.notes)}</textarea></label>
      <p class="muted small">After your first session, each set starts from the weight you last logged.${shared.length ? ` <br>Shared with ${shared.map(x => esc(x.name)).join(', ')} — name, settings and weight history are shared.` : ''}</p>
      <button class="primary big" data-act="saveItem">Save</button>
    </form>`;
}

function lastLine(exId) {
  const l = lastDone(exId);
  if (!l) return '';
  const parts = l.sets.map(x => x.seconds != null ? `${x.weight != null ? fmtW(x.weight) + '×' : ''}${x.seconds}s` : `${fmtW(x.weight)}×${x.reps ?? '—'}`);
  return `<div class="muted small">Last (${fmtShort(l.at)}): ${parts.join(', ')}</div>`;
}

function vSession() {
  const s = activeSession();
  if (!s) return `<h1>No workout in progress</h1><p><a href="#/home">Start one from Home</a></p>`;
  const done = doneCount(s), total = totalSets(s);
  const entries = s.entries.map((e, ei) => {
    const ex = state.exercises[e.exerciseId];
    const notes = ex?.notes || '';
    const timed = e.type === 'timed';
    const complete = e.sets.every(x => x.status !== 'pending');
    const sets = e.sets.map((x, si) => {
      const running = s.timed && s.timed.e === ei && s.timed.s === si;
      const w = `<span class="unit" data-u="${unit()}"><input class="num" inputmode="decimal" data-set data-e="${ei}" data-s="${si}" data-field="weight" value="${x.weight ?? ''}" placeholder="—" aria-label="Weight"></span>`;
      const second = timed
        ? `<span class="unit" data-u="s"><input class="num" inputmode="numeric" data-set data-e="${ei}" data-s="${si}" data-field="seconds" value="${x.seconds ?? ''}" aria-label="Seconds"></span>`
        : `<span class="unit" data-u="reps"><input class="num" inputmode="numeric" data-set data-e="${ei}" data-s="${si}" data-field="reps" value="${x.reps ?? ''}" aria-label="Reps"></span>`;
      let main, action;
      if (running) {
        main = `<span class="countdown" id="timed-left"></span>`;
        action = `<button class="check primary" data-act="timedStop" aria-label="Stop">■</button>`;
      } else {
        main = w + second;
        action = timed && x.status !== 'done'
          ? `<button class="check primary" data-act="timedStart" data-e="${ei}" data-s="${si}" aria-label="Start timer">▶</button>`
          : `<button class="check" data-act="toggle" data-e="${ei}" data-s="${si}" aria-label="Done">✓</button>`;
      }
      const skip = x.status === 'pending' && !running
        ? `<button class="skip" data-act="skip" data-e="${ei}" data-s="${si}">skip</button>`
        : x.status === 'skipped' ? `<button class="skip" data-act="unskip" data-e="${ei}" data-s="${si}">undo</button>` : '<span></span>';
      return `<div class="set ${x.status}"><span class="n">${si + 1}</span>${main}${action}${skip}</div>`;
    }).join('');
    return `<section class="card ex ${complete ? 'complete' : ''}">
      <div class="row spread"><h2>${esc(e.name)}</h2>
        <span class="muted small">${e.sets.length} × ${timed ? e.target + 's' : e.target}${e.rest ? ` · rest ${e.rest}s` : ''}</span></div>
      <div class="notes ${notes ? '' : 'empty'}" data-act="editNotes" data-ex="${e.exerciseId}">${notes ? '⚙ ' + esc(notes) : '+ Add machine settings'}</div>
      ${lastLine(e.exerciseId)}
      <div class="set-head"><span>#</span><span>${unit()}</span><span>${timed ? 'sec' : 'reps'}</span><span></span><span></span></div>
      <div class="sets">${sets}</div>
    </section>`;
  }).join('');
  return `<div class="session-head">
      <div class="row spread"><div><strong>${esc(s.planName)}</strong> <span class="muted small">${done}/${total} sets</span></div>
        <span class="sw js-sw"></span>
        <button class="primary" data-act="finish">Finish</button></div>
      <div class="progress"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>
    </div>
    ${entries}
    <p style="margin-top:24px"><button class="danger" data-act="discard">Discard workout</button></p>`;
}

function vHistory() {
  const list = finished();
  const ws = weekStart(now());
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(ws, -7 * i));
  const table = `<table class="weeks"><thead><tr><th>Week of</th>${state.plans.map(p => `<th>${esc(p.name)}</th>`).join('')}</tr></thead>
    <tbody>${weeks.map(w => {
      const c = weekCounts(w);
      return `<tr><td>${fmtShort(w)}</td>${state.plans.map(p => {
        const n = c[p.id] || 0;
        return `<td class="${p.target && n >= p.target ? 'hit' : ''}">${n}${p.target ? `<span class="muted small">/${p.target}</span>` : ''}</td>`;
      }).join('')}</tr>`;
    }).join('')}</tbody></table>`;
  return `<h1>History</h1>
    <section class="card">${table}</section>
    ${list.length ? list.map(s => `<a class="card link" href="#/history/${s.id}">
      <div class="row spread"><strong>${esc(s.planName)}</strong><span class="muted small">${fmtDate(s.startedAt)}</span></div>
      <div class="muted small">${fmtDur(s.endedAt - s.startedAt)} · ${doneCount(s)}/${totalSets(s)} sets</div>
    </a>`).join('') : '<p class="muted">No finished workouts yet.</p>'}`;
}

function vSessionDetail(id) {
  const s = state.sessions.find(x => x.id === id);
  if (!s) return `<p>Workout not found. <a href="#/history">Back</a></p>`;
  return `<p><a href="#/history">‹ History</a></p>
    <h1>${esc(s.planName)}</h1>
    <p class="muted">${fmtDate(s.startedAt)} · ${fmtTime(s.startedAt)} · ${s.endedAt ? fmtDur(s.endedAt - s.startedAt) : 'in progress'} · ${doneCount(s)}/${totalSets(s)} sets</p>
    ${s.entries.map(e => `<section class="card"><h2>${esc(e.name)}</h2>
      ${e.sets.map((x, i) => `<div class="log-set ${x.status}"><span class="muted">${i + 1}.</span>
        <span>${x.weight != null ? fmtW(x.weight) + ' ' + unit() : 'bodyweight'}</span>
        <span>× ${e.type === 'timed' ? (x.seconds ?? '—') + 's' : (x.reps ?? '—')}</span>
        <span>${x.status === 'done' ? '✓' : 'skipped'}</span></div>`).join('')}
    </section>`).join('')}
    ${s.status === 'finished' ? `<p style="margin-top:24px"><button class="danger" data-act="delSession" data-id="${s.id}">Delete this workout</button></p>` : ''}`;
}

function vSettings() {
  const st = state.settings;
  const tog = (k, label) => `<label class="toggle"><span>${label}</span>
    <input type="checkbox" data-setting="${k}" ${st[k] ? 'checked' : ''}></label>`;
  return `<h1>Settings</h1>
    <section class="card">
      <div class="grid2">
        <label class="field"><span>Weight unit</span><select data-setting="unit">
          <option ${st.unit === 'kg' ? 'selected' : ''}>kg</option><option ${st.unit === 'lb' ? 'selected' : ''}>lb</option></select></label>
        <label class="field"><span>Default rest (s)</span><input data-setting="defaultRest" inputmode="numeric" value="${st.defaultRest}"></label>
      </div>
      <div class="field"><span class="muted small">Accent colour</span>
        <div class="swatches">
          ${ACCENTS.map(([n, c]) => `<button class="swatch ${st.accent === c ? 'on' : ''}" data-act="accent" data-c="${c || ''}"
             style="--sw:${c || 'var(--accent-default)'}" aria-label="${n}" title="${n}${c ? '' : ' (default)'}"></button>`).join('')}
          ${(() => { const custom = st.accent && !ACCENTS.some(a => a[1] === st.accent);
            return `<label class="swatch custom ${custom ? 'on' : ''}" style="--sw:${custom ? st.accent : 'transparent'}" title="Custom colour">${custom ? '' : '+'}
              <input type="color" data-setting="accent" value="${st.accent || '#c6f432'}" aria-label="Custom colour"></label>`; })()}
        </div></div>
      ${tog('sound', 'Beep when timer ends')}
      ${tog('vibrate', 'Vibrate when timer ends')}
      ${tog('keepAwake', 'Keep screen on during workout')}
      <button data-act="testAlert">Test alert</button>
      <p class="muted small">${Native
        ? 'If you leave the app or lock the phone, a notification tells you when a timer ends.'
        : "Timers can only alert while the app is open. Keep the screen on so you don't miss the end of a rest. Vibration doesn't work on iPhone."}</p>
    </section>
    <section class="card">
      <h2>Backup</h2>
      <p class="muted small">Your data is stored only on this device. Export a backup regularly, because clearing browser data erases it.
        Last backup: ${st.lastExport ? fmtDate(st.lastExport) : 'never'}.</p>
      <div class="row"><button class="primary" data-act="export">Export backup</button><button data-act="import">Import backup</button></div>
    </section>
    <p class="muted small">${state.sessions.filter(s => s.status === 'finished').length} workouts · ${Object.keys(state.exercises).length} exercises</p>`;
}

/* ---------- actions ---------- */
function sessionSet(el) {
  const s = activeSession();
  if (!s) return {};
  const e = +el.dataset.e, si = +el.dataset.s;
  return { s, e, si, set: s.entries[e]?.sets[si] };
}

const acts = {
  start: el => startSession(el.dataset.plan),
  toggle: el => {
    const { s, e, si, set } = sessionSet(el);
    if (!set) return;
    if (set.status === 'done') { set.status = 'pending'; delete set.doneAt; }
    else markDone(s, e, si);
    save(); render();
  },
  skip: el => { const { set } = sessionSet(el); if (set) { set.status = 'skipped'; save(); render(); } },
  unskip: el => { const { set } = sessionSet(el); if (set) { set.status = 'pending'; save(); render(); } },
  timedStart: el => {
    const { s, e, si, set } = sessionSet(el);
    if (!set) return;
    const secs = set.seconds || s.entries[e].target || 60;
    s.rest = null;
    s.timed = { e, s: si, startedAt: now(), endsAt: now() + secs * 1000 };
    save(); render();
  },
  timedStop: () => {
    const s = activeSession();
    if (!s || !s.timed) return;
    const { e, s: si, startedAt } = s.timed;
    s.timed = null;
    s.entries[e].sets[si].seconds = Math.max(1, Math.round((now() - startedAt) / 1000));
    markDone(s, e, si);
    save(); render();
  },
  restAdd: () => { const s = activeSession(); if (s?.rest) { s.rest.endsAt += 15000; s.rest.total += 15000; save(); tick(); } },
  restSkip: () => { const s = activeSession(); if (s) { s.rest = null; save(); tick(); } },
  finish: finishSession,
  discard: () => {
    const s = activeSession();
    if (!s || !confirm('Discard this workout? Nothing from it will be saved.')) return;
    state.sessions = state.sessions.filter(x => x.id !== s.id);
    state.active = null;
    save(); go('#/home');
  },
  editNotes: el => {
    const ex = state.exercises[el.dataset.ex];
    if (!ex) return;
    const v = prompt(`Machine settings for ${ex.name}`, ex.notes || '');
    if (v === null) return;
    ex.notes = v.trim();
    save(); render();
  },
  addPlan: () => {
    const letter = String.fromCharCode(65 + state.plans.length);
    const p = { id: uid(), name: `Plan ${letter}`, target: null, items: [] };
    state.plans.push(p);
    save(); go('#/plan/' + p.id);
  },
  deletePlan: el => {
    const p = plan(el.dataset.plan);
    if (!p || !confirm(`Delete ${p.name}? Past workouts stay in history.`)) return;
    state.plans = state.plans.filter(x => x.id !== p.id);
    save(); go('#/plans');
  },
  itemMove: el => {
    const p = plan(el.dataset.plan), i = +el.dataset.i, j = i + +el.dataset.d;
    if (!p || j < 0 || j >= p.items.length) return;
    [p.items[i], p.items[j]] = [p.items[j], p.items[i]];
    save(); render();
  },
  itemRemove: el => {
    const p = plan(el.dataset.plan), i = +el.dataset.i;
    const ex = state.exercises[p?.items[i]?.exerciseId];
    if (!p || !confirm(`Remove ${ex?.name || 'exercise'} from ${p.name}? Its history is kept.`)) return;
    p.items.splice(i, 1);
    save(); render();
  },
  saveItem: () => {
    const form = document.getElementById('itemform');
    const p = plan(form.dataset.plan);
    const it = p.items.find(i => i.id === form.dataset.item);
    const val = id => (document.getElementById(id)?.value ?? '').trim();
    const name = val('f-name');
    if (!name) { toast('Give the exercise a name'); return; }
    const type = form.querySelector('input[name=type]:checked').value;
    let ex;
    if (it) ex = state.exercises[it.exerciseId];
    else {
      const sel = val('exsel');
      ex = sel ? state.exercises[sel]
        : Object.values(state.exercises).find(x => x.name.toLowerCase() === name.toLowerCase());
      if (!ex) { ex = { id: uid() }; state.exercises[ex.id] = ex; }
    }
    Object.assign(ex, {
      name, type,
      rest: num(val('f-rest')) ?? state.settings.defaultRest,
      notes: val('f-notes'),
    });
    const data = {
      exerciseId: ex.id,
      sets: Math.max(1, Math.round(num(val('f-sets')) || 3)),
      reps: type === 'reps' ? Math.max(1, Math.round(num(val('f-reps')) || 10)) : null,
      seconds: type === 'timed' ? Math.max(1, Math.round(num(val('f-secs')) || 60)) : null,
      weight: num(val('f-weight')),
    };
    if (it) Object.assign(it, data);
    else p.items.push({ id: uid(), ...data });
    save(); go('#/plan/' + p.id);
  },
  delSession: el => {
    if (!confirm('Delete this workout from history?')) return;
    state.sessions = state.sessions.filter(x => x.id !== el.dataset.id);
    save(); go('#/history');
  },
  accent: el => { state.settings.accent = el.dataset.c || null; save(); render(); },
  testAlert: () => { unlockAudio(); setTimeout(alertUser, 50); },
  export: exportData,
  import: () => importInput.click(),
};

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (!el || !acts[el.dataset.act]) return;
  ev.preventDefault();
  acts[el.dataset.act](el);
});

document.addEventListener('focusin', ev => {
  if (ev.target.matches('input.num')) setTimeout(() => ev.target.select(), 0);
});

document.addEventListener('change', ev => {
  const el = ev.target;
  if (el.matches('[data-set]')) {
    const { s, e, si, set } = sessionSet(el);
    if (!set) return;
    const f = el.dataset.field, old = set[f], v = num(el.value);
    set[f] = v;
    // Carry the new value forward to later unticked sets that still had the old value.
    const sets = s.entries[e].sets;
    for (let j = si + 1; j < sets.length; j++) {
      if (sets[j].status === 'pending' && sets[j][f] === old) {
        sets[j][f] = v;
        const inp = view.querySelector(`[data-set][data-e="${e}"][data-s="${j}"][data-field="${f}"]`);
        if (inp) inp.value = v ?? '';
      }
    }
    save();
  } else if (el.matches('[data-pfield]')) {
    const p = plan(el.dataset.plan);
    if (!p) return;
    if (el.dataset.pfield === 'name') p.name = el.value.trim() || p.name;
    else { const n = Math.round(num(el.value)); p.target = n > 0 ? n : null; el.value = p.target ?? ''; }
    save();
  } else if (el.matches('[data-setting]')) {
    const k = el.dataset.setting;
    if (el.type === 'checkbox') state.settings[k] = el.checked;
    else if (k === 'defaultRest') state.settings[k] = Math.max(0, Math.round(num(el.value) ?? 90));
    else state.settings[k] = el.value;
    save();
    if (k === 'keepAwake') syncWakeLock();
    if (k === 'accent') render();
  } else if (el.id === 'exsel') {
    const ex = state.exercises[el.value];
    const set = (id, v) => { const i = document.getElementById(id); if (i) i.value = v ?? ''; };
    set('f-name', ex?.name);
    set('f-notes', ex?.notes);
    set('f-rest', ex?.rest ?? state.settings.defaultRest);
    const t = ex?.type || 'reps';
    document.querySelector(`input[name=type][value=${t}]`).checked = true;
    document.getElementById('itemform').dataset.type = t;
  } else if (el.name === 'type') {
    document.getElementById('itemform').dataset.type = el.value;
  } else if (el === importInput && el.files[0]) {
    importFile(el.files[0]);
    el.value = '';
  }
});

/* ---------- backup ---------- */
function exportData() {
  state.settings.lastExport = now();
  save();
  const payload = { app: 'workout-tracker', schema: SCHEMA, exportedAt: new Date().toISOString(), data: state };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `workout-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  render();
}

async function importFile(file) {
  try {
    const j = JSON.parse(await file.text());
    const d = j && j.app === 'workout-tracker' ? j.data : null;
    if (!d || typeof d.exercises !== 'object' || !Array.isArray(d.plans) || !Array.isArray(d.sessions)) {
      throw new Error("this isn't a Workout Tracker backup file");
    }
    if (j.schema > SCHEMA) throw new Error('backup is from a newer version of the app');
    const when = j.exportedAt ? fmtDate(Date.parse(j.exportedAt)) : 'unknown date';
    if (!confirm(`Replace ALL data on this device with the backup from ${when}?\n(${d.plans.length} plans, ${d.sessions.length} workouts)`)) return;
    state = migrate(d);
    save();
    toast('Backup restored');
    go('#/home');
  } catch (e) {
    alert('Import failed: ' + e.message);
  }
}

/* ---------- boot ---------- */
render();
if (!Native && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
