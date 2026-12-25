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
/* Durations: "45", "1:30", "20:00", "1:00:00", "20m", "90s", "1h" -> seconds. */
function parseDur(v) {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return null;
  if (t.includes(':')) {
    const parts = t.split(':').map(Number);
    return parts.some(n => !Number.isFinite(n)) ? null : Math.round(parts.reduce((a, n) => a * 60 + n, 0));
  }
  const m = t.match(/^(\d+(?:[.,]\d+)?)\s*(h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)?$/);
  if (!m) return null;
  const n = parseFloat(m[1].replace(',', '.')), u = (m[2] || 's')[0];
  return Math.round(n * (u === 'h' ? 3600 : u === 'm' ? 60 : 1));
}
const fmtSecs = sec => (sec == null ? '—' : sec < 60 ? `${sec}s` : fmtDur(sec * 1000));
const durInput = sec => (sec == null ? '' : sec < 60 ? String(sec) : fmtDur(sec * 1000));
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
    settings: { unit: 'kg', accent: null, defaultRest: 90, sound: true, vibrate: true, keepAwake: true, timerPage: true, lastExport: null },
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
    if (s.status === 'finished' && s.startedAt >= ws && s.startedAt < we) { const k = s.planId || 'free'; c[k] = (c[k] || 0) + 1; }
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
// A session entry; prefilled from the last time this exercise was done (any plan).
function makeEntry(ex, it, extra = false) {
  const prev = lastDone(ex.id);
  const timed = ex.type === 'timed';
  return {
    exerciseId: ex.id, name: ex.name, type: ex.type, rest: ex.rest,
    target: timed ? it.seconds : it.reps,
    ...(extra ? { extra: true } : {}),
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
}

function beginSession(s) {
  state.sessions.push(s);
  state.active = s.id;
  save();
  if (Native) Native.setup(); // ask for notification permission when it is first needed
  go('#/session');
}
const newSession = (planId, planName, entries) => ({
  id: uid(), planId, planName, startedAt: now(), endedAt: null, status: 'active', rest: null, timed: null, entries,
});

function startSession(planId) {
  if (activeSession()) return go('#/session');
  const p = plan(planId);
  if (!p || !p.items.length) return;
  beginSession(newSession(p.id, p.name,
    p.items.filter(it => state.exercises[it.exerciseId]).map(it => makeEntry(state.exercises[it.exerciseId], it))));
}

// A workout not based on a plan; counted separately as "Freestyle".
function startFreestyle() {
  if (activeSession()) return go('#/session');
  beginSession(newSession(null, 'Freestyle', []));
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

/* ---------- timers ---------- */
// rest: { endsAt, total } · timed: { e, s, endsAt, total }; paused adds { paused, remaining }.
const curTimer = s => (s && (s.timed || s.rest)) || null;
const timeLeft = tm => (tm.paused ? tm.remaining : tm.endsAt - now());
const timerFrac = tm => Math.max(0, Math.min(1, timeLeft(tm) / (tm.total || 1)));
function timerLabel(s) {
  if (!s.timed) return 'Rest';
  const e = s.entries[s.timed.e];
  return `${e.name} · set ${s.timed.s + 1} of ${e.sets.length}`;
}
function nextDetail(s, skip) {
  for (const [ei, e] of s.entries.entries()) {
    const i = e.sets.findIndex((x, si) => x.status === 'pending' && !(skip && skip.e === ei && skip.s === si));
    if (i < 0) continue;
    const x = e.sets[i];
    const what = e.type === 'timed' ? fmtSecs(x.seconds) : `${x.reps ?? '—'} reps`;
    return `${e.name} · set ${i + 1} — ${x.weight != null ? `${fmtW(x.weight)} ${unit()} × ` : ''}${what}`;
  }
  return 'All sets done — finish when ready';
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
  if (!totalSets(s)) {
    if (confirm('Nothing logged yet. Discard this workout?')) discardSession(s);
    return;
  }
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

function discardSession(s) {
  state.sessions = state.sessions.filter(x => x.id !== s.id);
  state.active = null;
  save(); go('#/home');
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
  // Our own plugin (android/.../TimerNotificationPlugin.java): ongoing countdown notification.
  const TN = C.registerPlugin ? C.registerPlugin('TimerNotification') : null;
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
  const live = o => (queue = queue.then(async () => {
    if (!TN) return;
    await setup();
    try { await (o ? TN.show(o) : TN.hide()); } catch (e) { console.warn('live timer', e); }
  }));
  return {
    REST_ID, TIMED_ID, setup, schedule, live,
    vibrate: () => H?.vibrate({ duration: 1000 }).catch(() => {}),
    keepAwake: on => (on ? KA?.keepAwake() : KA?.allowSleep())?.catch(() => {}),
  };
})();

// Mirrors the running timer into Android: a live countdown notification plus an exact
// alert notification at the end, whether the app is open, backgrounded or the phone locked.
let nativeKey = '';
function syncNativeTimers() {
  if (!Native) return;
  const s = activeSession(), tm = curTimer(s);
  const key = tm ? `${s.timed ? `t${s.timed.e}.${s.timed.s}` : 'r'}|${tm.paused ? `p${tm.remaining}` : tm.endsAt}` : '';
  if (key === nativeKey) return;
  nativeKey = key;
  if (!tm) { Native.schedule([]); Native.live(null); return; }
  const title = timerLabel(s);
  if (tm.paused) {
    Native.schedule([]);
    Native.live({ title, body: `Paused · ${fmtDur(tm.remaining + 999)} left`, paused: true });
    return;
  }
  const alerts = [];
  if (s.timed) {
    const e = s.entries[s.timed.e];
    alerts.push({ id: Native.TIMED_ID, at: tm.endsAt, title: `${e.name} done`, body: 'Set complete — rest starts now' });
    // The follow-on rest, so it also alerts if the app stays in the background.
    const rest = e.rest ?? state.settings.defaultRest;
    if (rest && pendingCount(s) > 1) alerts.push({ id: Native.REST_ID, at: tm.endsAt + rest * 1000, title: 'Rest over', body: nextDetail(s, s.timed) });
  } else {
    alerts.push({ id: Native.REST_ID, at: tm.endsAt, title: 'Rest over', body: nextDetail(s) });
  }
  Native.schedule(alerts);
  Native.live({ title, body: s.timed ? `After this: ${nextDetail(s, s.timed)}` : `Up next: ${nextDetail(s)}`, endsAt: tm.endsAt });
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
document.addEventListener('visibilitychange', () => { syncWakeLock(); tick(); });
document.addEventListener('resume', () => tick()); // Capacitor app foregrounded

let toastT;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { toastEl.hidden = true; }, 2500);
}

/* ---------- timer loop (timestamp-based) ---------- */
const RING = 2 * Math.PI * 45;
function clearBar() { restbar.hidden = true; restbar.innerHTML = ''; delete restbar.dataset.k; }
function tick() {
  const s = activeSession();
  if (!s) { clearBar(); syncNativeTimers(); return; }
  const t = now();
  let changed = false;
  // Timers that ended >5s ago (app was in background) are settled silently.
  if (s.timed && !s.timed.paused && t >= s.timed.endsAt) {
    const { e, s: si, endsAt, total } = s.timed;
    s.timed = null;
    if (total) s.entries[e].sets[si].seconds = Math.round(total / 1000);
    markDone(s, e, si, endsAt);
    if (t - endsAt < 5000) alertUser();
    changed = true;
  }
  if (s.rest && !s.rest.paused && t >= s.rest.endsAt) {
    const late = t - s.rest.endsAt >= 5000;
    s.rest = null;
    if (!late) alertUser();
    changed = true;
  }
  if (changed) {
    save();
    // Ended naturally: drop the live countdown but leave the delivered alert notification.
    if (Native && !curTimer(s)) { nativeKey = ''; Native.live(null); }
    const r = route()[0];
    if (r === 'timer' && !curTimer(s)) return closeTimer();
    if (r === 'session' || r === 'timer') return render();
  }

  document.querySelectorAll('.js-sw').forEach(el => { el.textContent = fmtDur(t - s.startedAt); });
  const tm = curTimer(s);
  const cd = document.getElementById('timed-left');
  if (cd && s.timed) cd.textContent = fmtDur(timeLeft(s.timed) + 999);
  const tp = document.getElementById('tp-time');
  if (tp && tm) {
    tp.textContent = fmtDur(timeLeft(tm) + 999);
    document.getElementById('tp-ring').style.strokeDashoffset = RING * (1 - timerFrac(tm));
  }
  syncNativeTimers();

  if (!tm || route()[0] === 'timer') { clearBar(); return; }
  const label = s.timed ? esc(s.entries[s.timed.e].name) : 'Rest';
  const k = `${label}|${!!tm.paused}|${!!s.timed}`;
  if (restbar.dataset.k !== k) {
    restbar.dataset.k = k;
    restbar.innerHTML = `<div class="rest-fill"></div>
      <button class="rest-open" data-act="timerOpen" aria-label="Open timer"><span class="muted">${label}${tm.paused ? ' · paused' : ''}</span><strong id="rest-left"></strong></button>
      <button data-act="timerAdd">+15s</button><button data-act="${s.timed ? 'timerDone' : 'timerSkip'}">${s.timed ? 'Done' : 'Skip'}</button>`;
  }
  restbar.hidden = false;
  restbar.querySelector('#rest-left').textContent = fmtDur(timeLeft(tm) + 999);
  restbar.querySelector('.rest-fill').style.transform = `scaleX(${timerFrac(tm)})`;
}
setInterval(tick, 250);

/* ---------- routing ---------- */
const route = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/');
function go(h, replace) {
  if (location.hash === h) return render();
  if (replace) { history.replaceState(null, '', h); render(); window.scrollTo(0, 0); }
  else location.hash = h;
}
let timerPushed = false, extraPushed = false, scrollToEnd = false;
window.addEventListener('hashchange', () => {
  if (route()[0] !== 'timer') timerPushed = false;
  render();
  window.scrollTo(0, scrollToEnd ? document.body.scrollHeight : 0);
  scrollToEnd = false;
});
// The timer page sits "on top of" the workout: opening pushes it, closing goes back.
function openTimer(force) {
  if (!force && !state.settings.timerPage) return render();
  if (route()[0] === 'timer') return render();
  timerPushed = route()[0] === 'session';
  location.hash = '#/timer';
}
function closeTimer() {
  if (route()[0] !== 'timer') return render();
  if (timerPushed) { timerPushed = false; history.back(); }
  else go('#/session', true);
}

function render() {
  const [r, a, b] = route();
  let html;
  switch (r) {
    case 'plans': html = vPlans(); break;
    case 'plan': html = vPlan(a); break;
    case 'item': html = vItem(a, b); break;
    case 'session': html = vSession(); break;
    case 'timer': html = vTimer(); break;
    case 'history': html = a ? vSessionDetail(a) : vHistory(); break;
    case 'settings': html = vSettings(); break;
    default: html = vHome();
  }
  applyAccent();
  document.body.classList.toggle('timer-mode', r === 'timer');
  view.innerHTML = html;
  renderNav(r, a);
  tick();
  syncWakeLock();
}

function renderNav(r, a) {
  const s = activeSession();
  const tabs = [
    ['home', '⌂', 'Home'],
    ...(s ? [['session', '●', 'Workout']] : []),
    ['plans', '☰', 'Plans'],
    ['history', '◷', 'History'],
    ['settings', '⚙', 'Settings'],
  ];
  const cur = r === 'timer' || (r === 'item' && a === 'session') ? 'session' : r === 'plan' || r === 'item' ? 'plans' : r;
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
  }).join('') + (c.free ? `<div class="plan-count"><span>Freestyle</span><strong>${c.free}</strong></div>` : '');
  return `<section class="card">
    <div class="row spread"><h2>This week</h2><span class="muted small">${fmtShort(ws)} – ${fmtShort(addDays(ws, 6))}</span></div>
    ${rows}
  </section>`;
}

