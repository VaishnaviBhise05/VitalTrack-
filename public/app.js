const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayStr = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const nowTime = () => new Date().toTimeString().slice(0, 5);
const fmt = n => Math.round(n).toLocaleString('en-IN');
const FOODS = [['Roti', 100], ['Dal bowl', 180], ['Rice cup', 200], ['Poha plate', 250], ['Idli x2', 140], ['Dosa', 170], ['Paneer sabzi', 280], ['Chai with sugar', 80], ['Banana', 105], ['Boiled egg', 78], ['Samosa', 260], ['Biryani plate', 450]];

const S = { token: localStorage.getItem('vt_token'), user: localStorage.getItem('vt_user'), sum: null, wk: null, tab: 'today', logType: 'sleep', wkKind: 'Walk', authMode: 'login', ws: null, retry: 0 };

function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2200); }

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + S.token }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && S.token) { signOut(); throw new Error(j.error); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

// ---------- auth ----------
function signOut() {
  if (S.ws) { S.ws.onclose = null; S.ws.close(); S.ws = null; }
  localStorage.removeItem('vt_token'); localStorage.removeItem('vt_user');
  S.token = S.user = S.sum = S.wk = null; boot();
}
function renderAuth() {
  const reg = S.authMode === 'register';
  $('#view').innerHTML = `<form class="auth card" id="authForm">
    <h1>VitalTrack</h1><p>Track sleep, activity and food. Get one clear thing to improve each week.</p>
    <label>Username<input name="u" autocomplete="username" required minlength="3"></label>
    <label>Password<input name="p" type="password" autocomplete="${reg ? 'new-password' : 'current-password'}" required minlength="6"></label>
    <p class="err" id="err"></p>
    <button class="btn">${reg ? 'Create account' : 'Sign in'}</button>
    <button type="button" class="link" id="swap">${reg ? 'I already have an account' : 'Create a new account'}</button></form>`;
  $('#swap').onclick = () => { S.authMode = reg ? 'login' : 'register'; renderAuth(); };
  $('#authForm').onsubmit = async e => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await fetch('/api/auth/' + S.authMode, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: f.u.value, password: f.p.value }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      S.token = j.token; S.user = j.username;
      localStorage.setItem('vt_token', j.token); localStorage.setItem('vt_user', j.username);
      boot();
    } catch (x) { $('#err').textContent = x.message; }
  };
}

// ---------- realtime ----------
function badge() {
  const b = $('#badge'), on = S.ws && S.ws.readyState === 1;
  b.className = 'badge ' + (on ? 'on' : 'off'); b.textContent = on ? 'Live' : 'Reconnecting';
}
function connect() {
  if (!S.token) return;
  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${S.token}&today=${todayStr()}`);
  S.ws = ws;
  ws.onopen = () => { S.retry = 0; badge(); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'summary') { S.sum = m.data; S.skew = m.data.serverTime - Date.now(); refresh(); }
    if (m.t === 'workout') { S.wk = m.data; if (S.tab === 'today') renderToday(); }
  };
  ws.onclose = () => { badge(); if (S.token) setTimeout(connect, Math.min(1000 * 2 ** S.retry++, 10000)); };
  badge();
}
const wsSend = m => S.ws && S.ws.readyState === 1 ? S.ws.send(JSON.stringify(m)) : toast('Offline. Reconnecting...');
let curDay = todayStr();
setInterval(() => {
  if (todayStr() !== curDay) { curDay = todayStr(); wsSend({ t: 'today', today: curDay }); }
  const el = $('#wkTime');
  if (el && S.wk) el.textContent = clock(Date.now() + (S.skew || 0) - S.wk.startedAt);
}, 1000);
const clock = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(x => String(x).padStart(2, '0')).join(':'); };

// ---------- charts ----------
function bars(days, key, goal, color, unit, dec = 0) {
  const W = 340, H = 130, pad = 22, bw = (W - 10) / days.length;
  const vals = days.map(d => d[key]), max = Math.max(goal * 1.15, ...vals.map(v => v || 0)) || 1;
  const y = v => H - pad - (v / max) * (H - pad - 8);
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${key} over the last 14 days">`;
  days.forEach((d, i) => {
    const v = d[key], x = 5 + i * bw, h = v ? H - pad - y(v) : 0;
    svg += `<rect x="${x + 2}" y="${y(v || 0)}" width="${bw - 4}" height="${h}" rx="3" fill="${color}" opacity="${i < 7 ? .45 : 1}"><title>${d.date}: ${v == null ? 'no data' : v.toFixed(dec) + ' ' + unit}</title></rect>`;
    if (i % 2 === 1 || i === days.length - 1) svg += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle">${d.date.slice(8)}</text>`;
  });
  svg += `<line x1="0" x2="${W}" y1="${y(goal)}" y2="${y(goal)}" stroke="#12262B" stroke-dasharray="4 4" opacity=".5"/><text x="${W - 2}" y="${y(goal) - 3}" text-anchor="end">goal ${dec ? goal : fmt(goal)}</text></svg>`;
  return svg;
}
const stat = (label, val, unit, pct, color) => `<div class="stat"><div class="v">${val}<small> ${unit}</small></div><div class="l">${label}</div><div class="bar"><i style="width:${Math.min(100, pct || 0)}%;background:${color}"></i></div></div>`;

