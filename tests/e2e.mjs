import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const SP = process.argv[2];
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${SP}/profile`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pend = {};
try {
  let target;
  for (let i = 0; i < 50 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(t => t.type === 'page'); } catch {} }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && pend[d.id]) { pend[d.id](d); delete pend[d.id]; } };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result.result.value; };
  const shot = async name => { const r = await send('Page.captureScreenshot', { format: 'png' }); writeFileSync(`${SP}/shots/${name}.png`, Buffer.from(r.result.data, 'base64')); };
  let fails = 0; const check = (c, msg) => { console.log((c ? 'PASS ' : 'FAIL ') + msg); if (!c) fails++; };

  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await send('Page.navigate', { url: 'http://localhost:8765/' }); await sleep(800);
  await ev(`localStorage.clear(); location.hash=''; location.reload()`); await sleep(800);
  await ev(`window.confirm=()=>true; window.alert=m=>{window.__alert=m}; window.prompt=(m,d)=>'Seat 4, pin 7'; state.settings.timerPage=false; save(); 1`);
  await shot('1-home-empty');

  const addItem = async (planIdx, f) => {
    await ev(`location.hash='#/item/'+state.plans[${planIdx}].id+'/new'`); await sleep(150);
    await ev(`(() => { const f=${JSON.stringify(f)};
      if (f.sel) { const s=document.getElementById('exsel'); s.value=[...s.options].find(o=>o.text===f.sel).value; s.dispatchEvent(new Event('change',{bubbles:true})); }
      for (const [k,v] of Object.entries(f.fields||{})) document.getElementById(k).value=v;
      if (f.type) { const r=document.querySelector('input[name=type][value='+f.type+']'); r.checked=true; r.dispatchEvent(new Event('change',{bubbles:true})); }
      document.querySelector('[data-act=saveItem]').click(); })()`); await sleep(150);
  };
  await addItem(0, { fields: { 'f-name': 'Leg press', 'f-sets': 3, 'f-reps': 10, 'f-weight': 100, 'f-rest': 2, 'f-notes': 'Seat 5' } });
  await addItem(0, { type: 'timed', fields: { 'f-name': 'Plank', 'f-sets': 1, 'f-secs': 2, 'f-rest': 0 } });
  await addItem(1, { sel: 'Leg press', fields: { 'f-sets': 2 } });
  await addItem(1, { fields: { 'f-name': 'Lat pulldown', 'f-sets': 3, 'f-reps': 12, 'f-weight': 45 } });
  check(await ev(`Object.keys(state.exercises).length`) === 3, 'leg press shared, 3 exercises total');
  check(await ev(`state.plans[1].items[0].exerciseId===state.plans[0].items[0].exerciseId`), 'plan B reuses plan A leg press entity');
  await ev(`location.hash='#/plan/'+state.plans[0].id`); await sleep(150);
  await ev(`(()=>{const i=document.querySelector('[data-pfield=target]'); i.value='2'; i.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check(await ev(`state.plans[0].target`) === 2, 'weekly target set on A');
  await shot('2-plan-editor');

  // persistence across reload
  await ev(`location.hash='#/home'; location.reload()`); await sleep(800);
  await ev(`window.confirm=()=>true; window.alert=m=>{window.__alert=m}; window.prompt=(m,d)=>'Seat 4, pin 7'; 1`);
  check(await ev(`state.plans[0].items.length===2 && state.plans[1].items.length===2`), 'plans persist after reload');
  await shot('3-home-ready');

  await ev(`document.querySelector('[data-act=start][data-plan="'+state.plans[0].id+'"]').click()`); await sleep(200);
  check(await ev(`location.hash`) === '#/session', 'session started');
  check(await ev(`document.querySelectorAll('.set').length`) === 4, 'checklist shows 4 sets');
  await ev(`(()=>{const i=document.querySelector('[data-field=weight][data-e="0"][data-s="0"]'); i.value='110'; i.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  check(await ev(`activeSession().entries[0].sets.map(s=>s.weight).join()`) === '110,110,110', 'weight edit carries to later sets');
  await ev(`document.querySelector('[data-act=toggle][data-e="0"][data-s="0"]').click()`); await sleep(300);
  check(await ev(`!document.getElementById('restbar').hidden`), 'rest timer shows after set');
  await shot('4-session-rest');
  await sleep(2300);
  check(await ev(`document.getElementById('restbar').hidden && !activeSession().rest`), 'rest timer expires (timestamp-based)');
  await ev(`document.querySelector('[data-act=editNotes]').click()`);
  check(await ev(`state.exercises[activeSession().entries[0].exerciseId].notes`) === 'Seat 4, pin 7', 'machine settings edited mid-session');
  // reload mid-session
  await ev(`location.reload()`); await sleep(800);
  await ev(`window.confirm=()=>true; window.alert=m=>{window.__alert=m}; 1`);
  check(await ev(`activeSession() && activeSession().entries[0].sets[0].status`) === 'done', 'in-progress session survives reload');
  await ev(`location.hash='#/session'`); await sleep(200);
  await ev(`document.querySelector('[data-act=timedStart]').click()`); await sleep(300);
  check(await ev(`!!document.getElementById('timed-left')`), 'timed countdown running');
  await shot('5-timed');
  await sleep(2200);
  check(await ev(`activeSession().entries[1].sets[0].status`) === 'done', 'timed set auto-completes');
  await ev(`document.querySelector('[data-act=skip]').click()`); await sleep(100);
  await ev(`document.querySelector('[data-act=finish]').click()`); await sleep(300);
  check(await ev(`state.sessions[0].status==='finished' && state.sessions[0].entries[0].sets.filter(s=>s.status==='skipped').length`) === 2, 'finish marks remaining sets skipped');
  await shot('6-summary');
  check(await ev(`weekCounts(weekStart(Date.now()))[state.plans[0].id]`) === 1, 'weekly count A = 1');

  await ev(`location.hash='#/home'`); await sleep(150);
  check(await ev(`document.querySelector('.primary[data-act=start]').dataset.plan===state.plans[1].id`), 'B suggested next after A');
  await ev(`document.querySelector('[data-act=start][data-plan="'+state.plans[1].id+'"]').click()`); await sleep(200);
  check(await ev(`activeSession().entries[0].sets[0].weight`) === 110, 'plan B leg press prefilled from plan A (shared history)');
  await ev(`document.querySelector('[data-act=toggle]').click()`); await sleep(100);
  await ev(`document.querySelector('[data-act=finish]').click()`); await sleep(200);
  await ev(`location.hash='#/home'`); await sleep(150);
  await shot('7-home-week');
  await ev(`location.hash='#/history'`); await sleep(150);
  await shot('8-history');

  // backup round trip
  const before = await ev(`JSON.stringify({p:state.plans,e:state.exercises,s:state.sessions})`);
  await ev(`window.__b = JSON.stringify({app:'workout-tracker',schema:1,exportedAt:new Date().toISOString(),data:state}); localStorage.clear(); state=load(); 1`);
  check(await ev(`state.sessions.length`) === 0, 'data cleared');
  await ev(`importFile(new File([window.__b],'b.json'))`); await sleep(300);
  check(await ev(`JSON.stringify({p:state.plans,e:state.exercises,s:state.sessions})`) === before, 'export → clear → import restores identical data');
  await ev(`importFile(new File(['{"x":1}'],'bad.json'))`); check(/isn't a Workout/.test(await ev('window.__alert')), 'bad backup file rejected');
  await ev(`location.hash='#/settings'`); await sleep(150);
  await shot('9-settings');
  await ev(`document.querySelector('[data-act=accent][data-c="#ff7a1a"]').click()`); await sleep(150);
  check(await ev(`getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`) === '#ff7a1a', 'preset accent applied');
  check(await ev(`getComputedStyle(document.documentElement).getPropertyValue('--accent-ink').trim()`) === '#121212', 'dark ink on bright accent');
  await ev(`(()=>{const i=document.querySelector('input[type=color]'); i.value='#3355aa'; i.dispatchEvent(new Event('change',{bubbles:true}));})()`); await sleep(150);
  check(await ev(`document.documentElement.style.getPropertyValue('--accent-ink')`) === '#ffffff', 'custom dark accent gets white ink');
  await ev(`location.reload()`); await sleep(800);
  check(await ev(`document.documentElement.style.getPropertyValue('--accent')`) === '#3355aa', 'accent persists after reload');
  await ev(`location.hash='#/settings'`); await sleep(150);
  await shot('10-settings-custom');
  await ev(`document.querySelector('[data-act=accent][data-c=""]').click()`); await sleep(150);
  check(await ev(`document.documentElement.style.getPropertyValue('--accent')`) === '', 'reset to default accent');
  // ---- Native (Capacitor) layer with mocked plugins ----
  const mock = `window.__calls=[]; const rec=(n)=>async(o)=>{window.__calls.push([n,o]); return n==='checkPermissions'?{display:'granted'}:n==='checkExactNotificationSetting'?{exact_alarm:'granted'}:{};};
    window.Capacitor={isNativePlatform:()=>true, registerPlugin:(n)=>({show:rec(n+'.show'),hide:rec(n+'.hide')})};
    window.capacitorLocalNotifications={LocalNotifications:Object.fromEntries(['checkPermissions','requestPermissions','createChannel','checkExactNotificationSetting','cancel','schedule'].map(n=>[n,rec(n)]))};
    window.capacitorHaptics={Haptics:{vibrate:rec('vibrate')}};
    window.capacitorKeepAwake={KeepAwake:{keepAwake:rec('keepAwake'),allowSleep:rec('allowSleep')}};`;
  await send('Page.enable');
  const { result: { identifier } } = await send('Page.addScriptToEvaluateOnNewDocument', { source: mock });
  await ev(`location.hash='#/home'; location.reload()`); await sleep(800);
  await ev(`window.confirm=()=>true; 1`);
  const lastCall = name => ev(`JSON.parse(JSON.stringify((__calls.filter(c=>c[0]==='${name}').pop()||[])[1]||null))`);
  check(await ev(`!!Native`), 'native layer active under Capacitor');
  await ev(`document.querySelector('[data-act=start][data-plan="'+state.plans[0].id+'"]').click()`); await sleep(200);
  check(await ev(`__calls.some(c=>c[0]==='createChannel') && __calls.some(c=>c[0]==='keepAwake')`), 'notification channel + keep-awake set up on session start');
  await ev(`state.exercises[activeSession().entries[0].exerciseId].rest=60; activeSession().entries[0].rest=60; document.querySelector('[data-act=toggle]').click()`); await sleep(500);
  const n = (await lastCall('schedule'))?.notifications?.[0];
  const restEnd = await ev('activeSession().rest.endsAt');
  check(n && n.id === 1001 && n.title === 'Rest over' && /Leg press · set 2/.test(n.body) && n.isExactNotification === true && n.channelId === 'timers', 'rest start schedules exact end alert (app open too)');
  check(n && Math.abs(new Date(n.schedule.at).getTime() - restEnd) < 5, 'alert time = rest end');
  const live = await lastCall('TimerNotification.show');
  check(live && live.title === 'Rest' && live.endsAt === restEnd && /Up next/.test(live.body), 'live countdown notification shown');
  await ev(`__calls.length=0; acts.timerPause()`); await sleep(400);
  check(await ev(`__calls.some(c=>c[0]==='cancel') && !__calls.some(c=>c[0]==='schedule')`) && (await lastCall('TimerNotification.show'))?.paused === true, 'pause cancels alert, live shows paused');
  await ev(`acts.timerPause()`); await sleep(400);
  check(Math.abs((await lastCall('TimerNotification.show'))?.endsAt - (await ev('activeSession().rest.endsAt'))) < 5, 'resume reschedules');
  await ev(`__calls.length=0; acts.timerSkip()`); await sleep(400);
  check(await ev(`__calls.some(c=>c[0]==='cancel') && __calls.some(c=>c[0]==='TimerNotification.hide')`), 'skip clears alert and live notification');
  await ev(`activeSession().entries[1].rest=30; document.querySelector('[data-act=timedStart]').click()`); await sleep(500);
  const tn = (await lastCall('schedule'))?.notifications || [];
  check(tn.length === 2 && tn[0].id === 1002 && /Plank done/.test(tn[0].title) && tn[1].id === 1001 && tn[1].schedule && (new Date(tn[1].schedule.at) - new Date(tn[0].schedule.at)) === 30000, 'timed set schedules its end + the follow-on rest');
  await ev(`activeSession().timed.endsAt=Date.now()-100; __calls.length=0; tick()`); await sleep(300);
  check(await ev(`__calls.some(c=>c[0]==='vibrate')`), 'timed end vibrates via Haptics');
  await ev(`activeSession().rest={endsAt:Date.now()-100,total:1000}; __calls.length=0; tick()`); await sleep(300);
  check(await ev(`!__calls.some(c=>c[0]==='cancel') && __calls.some(c=>c[0]==='TimerNotification.hide')`), 'natural end keeps delivered alert, drops live countdown');
  await ev(`activeSession().rest={endsAt:Date.now()-60000,total:1000}; __calls.length=0; tick()`); await sleep(100);
  check(await ev(`!activeSession().rest && !__calls.some(c=>c[0]==='vibrate')`), 'stale rest (ended while away) settles silently');
  await ev(`location.hash='#/session'`); await sleep(100);
  await ev(`document.querySelector('[data-act=discard]').click()`); await sleep(300);
  check(await ev(`__calls.some(c=>c[0]==='allowSleep')`), 'screen allowed to sleep after workout ends');
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });

  // ---- v1.1: timer page, extras, freestyle, durations ----
  await ev(`location.hash='#/home'; location.reload()`); await sleep(800);
  await ev(`window.confirm=()=>true; state.settings.timerPage=true; save(); 1`);
  check(JSON.stringify(await ev(`['20m','1:30','90','1:00:00','1.5h','x'].map(parseDur)`)) === '[1200,90,90,3600,5400,null]', 'duration parsing (20m, 1:30, 90, 1:00:00, 1.5h)');
  await ev(`document.querySelector('[data-act=start][data-plan="'+state.plans[0].id+'"]').click()`); await sleep(200);
  await ev(`document.querySelector('[data-act=toggle]').click()`); await sleep(300);
  check(await ev(`location.hash==='#/timer' && !!document.getElementById('tp-time') && document.body.classList.contains('timer-mode')`), 'ticking a set opens full-screen rest timer');
  await shot('11-timer-page');
  await ev(`document.querySelector('[data-act=timerPause]').click()`); await sleep(200);
  const rem1 = await ev(`activeSession().rest.remaining`); await sleep(1200);
  check(await ev(`activeSession().rest.paused && activeSession().rest.remaining===${rem1} && /Paused/.test(document.body.textContent)`), 'pause freezes the countdown');
  await shot('12-timer-paused');
  await ev(`document.querySelector('[data-act=timerPause]').click()`); await sleep(100);
  const e1 = await ev(`activeSession().rest.endsAt`);
  await ev(`document.querySelector('[data-act=timerAdd]').click()`); await sleep(100);
  check(await ev(`activeSession().rest.endsAt`) - e1 === 15000, '+15s extends rest');
  await ev(`document.querySelector('[data-act=timerSkip]').click()`); await sleep(400);
  check(await ev(`location.hash`) === '#/session' && await ev(`!activeSession().rest`), 'skip closes timer page back to workout');
  await ev(`activeSession().entries[1].sets[0].seconds=1; activeSession().entries[1].rest=0; render(); document.querySelector('[data-act=timedStart]').click()`); await sleep(300);
  check(await ev(`location.hash==='#/timer' && /Plank · set 1 of 1/.test(document.querySelector('.tp-label').textContent)`), 'timed set opens timer page with label');
  await sleep(1600);
  check(await ev(`location.hash==='#/session' && activeSession().entries[1].sets[0].status==='done'`), 'timed set completes and returns to workout');

  await ev(`document.querySelector('[data-act=addExtra]').click()`); await sleep(200);
  check(await ev(`location.hash`) === '#/item/session/new', 'add exercise opens one-off form');
  await ev(`(()=>{document.getElementById('f-name').value='Treadmill'; const r=document.querySelector('input[name=type][value=timed]'); r.checked=true; r.dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('f-sets').value='1'; document.getElementById('f-secs').value='20m'; document.querySelector('[data-act=saveItem]').click();})()`); await sleep(400);
  check(await ev(`location.hash==='#/session' && (e=>e.extra && e.name==='Treadmill' && e.sets[0].seconds===1200)(activeSession().entries.at(-1)) && state.plans[0].items.length===2`), 'one-off extra logged in workout, plan unchanged');
  await ev(`document.querySelector('[data-act=addExtra]').click()`); await sleep(200);
  await ev(`(()=>{document.getElementById('f-name').value='Calf raise'; document.getElementById('f-sets').value='2'; document.getElementById('f-addplan').checked=true; document.querySelector('[data-act=saveItem]').click();})()`); await sleep(400);
  check(await ev(`state.plans[0].items.length===3 && activeSession().entries.at(-1).name==='Calf raise'`), '"also add to plan" adds it to the plan');
  await shot('13-session-extras');
  const nEnt = await ev(`activeSession().entries.length`);
  await ev(`document.querySelector('[data-act=removeEntry]').click()`); await sleep(200);
  check(await ev(`activeSession().entries.length`) === nEnt - 1, 'extra with nothing done can be removed');
  const aBefore = await ev(`weekCounts(weekStart(Date.now()))[state.plans[0].id]`);
  await ev(`document.querySelector('[data-act=finish]').click()`); await sleep(300);
  check(await ev(`weekCounts(weekStart(Date.now()))[state.plans[0].id]`) === aBefore + 1, 'workout with extras still counts for the plan');
  await ev(`state.plans[0].items.pop(); save()`);

  await ev(`location.hash='#/home'`); await sleep(150);
  await ev(`document.querySelector('[data-act=freestyle]').click()`); await sleep(200);
  check(await ev(`activeSession().planId===null && activeSession().planName==='Freestyle' && /Nothing logged yet/.test(document.body.textContent)`), 'freestyle workout starts empty');
  await ev(`document.querySelector('[data-act=addExtra]').click()`); await sleep(200);
  await ev(`(()=>{const s=document.getElementById('exsel'); s.value=[...s.options].find(o=>o.text==='Leg press').value; s.dispatchEvent(new Event('change',{bubbles:true})); document.getElementById('f-sets').value='1'; document.querySelector('[data-act=saveItem]').click();})()`); await sleep(400);
  check(await ev(`activeSession().entries[0].sets[0].weight`) === 110, 'freestyle exercise prefilled from history');
  await ev(`state.settings.timerPage=false; document.querySelector('[data-act=toggle]').click()`); await sleep(100);
  await ev(`document.querySelector('[data-act=finish]').click()`); await sleep(300);
  check(await ev(`weekCounts(weekStart(Date.now())).free`) === 1, 'freestyle counted separately');
  await ev(`location.hash='#/home'`); await sleep(150);
  check(await ev(`/Freestyle/.test(document.querySelector('.card').parentElement.textContent)`), 'home week card shows Freestyle');
  await shot('14-home-freestyle');
  await ev(`location.hash='#/history'`); await sleep(150);
  check(await ev(`[...document.querySelectorAll('.weeks th')].some(th=>th.textContent==='Free')`), 'history table has Free column');

  const errs = await ev(`window.__errs||[]`);
  console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
} finally { ws?.close(); chrome.kill(); }