function vHome() {
  const s = activeSession();
  const last = finished()[0];
  const lastPlan = finished().find(x => x.planId);
  const ready = state.plans.filter(p => p.items.length);
  let next = ready[0];
  if (lastPlan && ready.length > 1) {
    const idx = ready.findIndex(p => p.id === lastPlan.planId);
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
    ).join('') + `<button class="big subtle" data-act="freestyle" style="margin:6px 0">Freestyle workout <span class="small" style="opacity:.75">· not from a plan</span></button>`;
  }
  return `<h1>Workout</h1>
    ${body}
    ${weekCard()}
    ${last ? `<p class="muted small">Last: ${esc(last.planName)} on ${fmtDate(last.startedAt)}</p>` : ''}
    ${backupDue ? `<p class="small"><a href="#/settings">Back up your data</a> <span class="muted">— last backup ${state.settings.lastExport ? fmtDate(state.settings.lastExport) : 'never'}</span></p>` : ''}`;
}

function itemSummary(it, ex) {
  const reps = ex.type === 'timed' ? fmtSecs(it.seconds) : `${it.reps}`;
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

// Exercise form. planId 'session' = add a one-off exercise to the workout in progress.
function vItem(planId, itemId) {
  const sessionMode = planId === 'session';
  const s = sessionMode ? activeSession() : null;
  if (sessionMode && !s) return `<p>No workout in progress. <a href="#/home">Home</a></p>`;
  const p = sessionMode ? plan(s.planId) : plan(planId);
  if (!sessionMode && !p) return `<p>Plan not found.</p>`;
  const it = sessionMode || itemId === 'new' ? null : p.items.find(i => i.id === itemId);
  const ex = it ? state.exercises[it.exerciseId] : null;
  const type = ex?.type || 'reps';
  const shared = ex ? usedIn(ex.id).filter(x => x.id !== p.id) : [];
  const existing = Object.values(state.exercises).sort((a, b) => a.name.localeCompare(b.name));
  return `<p><a href="${sessionMode ? '#/session' : `#/plan/${p.id}`}">‹ ${sessionMode ? 'Workout' : esc(p.name)}</a></p>
    <h1>${sessionMode ? 'Add to this workout' : it ? 'Edit exercise' : 'Add exercise'}</h1>
    ${sessionMode ? `<p class="muted small">A one-off: logged in this workout${p ? `, without changing ${esc(p.name)}` : ''}.</p>` : ''}
    <form id="itemform" data-type="${type}" data-plan="${sessionMode ? 'session' : p.id}" data-item="${it ? it.id : ''}" onsubmit="return false">
      ${!it && existing.length ? `<label class="field"><span>${sessionMode ? "Pick one you've done before" : 'Use an exercise from another plan'}</span>
        <select id="exsel"><option value="">+ New exercise</option>
          ${existing.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</select></label>` : ''}
      <label class="field"><span>Name</span><input id="f-name" required value="${esc(ex?.name)}" placeholder="${sessionMode ? 'e.g. Treadmill' : 'e.g. Leg press'}"></label>
      <div class="seg">
        <label><input type="radio" name="type" value="reps" ${type === 'reps' ? 'checked' : ''}><span>Sets × reps</span></label>
        <label><input type="radio" name="type" value="timed" ${type === 'timed' ? 'checked' : ''}><span>Timed</span></label>
      </div>
      <div class="grid2">
        <label class="field"><span>Sets</span><input id="f-sets" inputmode="numeric" value="${it?.sets ?? (sessionMode ? 1 : 3)}"></label>
        <label class="field only-reps"><span>Target reps</span><input id="f-reps" inputmode="numeric" value="${it?.reps ?? 10}"></label>
        <label class="field only-timed"><span>Time per set</span><input id="f-secs" placeholder="60, 1:30, 20m" value="${it?.seconds != null ? durInput(it.seconds) : '60'}"></label>
        <label class="field"><span>${sessionMode ? 'Weight' : 'Starting weight'} (${unit()})</span><input id="f-weight" inputmode="decimal" placeholder="optional" value="${it?.weight ?? ''}"></label>
        <label class="field"><span>Rest after set (s)</span><input id="f-rest" inputmode="numeric" value="${ex?.rest ?? state.settings.defaultRest}"></label>
      </div>
      <label class="field"><span>Machine settings & notes</span>
        <textarea id="f-notes" placeholder="Seat 4, back pad 2, pin at 7, neutral grip…">${esc(ex?.notes)}</textarea></label>
      ${sessionMode && p ? `<label class="toggle"><span>Also add to ${esc(p.name)} for next time</span><input type="checkbox" id="f-addplan"></label>` : ''}
      <p class="muted small">${sessionMode ? 'Picking one you\'ve done before starts from your last weights.' : 'After your first session, each set starts from the weight you last logged.'}${shared.length ? ` <br>Shared with ${shared.map(x => esc(x.name)).join(', ')} — name, settings and weight history are shared.` : ''}</p>
      <button class="primary big" data-act="saveItem">${sessionMode ? 'Add to workout' : 'Save'}</button>
    </form>`;
}

function lastLine(exId) {
  const l = lastDone(exId);
  if (!l) return '';
  const parts = l.sets.map(x => x.seconds != null ? `${x.weight != null ? fmtW(x.weight) + '×' : ''}${fmtSecs(x.seconds)}` : `${fmtW(x.weight)}×${x.reps ?? '—'}`);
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
        ? `<span class="unit" data-u=""><input class="num" data-set data-e="${ei}" data-s="${si}" data-field="seconds" value="${durInput(x.seconds)}" aria-label="Time"></span>`
        : `<span class="unit" data-u="reps"><input class="num" inputmode="numeric" data-set data-e="${ei}" data-s="${si}" data-field="reps" value="${x.reps ?? ''}" aria-label="Reps"></span>`;
      let main, action;
      if (running) {
        main = `<button class="countdown" id="timed-left" data-act="timerOpen" aria-label="Open timer"></button>`;
        action = `<button class="check primary" data-act="timerDone" aria-label="Stop">■</button>`;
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
    const canRemove = e.extra && !e.sets.some(x => x.status === 'done');
    return `<section class="card ex ${complete ? 'complete' : ''}">
      <div class="row spread"><h2>${esc(e.name)} ${e.extra ? '<span class="tag">extra</span>' : ''}</h2>
        <span class="row"><span class="muted small">${e.sets.length} × ${timed ? fmtSecs(e.target) : e.target}${e.rest ? ` · rest ${e.rest}s` : ''}</span>
        ${canRemove ? `<button class="icon danger" data-act="removeEntry" data-e="${ei}" aria-label="Remove from workout">✕</button>` : ''}</span></div>
      <div class="notes ${notes ? '' : 'empty'}" data-act="editNotes" data-ex="${e.exerciseId}">${notes ? '⚙ ' + esc(notes) : '+ Add machine settings'}</div>
      ${lastLine(e.exerciseId)}
      <div class="set-head"><span>#</span><span>${unit()}</span><span>${timed ? 'time' : 'reps'}</span><span></span><span></span></div>
      <div class="sets">${sets}</div>
    </section>`;
  }).join('');
  return `<div class="session-head">
      <div class="row spread"><div><strong>${esc(s.planName)}</strong> <span class="muted small">${done}/${total} sets</span></div>
        <span class="sw js-sw"></span>
        <button class="primary" data-act="finish">Finish</button></div>
      <div class="progress"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>
    </div>
    ${entries || `<section class="card"><p class="muted">Nothing logged yet. Add the first exercise you're doing.</p></section>`}
    <button class="big ${entries ? 'subtle' : 'primary'}" data-act="addExtra" style="margin-top:4px">+ Add exercise</button>
    <p style="margin-top:24px"><button class="danger" data-act="discard">Discard workout</button></p>`;
}

function vTimer() {
  const s = activeSession(), tm = curTimer(s);
  if (!tm) return `<div class="timer-page"><div></div><p class="muted">No timer running.</p><a class="btn big" href="#/session">Back to workout</a></div>`;
  const timed = !!s.timed;
  return `<div class="timer-page ${tm.paused ? 'paused' : ''}">
    <div class="tp-top"><button data-act="timerMin">⌄ Workout</button><span class="sw js-sw muted"></span></div>
    <div class="tp-label">${esc(timerLabel(s))}</div>
    <div class="tp-ring">
      <svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45" class="track"/>
        <circle cx="50" cy="50" r="45" class="prog" id="tp-ring" style="stroke-dasharray:${RING};stroke-dashoffset:${RING * (1 - timerFrac(tm))}"/></svg>
      <div class="tp-time" id="tp-time" role="timer">${fmtDur(timeLeft(tm) + 999)}</div>
      ${tm.paused ? '<div class="tp-paused">Paused</div>' : ''}
    </div>
    <div class="tp-next"><span class="muted small">${timed ? 'After this' : 'Up next'}</span><br>${esc(nextDetail(s, s.timed))}</div>
    <div class="tp-btns">
      <button data-act="timerSub">−15s</button>
      <button data-act="timerPause">${tm.paused ? '▶ Resume' : '❚❚ Pause'}</button>
      <button data-act="timerAdd">+15s</button>
    </div>
    <button class="primary big" data-act="${timed ? 'timerDone' : 'timerSkip'}">${timed ? 'Done — stop timer' : 'Skip rest'}</button>
  </div>`;
}

function vHistory() {
  const list = finished();
  const ws = weekStart(now());
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(ws, -7 * i));
  const anyFree = state.sessions.some(x => x.status === 'finished' && !x.planId);
  const table = `<table class="weeks"><thead><tr><th>Week of</th>${state.plans.map(p => `<th>${esc(p.name)}</th>`).join('')}${anyFree ? '<th>Free</th>' : ''}</tr></thead>
    <tbody>${weeks.map(w => {
      const c = weekCounts(w);
      return `<tr><td>${fmtShort(w)}</td>${state.plans.map(p => {
        const n = c[p.id] || 0;
        return `<td class="${p.target && n >= p.target ? 'hit' : ''}">${n}${p.target ? `<span class="muted small">/${p.target}</span>` : ''}</td>`;
      }).join('')}${anyFree ? `<td>${c.free || 0}</td>` : ''}</tr>`;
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
    ${s.entries.map(e => `<section class="card"><h2>${esc(e.name)} ${e.extra ? '<span class="tag">extra</span>' : ''}</h2>
      ${e.sets.map((x, i) => `<div class="log-set ${x.status}"><span class="muted">${i + 1}.</span>
        <span>${x.weight != null ? fmtW(x.weight) + ' ' + unit() : 'bodyweight'}</span>
        <span>× ${e.type === 'timed' ? fmtSecs(x.seconds) : (x.reps ?? '—')}</span>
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
      ${tog('timerPage', 'Open timer full screen')}
      ${tog('keepAwake', 'Keep screen on during workout')}
      <button data-act="testAlert">Test alert</button>
      <p class="muted small">${Native
        ? 'A live countdown shows in your notifications, and you get an alert when a timer ends, even with the phone locked.'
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
  freestyle: startFreestyle,
  toggle: el => {
    const { s, e, si, set } = sessionSet(el);
    if (!set) return;
    if (set.status === 'done') { set.status = 'pending'; delete set.doneAt; save(); return render(); }
    markDone(s, e, si);
    save();
    if (s.rest) openTimer(); else render();
  },
  skip: el => { const { set } = sessionSet(el); if (set) { set.status = 'skipped'; save(); render(); } },
  unskip: el => { const { set } = sessionSet(el); if (set) { set.status = 'pending'; save(); render(); } },
  timedStart: el => {
    const { s, e, si, set } = sessionSet(el);
    if (!set) return;
    const secs = set.seconds || s.entries[e].target || 60;
    s.rest = null;
    s.timed = { e, s: si, endsAt: now() + secs * 1000, total: secs * 1000 };
    save(); openTimer();
  },
  timerDone: () => { // stop a timed set early; logs the time actually done
    const s = activeSession();
    if (!s || !s.timed) return;
    const { e, s: si, total } = s.timed;
    const elapsed = (total || 0) - Math.max(0, timeLeft(s.timed));
    s.timed = null;
    s.entries[e].sets[si].seconds = Math.max(1, Math.round(elapsed / 1000));
    markDone(s, e, si);
    save();
    if (s.rest) openTimer(); else closeTimer();
  },
  timerSkip: () => { const s = activeSession(); if (s) { s.rest = null; save(); closeTimer(); } },
  timerAdd: () => {
    const tm = curTimer(activeSession());
    if (!tm) return;
    if (tm.paused) tm.remaining += 15000; else tm.endsAt += 15000;
    tm.total = (tm.total || 0) + 15000;
    save(); render();
  },
  timerSub: () => {
    const tm = curTimer(activeSession());
    if (!tm) return;
    if (tm.paused) tm.remaining = Math.max(1000, tm.remaining - 15000);
    else tm.endsAt = Math.max(now() + 1000, tm.endsAt - 15000);
    save(); render();
  },
  timerPause: () => {
    const tm = curTimer(activeSession());
    if (!tm) return;
    if (tm.paused) { tm.endsAt = now() + tm.remaining; delete tm.paused; delete tm.remaining; }
    else { tm.remaining = Math.max(0, tm.endsAt - now()); tm.paused = true; }
    save(); render();
  },
  timerOpen: () => openTimer(true),
  timerMin: () => closeTimer(),
  addExtra: () => { extraPushed = route()[0] === 'session'; location.hash = '#/item/session/new'; },
  removeEntry: el => {
    const s = activeSession(), i = +el.dataset.e, e = s?.entries[i];
    if (!e || !confirm(`Remove ${e.name} from this workout?`)) return;
    s.entries.splice(i, 1);
    if (s.timed) { if (s.timed.e === i) s.timed = null; else if (s.timed.e > i) s.timed.e--; }
    save(); render();
  },
  finish: finishSession,
  discard: () => {
    const s = activeSession();
    if (s && confirm('Discard this workout? Nothing from it will be saved.')) discardSession(s);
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
    const sessionMode = form.dataset.plan === 'session';
    const s = sessionMode ? activeSession() : null;
    if (sessionMode && !s) return go('#/home');
    const p = sessionMode ? plan(s.planId) : plan(form.dataset.plan);
    const it = !sessionMode && p ? p.items.find(i => i.id === form.dataset.item) : null;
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
      seconds: type === 'timed' ? Math.max(1, parseDur(val('f-secs')) || 60) : null,
      weight: num(val('f-weight')),
    };
    if (sessionMode) {
      s.entries.push(makeEntry(ex, data, true));
      if (p && document.getElementById('f-addplan')?.checked && !p.items.some(i => i.exerciseId === ex.id)) {
        p.items.push({ id: uid(), ...data });
      }
      save();
      scrollToEnd = true;
      if (extraPushed) { extraPushed = false; return history.back(); }
      return go('#/session', true);
    }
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
    const f = el.dataset.field, old = set[f], v = f === 'seconds' ? parseDur(el.value) : num(el.value);
    set[f] = v;
    if (f === 'seconds') el.value = durInput(v);
    // Carry the new value forward to later unticked sets that still had the old value.
    const sets = s.entries[e].sets;
    for (let j = si + 1; j < sets.length; j++) {
      if (sets[j].status === 'pending' && sets[j][f] === old) {
        sets[j][f] = v;
        const inp = view.querySelector(`[data-set][data-e="${e}"][data-s="${j}"][data-field="${f}"]`);
        if (inp) inp.value = f === 'seconds' ? durInput(v) : (v ?? '');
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
