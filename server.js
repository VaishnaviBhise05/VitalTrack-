const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');

// ---------- tiny JSON persistence ----------
let db = { users: {}, tokens: {}, logs: {} };
try { db = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch {}
let timer;
const save = () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    fs.writeFile(FILE + '.tmp', JSON.stringify(db), err => { if (!err) fs.rename(FILE + '.tmp', FILE, () => {}); });
  }, 150);
};
process.on('SIGINT', () => { try { fs.writeFileSync(FILE, JSON.stringify(db)); } catch {} process.exit(); });

// ---------- helpers ----------
const DEFAULT_GOALS = { sleep: 7.5, steps: 8000, calories: 2000 };
const num = (v, min, max) => { v = Number(v); return Number.isFinite(v) && v >= min && v <= max ? v : null; };
const validDate = s => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(Date.parse(s)) ? s : null;
const validTime = s => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null;
const mins = t => +t.slice(0, 2) * 60 + +t.slice(3);
const clean = s => String(s || '').replace(/[<>]/g, '').trim().slice(0, 60);
const id = () => crypto.randomBytes(6).toString('hex');
const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');

function dayList(today, n) {
  const d = Date.parse(today + 'T00:00:00Z');
  return Array.from({ length: n }, (_, i) => new Date(d - (n - 1 - i) * 864e5).toISOString().slice(0, 10));
}
const pearson = (x, y) => {
  const n = x.length; if (n < 5) return null;
  const mx = x.reduce((a, b) => a + b) / n, my = y.reduce((a, b) => a + b) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
};
const avg = (arr, f) => { const v = arr.map(f).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };

// ---------- analytics ----------
function buildDays(uid, today) {
  const L = db.logs[uid];
  return dayList(today, 14).map(date => {
    const sl = L.sleep.filter(e => e.date === date);
    const ac = L.activity.filter(e => e.date === date);
    const ml = L.meal.filter(e => e.date === date);
    const lastMeal = ml.length ? Math.max(...ml.map(m => mins(m.time))) : null;
    return {
      date,
      sleepH: sl.length ? sl[sl.length - 1].hours : null,
      sleepQ: sl.length ? sl[sl.length - 1].quality : null,
      activeMin: ac.reduce((s, e) => s + e.minutes, 0),
      steps: ac.reduce((s, e) => s + (e.steps || 0), 0),
      calories: ml.reduce((s, e) => s + e.calories, 0),
      lastMeal,
      any: !!(sl.length || ac.length || ml.length)
    };
  });
}

function insights(days, goals) {
  const out = [];
  const last = days.slice(7), prev = days.slice(0, 7);
  const loggedDays = last.filter(d => d.any).length;
  if (!loggedDays) return { items: [], focus: 'Log your sleep, a workout and a meal today to unlock your first insights.' };
  let focus = null;
  const warn = (text, f) => { out.push({ kind: 'warn', text }); focus = focus || f; };

  const sA = avg(last, d => d.sleepH), sP = avg(prev, d => d.sleepH);
  if (sA != null) {
    const diff = sA - goals.sleep;
    let t = `You averaged ${sA.toFixed(1)} h of sleep this week, ${Math.abs(diff).toFixed(1)} h ${diff >= 0 ? 'above' : 'below'} your ${goals.sleep} h goal.`;
    if (sP != null && Math.abs(sA - sP) >= 0.3) t += ` That is ${sA > sP ? 'up' : 'down'} ${Math.abs(sA - sP).toFixed(1)} h from last week.`;
    if (diff >= -0.25) out.push({ kind: 'good', text: t });
    else warn(t, `Move your bedtime ${Math.min(60, Math.round(-diff * 60 / 15) * 15)} minutes earlier for the next 7 days.`);
  }

  const activeDays = last.filter(d => d.activeMin > 0).length;
  const stepAvg = avg(last.filter(d => d.steps > 0), d => d.steps);
  const aText = `You were active on ${activeDays} of the last 7 days` + (stepAvg ? `, averaging ${Math.round(stepAvg).toLocaleString('en-IN')} steps on those days.` : '.');
  if (activeDays >= 4) out.push({ kind: 'good', text: aText });
  else warn(aText + ' Aim for at least 4 active days.', 'Schedule one 20-minute walk on each of 2 more days this week.');

  // activity today -> sleep tonight
  const xs = [], ys = [];
  for (let i = 1; i < 14; i++) if (days[i].sleepH != null && days[i - 1].any) { xs.push(days[i - 1].activeMin); ys.push(days[i].sleepH); }
  const r = pearson(xs, ys);
  if (r != null && Math.abs(r) >= 0.3)
    out.push({ kind: r > 0 ? 'good' : 'info', text: r > 0 ? `Nights after more active days gave you longer sleep (correlation ${r.toFixed(2)}).` : `Longer workouts were followed by shorter sleep (correlation ${r.toFixed(2)}). Try finishing workouts earlier in the day.` });

  // late dinner -> sleep
  const late = [], early = [];
  for (let i = 1; i < 14; i++) {
    const p = days[i - 1];
    if (p.lastMeal == null || days[i].sleepH == null) continue;
    (p.lastMeal >= 21 * 60 + 30 ? late : early).push(days[i].sleepH);
  }
  if (late.length >= 2 && early.length >= 2) {
    const a = late.reduce((x, y) => x + y) / late.length, b = early.reduce((x, y) => x + y) / early.length;
    if (b - a >= 0.4) warn(`You slept ${(b - a).toFixed(1)} h less on nights after eating past 9:30 pm.`, 'Finish your last meal by 9 pm on at least 5 days this week.');
    else if (a - b >= 0.4) out.push({ kind: 'info', text: 'Late meals did not hurt your sleep in this data.' });
  }

  const cA = avg(last.filter(d => d.calories > 0), d => d.calories);
  if (cA != null) {
    const pct = (cA - goals.calories) / goals.calories;
    const t = `Your logged intake averaged ${Math.round(cA)} kcal per day (goal ${goals.calories}).`;
    if (Math.abs(pct) <= 0.15) out.push({ kind: 'good', text: t });
    else warn(t + (pct > 0 ? ' That is over your goal.' : ' That is under your goal, check you logged every meal.'), pct > 0 ? 'Swap one high-calorie snack for fruit or nuts each day.' : 'Log every meal for 3 days to check whether you are eating enough.');
  }

  if (loggedDays < 4) out.push({ kind: 'info', text: `You logged ${loggedDays} of 7 days. More entries make these insights more accurate.` });
  return { items: out, focus: focus || 'You are on track. Keep the same routine and keep logging daily.' };
}

