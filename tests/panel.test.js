// בדיקת גודל החיבור בלוח: חד פאזי לא הופך לתלת פאזי. לא נוגע בנתונים אמיתיים.
// הרצה: node tests/panel.test.js   (צריך playwright)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const APP = process.env.APP || path.join(__dirname, '..', 'index.html'), SHOT = process.env.SHOT;
const srv = http.createServer((q, r) => { if (q.url.split('?')[0] !== '/') { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); r.end(fs.readFileSync(APP)); });
const rec = con => { const c = (id, use, name, a, cab) => ({ id, k: 'mcb', p: 1, a, w: 1, cv: 'C', use, name, cab, rcd: 2, ph: 1 }); return { id: 'pn1', name: 'לוח לדוגמה', addr: 'רחוב 1', type: 'new', home: 1, con, rooms: 4, area: 80, lay: 'w', ins: 70, feed: { cab: 6, len: 1, how: 'pipe', ins: 90 }, b: [{ id: 1, name: 'לוח ראשי', m: 12, rows: [[{ id: 1, k: 'main', p: 1, a: 25, w: 1 }, { id: 2, k: 'rcd', p: 2, a: 40, w: 2, ma: 30 }, c(3, 'sock', 'שקעים', 16, 2.5), c(4, 'sock', 'שקעים 2', 16, 2.5), c(5, 'light', 'תאורה', 10, 1.5), c(6, 'light', 'תאורה 2', 10, 1.5), c(7, 'light', 'תאורה 3', 16, 1.5), c(8, 'sock', 'שקעים 3', 16, 2.5)], []] }], nx: 9 }; };
(async () => {
  await new Promise(r => srv.listen(0, r)); const br = await chromium.launch(), cx = await br.newContext({ viewport: { width: 400, height: 868 }, deviceScaleFactor: SHOT ? 2 : 1, serviceWorkers: 'block' }), p = await cx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message));
  await cx.addInitScript(() => localStorage.setItem('gp2-bk-asked', String(Date.now()))); await cx.route(u => u.hostname !== 'localhost', r => r.abort());
  await p.goto('http://localhost:' + srv.address().port + '/'); await p.waitForFunction(() => S.loaded.settings);
  const open = r => p.evaluate(async r => { let h = document.querySelector('#plt'); if (h) { PANEL.unmount(); h.remove(); } h = document.createElement('div'); h.id = 'plt'; h.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fff'; document.body.append(h); window.R = r; await PANEL.mount(h, { rec: r, save: async x => { window.R = JSON.parse(JSON.stringify(x)); return true; }, me: {} }); }, r);
  const txt = () => p.evaluate(() => { const r = document.querySelector('#plt').shadowRoot; return [...r.querySelectorAll('header,#main,main,section,svg text')].map(e => e.textContent).join('\n').replace(/[\u2066-\u2069]/g, ''); }), tab = async t => { await p.locator('#plt [data-a=tab][data-v=' + t + ']').click(); await p.waitForTimeout(80); }, shot = async n => { if (SHOT) await p.screenshot({ path: SHOT + n + '.png' }); };
  const now = async () => { await p.waitForTimeout(500); return p.evaluate(() => ({ con: R.con, main: R.b[0].rows.flat().filter(x => x.k === 'main').map(x => x.p + '×' + x.a)[0], rcd: R.b[0].rows.flat().filter(x => x.k === 'rcd').map(x => x.p + '×' + x.a)[0] })); };
  await open(rec('5×1')); await tab('draw'); let t = await txt(); await shot(1);
  assert.doesNotMatch(t, /400\/230|5×6|5×1A/); assert.match(t, /230V/); assert.match(t, /3×6/); assert.match(t, /חסר גודל חיבור/);
  await tab('check'); t = await txt(); assert.match(t, /גודל החיבור לא תקין/); assert.doesNotMatch(t, /שנה ל־1(?!\d)/, 'לא מציע מפסק של אמפר אחד'); await shot(2);
  await tab('proj'); assert.match(await txt(), /הוא לא גודל חיבור/); await shot(3);
  await p.locator('#plt [data-a=con][data-v="1×40"]').click(); assert.deepEqual(await now(), { con: '1×40', main: '1×25', rcd: '2×40' }, 'המפסק שבחרת לא משתנה');
  await tab('draw'); t = await txt(); assert.match(t, /1×40A/); assert.match(t, /3×6/); assert.doesNotMatch(t, /400\/230/); await shot(4);
  await tab('proj'); await p.locator('#plt [data-a=con][data-v=x]').click(); assert.deepEqual(await now(), { con: '1×40', main: '1×25', rcd: '2×40' }, '"אחר" לא משנה את הלוח');
  const box = p.locator('#plt input[data-i=con]'); for (const bad of ['5×1', '13×63', '3×1', '2×40', 'שלום']) { await box.fill(bad); await box.press('Tab'); assert.equal((await now()).con, '1×40', bad); }
  await box.fill('1*63'); await box.press('Tab'); assert.equal((await now()).con, '1×63');
  await p.locator('#plt [data-a=con][data-v="3×25"]').click(); let n = await now(); assert.equal(n.main, '3×25'); await tab('draw'); t = await txt(); assert.match(t, /400\/230V/); assert.match(t, /5×6/);
  const th = rec('7×2'); th.b[0].rows[0][0] = { id: 1, k: 'main', p: 3, a: 25, w: 3 }; await open(th); await tab('draw'); assert.match(await txt(), /400\/230V/, 'לוח תלת פאזי נשאר תלת פאזי');
  for (const c of ['1×25', '3×63', '3×250', '1x40']) { await open(rec(c)); await tab('check'); assert.doesNotMatch(await txt(), /גודל החיבור לא תקין/, c); }
  assert.deepEqual(errors, []); console.log('הכל עבר'); await br.close(); srv.close();
})().catch(e => { console.error(e); process.exit(1); });