// ---------- views ----------
function refresh() { ({ today: renderToday, log: renderRecent, insights: renderInsights })[S.tab]?.(); }

function renderToday() {
  if (S.tab !== 'today') return;
  const d = S.sum; if (!d) return ($('#view').innerHTML = '<p class="note">Loading...</p>');
  const t = d.today, g = d.goals;
  const wk = S.wk
    ? `<div class="card live"><h2>${esc(S.wk.type)} in progress</h2><div class="timer" id="wkTime">${clock(Date.now() + (S.skew || 0) - S.wk.startedAt)}</div>
       <p class="note">Synced live on all your devices.</p>
       <label>Steps taken (optional)<input id="wkSteps" type="number" min="0" inputmode="numeric"></label>
       <div class="row"><button class="btn" id="wkStop">Finish and save</button><button class="btn alt" id="wkCancel">Discard</button></div></div>`
    : `<div class="card"><h2>Start a workout</h2><div class="row" style="margin-top:10px"><select id="wkKind" aria-label="Workout type">${['Walk', 'Run', 'Cycle', 'Yoga', 'Gym', 'Sports'].map(k => `<option ${k === S.wkKind ? 'selected' : ''}>${k}</option>`).join('')}</select><button class="btn" id="wkStart">Start timer</button></div></div>`;
  $('#view').innerHTML = `<div class="hello"><h1>Hi, ${esc(d.user)}</h1><p>${d.streak ? `${d.streak}-day logging streak` : 'Log something today to start a streak'}</p></div>
    <div class="grid">
      ${stat('Last sleep', t.sleepH != null ? t.sleepH.toFixed(1) : '-', 'h', (t.sleepH || 0) / g.sleep * 100, 'var(--sleep)')}
      ${stat('Steps today', fmt(t.steps), '', t.steps / g.steps * 100, 'var(--move)')}
      ${stat('Active time', t.activeMin, 'min', t.activeMin / 30 * 100, 'var(--move)')}
      ${stat('Calories eaten', fmt(t.calories), 'kcal', t.calories / g.calories * 100, 'var(--food)')}
    </div>${wk}
    <div class="focus"><h3>One thing to improve this week</h3><p>${esc(d.insights.focus)}</p></div>
    <div class="card"><h2>Sleep hours</h2>${bars(d.days, 'sleepH', g.sleep, 'var(--sleep)', 'h', 1)}</div>
    <div class="card"><h2>Steps</h2>${bars(d.days, 'steps', g.steps, 'var(--move)', 'steps')}</div>
    <div class="card"><h2>Calories</h2>${bars(d.days, 'calories', g.calories, 'var(--food)', 'kcal')}<p class="note">Lighter bars are the previous week.</p></div>`;
  $('#wkKind')?.addEventListener('change', e => (S.wkKind = e.target.value));
  $('#wkStart')?.addEventListener('click', () => wsSend({ t: 'workout:start', kind: $('#wkKind').value }));
  $('#wkStop')?.addEventListener('click', () => { wsSend({ t: 'workout:stop', today: todayStr(), steps: $('#wkSteps').value || 0 }); toast('Workout saved'); });
  $('#wkCancel')?.addEventListener('click', () => wsSend({ t: 'workout:cancel' }));
}

