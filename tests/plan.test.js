// בדיקת "סיימתי" ו"החזר" במסך העבודה של תוכנית, עם תוכנית מצוירת. לא נוגע בנתונים אמיתיים.
// הרצה: node tests/plan.test.js   (צריך playwright)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const APP = process.env.APP || path.join(__dirname, '..', 'index.html'), SHOT = process.env.SHOT;
const srv = http.createServer((q, r) => { if (q.url.split('?')[0] !== '/') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(APP)); });
(async () => {
  await new Promise(r => srv.listen(0, r)); const br = await chromium.launch(), cx = await br.newContext({ viewport: { width: 400, height: 868 }, deviceScaleFactor: SHOT ? 2 : 1, serviceWorkers: 'block' }), p = await cx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
  await cx.addInitScript(() => localStorage.setItem('gp2-bk-asked', String(Date.now()))); await cx.route(u => u.hostname !== 'localhost', r => r.abort());
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForFunction(() => S.loaded.settings);
  await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 1000; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 1200, 1000); g.strokeStyle = '#333'; g.lineWidth = 12; g.strokeRect(80, 80, 640, 840); g.strokeRect(720, 80, 400, 840);
    g.lineWidth = 4; g.strokeStyle = '#c98522'; const lights = [[250, 250], [250, 400], [250, 550], [250, 700]], sw = [[640, 300]], so = [[130, 500], [130, 650], [900, 400]];
    lights.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 20, 0, 7); g.moveTo(x - 14, y - 14); g.lineTo(x + 14, y + 14); g.moveTo(x + 14, y - 14); g.lineTo(x - 14, y + 14); g.stroke(); }); g.strokeStyle = '#b3305e'; sw.forEach(([x, y]) => { g.beginPath(); g.arc(x, y, 12, 0, 7); g.moveTo(x - 9, y + 9); g.lineTo(x - 30, y + 30); g.stroke(); }); g.fillStyle = '#2450b0'; so.forEach(([x, y]) => g.fillRect(x - 18, y - 18, 36, 36));
    const img = await new Promise(r => c.toBlob(r)), L = [], add = (t, A) => A.forEach(([x, y]) => L.push({ id: L.length + 1, t, x, y, s: 40, st: 0, seen: true, v: 1 })); add('light', lights); add('sw', sw); add('sock', so);
    const T = (id, name, one, col) => ({ id, name, one, col, on: true }), h = document.createElement('div'); h.id = 'plt'; h.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff'; document.body.append(h); window.SAVED = null;
    await PLAN.mount(h, { title: 'לקוח לדוגמה', sub: '', save: s => { window.SAVED = s; }, load: async () => ({ img, name: 'תוכנית', state: { v: 2, name: 'תוכנית', w: 1200, h: 1000, k: 0, size: 40, types: [T('light', 'נקודות תאורה', 'נקודת תאורה', '#c98522'), T('sw', 'מפסקים', 'מפסק', '#b3305e'), T('sock', 'שקעים', 'שקע', '#2450b0')], pts: L, q: [], no: [], warn: [], cur: 'light', tab: 'work', leg: null, zone: null } }) });
  });
  const txt = () => p.evaluate(() => document.querySelector('#plt').shadowRoot.querySelector('#panel').innerText), press = async (n, i = 0) => { await p.locator('#plt #panel button', { hasText: n }).nth(i).click(); await p.waitForTimeout(60); };
  const st = () => p.evaluate(() => SAVED.pts.map(a => a[5])), shot = async n => { if (!SHOT) return; await p.evaluate(() => { const r = document.querySelector('#plt').shadowRoot, k = r.querySelector('#panel .kn'); if (k) k.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(300); await p.screenshot({ path: SHOT + n + '.png' }); };
  await p.locator('#plt #panel button', { hasText: 'נכון, המשך' }).click({ timeout: 9000 }); await p.waitForTimeout(100);
  await p.locator('#plt #panel button.rm').nth(1).click(); await p.waitForTimeout(100); await press('הכנת קווים');
  assert.match(await txt(), /או לפי סוג/); assert.doesNotMatch(await txt(), /החזר/); await shot(1);
  const none = [0, 0, 0, 0, 0, 0, 0, 0]; // 4 lights, 1 switch, 3 sockets (one in the other room)
  const mark = n => p.locator('#plt #panel button[aria-label="סיימתי ' + n + '"]').click(), back = n => p.locator('#plt #panel button[aria-label="החזר ' + n + '"]').click();
  await mark('נקודות תאורה'); assert.deepEqual(await st(), [1, 1, 1, 1, 0, 0, 0, 0]); assert.match(await txt(), /החזר/); await shot(2);
  await mark('מפסקים'); await back('נקודות תאורה'); assert.deepEqual(await st(), [0, 0, 0, 0, 1, 0, 0, 0], 'רק הסוג שהוחזר חוזר'); await shot(3);
  await p.locator('#plt #undo').click(); assert.deepEqual(await st(), [1, 1, 1, 1, 1, 0, 0, 0], '"בטל" מבטל גם החזרה');
  await press('החזר הכול'); assert.deepEqual(await st(), none); assert.doesNotMatch(await txt(), /החזר/);
  await press('סיימתי את כל הקווים'); assert.deepEqual(await st(), [1, 1, 1, 1, 1, 1, 1, 0]); assert.match(await txt(), /כאן מוכנים/); await shot(4);
  await back('שקעים'); assert.deepEqual(await st(), [1, 1, 1, 1, 1, 0, 0, 0]); await press('סיימתי את כל הקווים');
  await press('המשך כאן'); assert.doesNotMatch(await txt(), /החזר/, 'עבודה חדשה מתחילה נקייה'); await mark('שקעים'); await back('שקעים'); assert.deepEqual(await st(), [1, 1, 1, 1, 1, 1, 1, 0], 'החזרת אביזר לא מוחקת את הקו');
  assert.equal(await p.evaluate(() => SAVED.pts[5][12]), 1, 'הקו נשאר מוכן');
  assert.deepEqual(errors, []); console.log('הכל עבר');
  await br.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
