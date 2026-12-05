// End-to-end smoke test: node test.js
process.env.DATA_FILE = require('path').join(require('os').tmpdir(), 'vt-test-' + Date.now() + '.json');
const { server } = require('./server');
const WebSocket = require('ws');
const assert = require('assert');
server.listen(0, async () => {
  const base = 'http://localhost:' + server.address().port;
  const today = new Date().toISOString().slice(0, 10);
  const j = (m, u, b, t) => fetch(base + u, { method: m, headers: { 'Content-Type': 'application/json', ...(t && { Authorization: 'Bearer ' + t }) }, body: b && JSON.stringify(b) }).then(async r => ({ s: r.status, b: await r.json() }));
  let r = await j('POST', '/api/auth/register', { username: 'tester', password: 'secret1' });
  assert.equal(r.s, 200); const tok = r.b.token;
  assert.equal((await j('POST', '/api/auth/login', { username: 'tester', password: 'bad' })).s, 401);
  const open = () => new Promise(res => { const ws = new WebSocket(base.replace('http', 'ws') + `/ws?token=${tok}&today=${today}`); ws.msgs = []; ws.on('message', m => ws.msgs.push(JSON.parse(m))); ws.on('open', () => res(ws)); });
  const a = await open(), b = await open();
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await wait(200);
  // log from "device A" over REST, "device B" must receive it live
  for (let i = 0; i < 9; i++) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    await j('POST', '/api/logs/sleep', { date: d, bed: i % 2 ? '23:30' : '22:30', wake: '06:00', quality: 3 }, tok);
    await j('POST', '/api/logs/activity', { date: d, kind: 'Walk', minutes: 20 + i * 5, steps: 4000 + i * 500 }, tok);
    await j('POST', '/api/logs/meal', { date: d, name: 'Dal', calories: 400, time: i % 3 ? '20:00' : '22:15' }, tok);
  }
  await wait(300);
  const last = b.msgs.filter(m => m.t === 'summary').pop().data;
  assert(last.today.sleepH > 6 && last.today.calories === 400, 'live summary received');
  assert(last.insights.items.length > 0 && last.insights.focus);
  assert.equal((await j('POST', '/api/logs/sleep', { date: today, bed: 'xx', wake: '06:00' }, tok)).s, 400);
  // live workout sync
  a.send(JSON.stringify({ t: 'workout:start', kind: 'Run' })); await wait(200);
  assert(b.msgs.filter(m => m.t === 'workout').pop().data.type === 'Run');
  a.send(JSON.stringify({ t: 'workout:stop', today, steps: 1200 })); await wait(300);
  assert.equal(b.msgs.filter(m => m.t === 'workout').pop().data, null);
  assert(b.msgs.filter(m => m.t === 'summary').pop().data.recent.some(e => e.kind === 'Run'));
  assert.equal((await j('GET', '/api/summary?today=' + today)).s, 401);
  assert.equal((await j('DELETE', '/api/account', null, tok)).s, 200);
  console.log('All tests passed'); process.exit(0);
});