function summary(uid, today) {
  const user = Object.values(db.users).find(u => u.id === uid);
  const days = buildDays(uid, today);
  let streak = 0, i = 13;
  if (!days[i].any) i--;
  for (; i >= 0 && days[i].any; i--) streak++;
  const L = db.logs[uid], since = days[0].date;
  const recent = [].concat(
    L.sleep.map(e => ({ ...e, type: 'sleep' })),
    L.activity.map(e => ({ ...e, type: 'activity' })),
    L.meal.map(e => ({ ...e, type: 'meal' }))
  ).filter(e => e.date >= since).sort((a, b) => (b.date + b.created).localeCompare(a.date + a.created)).slice(0, 60);
  return { user: user.name, goals: user.goals, days, today: days[13], streak, insights: insights(days, user.goals), recent, serverTime: Date.now() };
}

// ---------- realtime ----------
const clients = new Map();   // uid -> Set<ws>
const workouts = {};         // uid -> {type, startedAt}
const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
function push(uid) { (clients.get(uid) || []).forEach(ws => send(ws, { t: 'summary', data: summary(uid, ws.today) })); }
function pushWorkout(uid) { (clients.get(uid) || []).forEach(ws => send(ws, { t: 'workout', data: workouts[uid] || null })); }

// ---------- http ----------
const app = express();
app.use(express.json({ limit: '10kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const hits = new Map();
setInterval(() => hits.clear(), 60000).unref();
const limit = (req, res, next) => {
  const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n);
  n > 30 ? res.status(429).json({ error: 'Too many attempts. Wait a minute and try again.' }) : next();
};

const issue = (res, user) => {
  const token = crypto.randomBytes(24).toString('hex');
  db.tokens[token] = user.id; save();
  res.json({ token, username: user.name });
};
app.post('/api/auth/register', limit, (req, res) => {
  const name = clean(req.body.username).toLowerCase(), pw = String(req.body.password || '');
  if (!/^[a-z0-9_.-]{3,24}$/.test(name)) return res.status(400).json({ error: 'Username must be 3-24 letters, numbers, . _ or -' });
  if (pw.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  if (db.users[name]) return res.status(409).json({ error: 'That username is taken.' });
  const salt = crypto.randomBytes(16).toString('hex');
  const user = { id: id(), name, salt, hash: hash(pw, salt), goals: { ...DEFAULT_GOALS } };
  db.users[name] = user; db.logs[user.id] = { sleep: [], activity: [], meal: [] };
  issue(res, user);
});
app.post('/api/auth/login', limit, (req, res) => {
  const user = db.users[clean(req.body.username).toLowerCase()];
  const ok = user && crypto.timingSafeEqual(Buffer.from(hash(String(req.body.password || ''), user.salt)), Buffer.from(user.hash));
  ok ? issue(res, user) : res.status(401).json({ error: 'Wrong username or password.' });
});

const auth = (req, res, next) => {
  const uid = db.tokens[(req.headers.authorization || '').replace('Bearer ', '')];
  if (!uid) return res.status(401).json({ error: 'Please sign in again.' });
  req.uid = uid; next();
};
const todayOf = req => validDate(req.query.today) || new Date().toISOString().slice(0, 10);

app.get('/api/summary', auth, (req, res) => res.json(summary(req.uid, todayOf(req))));

function makeEntry(type, b) {
  const date = validDate(b.date);
  if (!date) return { error: 'Pick a valid date.' };
  const base = { id: id(), date, created: Date.now() };
  if (type === 'sleep') {
    const bed = validTime(b.bed), wake = validTime(b.wake), q = num(b.quality, 1, 5);
    if (!bed || !wake) return { error: 'Enter bedtime and wake time.' };
    const hours = +(((mins(wake) - mins(bed) + 1440) % 1440) / 60).toFixed(2);
    if (hours < 0.5) return { error: 'Bedtime and wake time cannot be the same.' };
    return { entry: { ...base, bed, wake, hours, quality: q || 3 } };
  }
  if (type === 'activity') {
    const m = num(b.minutes, 1, 1440), steps = num(b.steps || 0, 0, 200000);
    if (m == null || steps == null) return { error: 'Minutes must be 1-1440 and steps 0-200000.' };
    return { entry: { ...base, kind: clean(b.kind) || 'Walk', minutes: Math.round(m), steps: Math.round(steps) } };
  }
  if (type === 'meal') {
    const name = clean(b.name), cal = num(b.calories, 0, 5000), time = validTime(b.time);
    if (!name || cal == null || !time) return { error: 'Enter a meal name, calories (0-5000) and time.' };
    return { entry: { ...base, name, calories: Math.round(cal), time } };
  }
  return { error: 'Unknown log type.' };
}
function addEntry(uid, type, body) {
  const r = makeEntry(type, body);
  if (r.entry) { db.logs[uid][type].push(r.entry); save(); push(uid); }
  return r;
}
app.post('/api/logs/:type', auth, (req, res) => {
  const r = addEntry(req.uid, req.params.type, req.body);
  r.error ? res.status(400).json({ error: r.error }) : res.json({ ok: true, entry: r.entry });
});
app.delete('/api/logs/:type/:id', auth, (req, res) => {
  const list = db.logs[req.uid][req.params.type];
  if (!list) return res.status(400).json({ error: 'Unknown log type.' });
  const i = list.findIndex(e => e.id === req.params.id);
  if (i < 0) return res.status(404).json({ error: 'Entry not found.' });
  list.splice(i, 1); save(); push(req.uid); res.json({ ok: true });
});
app.put('/api/goals', auth, (req, res) => {
  const s = num(req.body.sleep, 4, 12), st = num(req.body.steps, 1000, 50000), c = num(req.body.calories, 800, 6000);
  if (s == null || st == null || c == null) return res.status(400).json({ error: 'Goals out of range.' });
  const user = Object.values(db.users).find(u => u.id === req.uid);
  user.goals = { sleep: s, steps: Math.round(st), calories: Math.round(c) }; save(); push(req.uid); res.json({ ok: true });
});
app.post('/api/auth/logout', auth, (req, res) => {
  delete db.tokens[req.headers.authorization.replace('Bearer ', '')]; save(); res.json({ ok: true });
});
app.delete('/api/account', auth, (req, res) => {
  const uid = req.uid;
  for (const [k, u] of Object.entries(db.users)) if (u.id === uid) delete db.users[k];
  for (const [t, u] of Object.entries(db.tokens)) if (u === uid) delete db.tokens[t];
  delete db.logs[uid]; delete workouts[uid];
  (clients.get(uid) || []).forEach(ws => ws.close(4001)); clients.delete(uid);
  save(); res.json({ ok: true });
});

// ---------- websocket ----------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
wss.on('connection', (ws, req) => {
  const q = new URL(req.url, 'http://x').searchParams;
  const uid = db.tokens[q.get('token')];
  if (!uid) return ws.close(4001);
  ws.uid = uid; ws.alive = true;
  ws.today = validDate(q.get('today')) || new Date().toISOString().slice(0, 10);
  if (!clients.has(uid)) clients.set(uid, new Set());
  clients.get(uid).add(ws);
  send(ws, { t: 'summary', data: summary(uid, ws.today) });
  send(ws, { t: 'workout', data: workouts[uid] || null });
  ws.on('pong', () => (ws.alive = true));
  ws.on('close', () => clients.get(uid)?.delete(ws));
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'today' && validDate(m.today)) { ws.today = m.today; send(ws, { t: 'summary', data: summary(uid, ws.today) }); }
    if (m.t === 'workout:start' && !workouts[uid]) {
      workouts[uid] = { type: clean(m.kind) || 'Workout', startedAt: Date.now() };
      pushWorkout(uid);
    }
    if (m.t === 'workout:stop' && workouts[uid]) {
      const w = workouts[uid]; delete workouts[uid];
      const minutes = Math.max(1, Math.round((Date.now() - w.startedAt) / 60000));
      addEntry(uid, 'activity', { date: validDate(m.today) || ws.today, kind: w.type, minutes, steps: num(m.steps, 0, 200000) || 0 });
      pushWorkout(uid);
    }
    if (m.t === 'workout:cancel' && workouts[uid]) { delete workouts[uid]; pushWorkout(uid); }
  });
});
setInterval(() => wss.clients.forEach(ws => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); }), 30000).unref();

if (require.main === module) server.listen(PORT, () => console.log(`VitalTrack running at http://localhost:${PORT}`));
module.exports = { server, summary, insights };