function logForm() {
  const T = S.logType, d = todayStr();
  const forms = {
    sleep: `<label>Wake-up date<input name="date" type="date" value="${d}" max="${d}" required></label>
      <div class="row"><label>Bedtime<input name="bed" type="time" value="23:00" required></label><label>Wake time<input name="wake" type="time" value="06:30" required></label></div>
      <label>How rested do you feel?<select name="quality"><option value="1">1 - Exhausted</option><option value="2">2 - Tired</option><option value="3" selected>3 - Okay</option><option value="4">4 - Good</option><option value="5">5 - Great</option></select></label>`,
    activity: `<input type="hidden" name="date" value="${d}">
      <label>Activity<select name="kind">${['Walk', 'Run', 'Cycle', 'Yoga', 'Gym', 'Sports', 'Other'].map(k => `<option>${k}</option>`).join('')}</select></label>
      <div class="row"><label>Minutes<input name="minutes" type="number" min="1" max="1440" value="30" required inputmode="numeric"></label><label>Steps (optional)<input name="steps" type="number" min="0" value="0" inputmode="numeric"></label></div>`,
    meal: `<input type="hidden" name="date" value="${d}">
      <div class="chips" aria-label="Quick add">${FOODS.map(([n, c], i) => `<button type="button" data-f="${i}">${n}</button>`).join('')}</div>
      <label>Meal or food<input name="name" maxlength="60" required></label>
      <div class="row"><label>Calories<input name="calories" type="number" min="0" max="5000" required inputmode="numeric"></label><label>Time<input name="time" type="time" value="${nowTime()}" required></label></div>
      <p class="note">Calories are rough estimates for typical portions.</p>`
  };
  $('#logForm').innerHTML = forms[T] + '<p class="err" id="err"></p><button class="btn">Save entry</button>';
  document.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { const [n, c] = FOODS[b.dataset.f]; $('[name=name]').value = n; $('[name=calories]').value = c; });
}
function renderLog() {
  $('#view').innerHTML = `<div class="tabs" role="tablist">${['sleep', 'activity', 'meal'].map(t => `<button data-t="${t}" class="${S.logType === t ? 'on' : ''}">${{ sleep: 'Sleep', activity: 'Activity', meal: 'Meal' }[t]}</button>`).join('')}</div>
    <form class="card" id="logForm"></form><div class="card"><h2>Recent entries</h2><div id="recent"></div></div>`;
  document.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { S.logType = b.dataset.t; renderLog(); });
  logForm(); renderRecent();
  $('#logForm').onsubmit = async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try { await api('POST', '/api/logs/' + S.logType, body); toast('Saved'); e.target.reset(); logForm(); }
    catch (x) { $('#err').textContent = x.message; }
  };
}
function renderRecent() {
  const el = $('#recent'); if (!el || S.tab !== 'log') return;
  const rows = (S.sum?.recent || []).map(e => {
    const c = { sleep: 'var(--sleep)', activity: 'var(--move)', meal: 'var(--food)' }[e.type];
    const [title, sub] = e.type === 'sleep' ? [`Slept ${e.hours.toFixed(1)} h`, `${e.bed} to ${e.wake}, rested ${e.quality}/5`]
      : e.type === 'activity' ? [`${esc(e.kind)} ${e.minutes} min`, e.steps ? `${fmt(e.steps)} steps` : 'No steps logged']
      : [esc(e.name), `${e.calories} kcal at ${e.time}`];
    return `<div class="entry"><div><div class="t"><span class="dot" style="background:${c}"></span>${title}</div><div class="s">${e.date} - ${sub}</div></div><button data-del="${e.type}/${e.id}" aria-label="Delete entry">Delete</button></div>`;
  });
  el.innerHTML = rows.join('') || '<p class="note">Nothing logged in the last 14 days. Add your first entry above.</p>';
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => api('DELETE', '/api/logs/' + b.dataset.del).then(() => toast('Deleted')).catch(x => toast(x.message)));
}

function renderInsights() {
  if (S.tab !== 'insights') return;
  const d = S.sum; if (!d) return;
  $('#view').innerHTML = `<div class="focus"><h3>One thing to improve this week</h3><p>${esc(d.insights.focus)}</p></div>
    <div class="card"><h2 style="margin-bottom:14px">What your last 7 days show</h2>${d.insights.items.map(i => `<div class="ins ${i.kind}">${esc(i.text)}</div>`).join('') || '<p class="note">Not enough data yet.</p>'}
    <p class="note">These are wellness suggestions based on your own logs, not medical advice.</p></div>`;
}

function renderProfile() {
  const g = S.sum?.goals || { sleep: 7.5, steps: 8000, calories: 2000 };
  $('#view').innerHTML = `<form class="card" id="goalForm"><h2 style="margin-bottom:12px">Daily goals</h2>
    <label>Sleep (hours)<input name="sleep" type="number" step="0.25" min="4" max="12" value="${g.sleep}"></label>
    <label>Steps<input name="steps" type="number" min="1000" max="50000" step="500" value="${g.steps}"></label>
    <label>Calories (kcal)<input name="calories" type="number" min="800" max="6000" step="50" value="${g.calories}"></label>
    <p class="err" id="err"></p><button class="btn">Save goals</button></form>
    <div class="card"><h2>Account: ${esc(S.user || '')}</h2><p class="note">Your data is stored on this server only. Deleting your account removes every entry permanently.</p>
    <button class="btn alt" id="out">Sign out</button><br><br><button class="btn danger" id="del">Delete account and all data</button></div>`;
  $('#goalForm').onsubmit = async e => { e.preventDefault(); try { await api('PUT', '/api/goals', Object.fromEntries(new FormData(e.target))); toast('Goals saved'); } catch (x) { $('#err').textContent = x.message; } };
  $('#out').onclick = () => api('POST', '/api/auth/logout').finally(signOut);
  $('#del').onclick = () => confirm('Delete your account and all logged data? This cannot be undone.') && api('DELETE', '/api/account').finally(signOut);
}

function go(tab) {
  S.tab = tab;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  ({ today: renderToday, log: renderLog, insights: renderInsights, profile: renderProfile })[tab]();
}
function boot() {
  const authed = !!S.token;
  $('#top').hidden = $('#nav').hidden = !authed;
  if (!authed) return renderAuth();
  document.querySelectorAll('nav button').forEach(b => (b.onclick = () => go(b.dataset.tab)));
  connect(); go('today');
}
boot();
