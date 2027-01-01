// בדיקות הסנכרון והמספור, עם שרת סנכרון מדומה. לא נוגע בנתונים אמיתיים.
// הרצה: node tests/sync.test.js   (צריך playwright). קובץ אחר לבדיקה: APP=/path/index.html
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const ROOT = path.join(__dirname, '..'), APP = process.env.APP || path.join(ROOT, 'index.html'), OLD = process.env.OLD, KEY = 'testkey_testkey_testkey_1';
const srv = http.createServer((q, r) => {
  const p = decodeURIComponent(q.url.split('?')[0]), f = p === '/' ? APP : p === '/old' ? OLD : path.join(ROOT, p);
  if (!f || !fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': /html$/.test(f) ? 'text/html; charset=utf-8' : /js$/.test(f) ? 'text/javascript' : 'application/octet-stream' }); r.end(fs.readFileSync(f));
});
function cloud() { // per record the newest time wins, like the real script
  const docs = {}; let seq = 0; const c = { docs, before: null };
  c.put = (k, t, v) => { if (!docs[k] || t > docs[k].t) docs[k] = v ? { t, v, s: ++seq } : { t, d: 1, s: ++seq }; };
  c.handle = async route => {
    const b = JSON.parse(route.request().postData()), ks = Object.keys(b.push); if (ks.length && c.before) { const f = c.before; c.before = null; f(); }
    ks.forEach(k => c.put(k, b.push[k].t, b.push[k].d ? null : b.push[k].v));
    await route.fulfill({ json: { ok: true, seq, docs: Object.fromEntries(Object.entries(docs).filter(([, d]) => d.s > b.since).map(([k, { s, ...d }]) => [k, d])) } });
  };
  return c;
}
const quote = (n, x = {}) => ({ number: String(n), date: '01.01.2027', location: 'חיפה', title: 'עבודה', intro: '', sections: [{ title: '', items: ['סעיף'] }], blocks: [], supply: [], total: 1000, vat: 'excl', vatRate: 18, breakdown: [], payment: '', notes: [], raw: '', clientId: 'c_1', clientName: 'לקוח בדיקה', clientPhone: '050-0000000', status: 'pending', createdAt: Date.now(), updatedAt: Date.now(), ...x });
let br; const errors = [];
async function device(c, at = '/') {
  const cx = await br.newContext({ viewport: { width: 400, height: 850 }, serviceWorkers: 'block' }), d = { off: false, cx };
  await cx.addInitScript(() => { if (!localStorage.getItem('gp2-bk-asked')) localStorage.setItem('gp2-bk-asked', String(Date.now())); }); // the window about the backup folder would wait in front
  await cx.route(u => u.hostname !== 'localhost', r => r.request().url().includes('script.google.com') && !d.off ? c.handle(r) : r.abort());
  d.open = async a => { const p = await cx.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto('http://localhost:' + srv.address().port + a); await p.waitForFunction(() => S.loaded.settings && S.loaded.quotes); return p; };
  d.p = await d.open(at + '#sync=' + KEY);
  d.set = (k, v, p = d.p) => p.evaluate(([k, v]) => S.db.doc(k).set(v), [k, v]); d.up = (k, v, p = d.p) => p.evaluate(([k, v]) => S.db.doc(k).update(v), [k, v]);
  d.del = k => d.p.evaluate(k => S.db.doc(k).delete(), k);
  d.get = (k, p = d.p) => p.evaluate(k => S.db.dump()[k], k);
  d.sync = async (p = d.p) => { await p.evaluate(async () => { while (syncBusy) await new Promise(r => setTimeout(r, 20)); await runSync(false); while (syncBusy) await new Promise(r => setTimeout(r, 20)); if (S.syncState !== 'ok') throw new Error('sync ' + S.syncState); }); };
  return d;
}
const pair = async (b = '/') => { const c = cloud(), A = await device(c), B = await device(c, b); await A.set('quotes/q', quote(4044)); await A.sync(); await B.sync(); A.off = B.off = true; return { c, A, B, join: async () => { A.off = B.off = false; await A.sync(); await B.sync(); await A.sync(); return [await A.get('quotes/q'), await B.get('quotes/q')]; } }; };
const T = {
  'אישור במכשיר אחד והערה בשני: שניהם נשמרים': async () => { const { A, B, join } = await pair(); await A.up('quotes/q', { status: 'approved', approvedAt: 5 }); await B.up('quotes/q', { myNote: 'סולם' }); const [a, b] = await join(); assert.deepEqual(a, b); assert.equal(a.status, 'approved'); assert.equal(a.approvedAt, 5); assert.equal(a.myNote, 'סולם'); },
  'מחיר לא נפרד מהסעיפים שלו': async () => { const { A, B, join } = await pair(); await A.up('quotes/q', { sections: [{ title: '', items: ['א', 'ב'] }], total: 2000 }); await B.p.waitForTimeout(20); await B.up('quotes/q', { total: 1500 }); const [a, b] = await join(); assert.deepEqual(a, b); assert.equal(a.total, 1500); assert.deepEqual(a.sections[0].items, ['סעיף']); },
  'אותו שדה: האחרון קובע': async () => { const { A, B, join } = await pair(); await B.up('quotes/q', { location: 'עכו' }); await A.p.waitForTimeout(20); await A.up('quotes/q', { location: 'צפת' }); const [a, b] = await join(); assert.equal(a.location, 'צפת'); assert.deepEqual(a, b); },
  'מחיקה עוברת, ולא חוזרת': async () => { const { A, B, join } = await pair(); await A.del('quotes/q'); const [a, b] = await join(); assert.equal(a, undefined); assert.equal(b, undefined); },
  'סגירה ופתיחה באמצע בלי אינטרנט': async () => { const { A, B, join } = await pair(); await A.up('quotes/q', { status: 'approved' }); await B.up('quotes/q', { myNote: 'x' }); await B.p.close(); B.p = await B.open('/'); await B.p.waitForFunction(() => !syncBusy && S.syncState === 'err'); const [a, b] = await join(); assert.deepEqual(a, b); assert.equal(a.status, 'approved'); assert.equal(a.myNote, 'x'); },
  'שעון שמפגר בשעה לא מאבד שינוי': async () => { const { B, A, join } = await pair(); await B.p.evaluate(() => { const n = Date.now; Date.now = () => n() - 36e5; }); await A.up('quotes/q', { status: 'approved' }); await B.up('quotes/q', { myNote: 'x' }); const [a, b] = await join(); assert.deepEqual(a, b); assert.equal(a.status, 'approved'); assert.equal(a.myNote, 'x'); },
  'שינוי חדש יותר שנכנס לשרת באמצע השליחה': async () => { const { c, A } = await pair(); const v = c.docs['quotes/q'].v; await A.up('quotes/q', { myNote: 'x' }); c.before = () => c.put('quotes/q', Date.now() + 5000, { ...v, status: 'approved' }); A.off = false; await A.sync(); const a = c.docs['quotes/q'].v; assert.equal(a.status, 'approved'); assert.equal(a.myNote, 'x'); },
  'הגדרות: שני שינויים שונים נשמרים, והמספר לא חוזר אחורה': async () => { const c = cloud(), A = await device(c); await A.p.evaluate(() => S.db.doc('settings/main').set({ ...S.settings, nextNumber: 4100, businessId: '1' })); await A.sync(); const B = await device(c); await B.sync(); A.off = B.off = true; await A.up('settings/main', { nextNumber: 4105 }); await B.up('settings/main', { nextNumber: 4102, defaultPayment: 'שוטף' }); A.off = B.off = false; await A.sync(); await B.sync(); await A.sync(); const s = await A.get('settings/main'); assert.equal(s.nextNumber, 4105); assert.equal(s.defaultPayment, 'שוטף'); assert.equal(s.businessId, '1'); },
  'מכשיר חדש לא דורס הגדרות': async () => { const c = cloud(), A = await device(c); await A.p.evaluate(() => S.db.doc('settings/main').set({ ...S.settings, nextNumber: 4100, businessId: '1' })); await A.sync(); const B = await device(cloud()); await B.p.waitForFunction(() => !syncBusy && S.syncState === 'ok'); B.off = true; await B.p.evaluate(() => S.db.doc('settings/main').set({ ...S.settings, followDays: 9 })); await B.cx.unrouteAll(); await B.p.evaluate(() => setSyncInfo({})); await B.cx.route(u => u.hostname !== 'localhost', r => r.request().url().includes('script.google.com') ? c.handle(r) : r.abort()); await B.sync(); const s = c.docs['settings/main'].v; assert.equal(s.businessId, '1'); assert.equal(s.followDays, 9); },
  'מי שינה: הודעה עם שם המכשיר ומה השתנה': async () => {
    const { A, B, join } = await pair(); await B.p.evaluate(() => { localStorage.setItem('gpdev-name', 'המחשב במשרד'); }); await B.up('quotes/q', { status: 'approved', total: 1500 }); await B.set('clients/c9', { name: 'רוני', phone: '1' }); await join();
    const l = await A.p.evaluate(() => watchLog()), q = l.find(x => x.on.startsWith('הצעה')); assert.equal(q.act, 'השתנה'); assert.match(q.who, /המחשב במשרד/); assert.ok(q.L.includes('סטטוס: ממתינה ← אושרה'), q.L); assert.ok(q.L.some(t => /^מחיר: 1,000.*← 1,500/.test(t)), q.L); assert.ok(l.some(x => x.act === 'נוסף' && x.on === 'לקוח: רוני')); assert.ok(l.some(x => /מכשיר חדש התחבר/.test(x.act)));
    await A.p.waitForSelector('.wtr', { timeout: 9000 }); if (process.env.SHOT2) await A.p.screenshot({ path: process.env.SHOT2 }); await A.p.click('[data-act=watchOk]'); assert.ok(!(await A.p.evaluate(() => watchLog().some(x => x.fresh)))); assert.equal((await A.get('quotes/q'))._by, undefined);
    if (process.env.SHOT3) { await A.p.evaluate(() => go('settings')); await A.p.locator('#watchCard').scrollIntoViewIfNeeded(); await A.p.screenshot({ path: process.env.SHOT3 }); } },
  'מי מחק': async () => { const { A, B, join } = await pair(); A.off = B.off = false; await B.sync(); A.off = B.off = true; await B.del('quotes/q'); await join(); const x = (await A.p.evaluate(() => watchLog())).find(x => x.act === 'נמחק'); assert.equal(x.on, 'הצעה 4044, לקוח בדיקה'); assert.ok(!/לא מזוהה/.test(x.who), x.who); },
  'מה שאני שיניתי לא מוצג כשינוי של אחר': async () => { const c = cloud(), A = await device(c); await A.set('quotes/q', quote(1)); await A.sync(); await A.up('quotes/q', { myNote: 'x' }); await A.sync(); await A.del('quotes/q'); await A.sync(); await A.p.reload(); await A.p.waitForFunction(() => S.syncState === 'ok'); assert.deepEqual(await A.p.evaluate(() => watchLog()), []); },
  'שינוי בלי חתימה (קלוד או גרסה ישנה) מוצג כלא מזוהה': async () => { const { A, c } = await pair(); A.off = false; await A.sync(); const e = c.docs['quotes/q']; c.put('quotes/q', e.t + 5, { ...e.v, location: 'עכו' }); await A.sync(); const x = (await A.p.evaluate(() => watchLog())).find(x => x.on.startsWith('הצעה')); assert.match(x.who, /לא מזוהה/); assert.deepEqual(x.L, ['מיקום: חיפה ← עכו']); },
  'מכשיר חדש לא מקבל הודעות על כל מה שכבר היה': async () => { const { c } = await pair(); const N = await device(c); await N.sync(); assert.deepEqual(await N.p.evaluate(() => watchLog().filter(x => x.on.startsWith('הצעה'))), []); assert.equal((await N.get('quotes/q')).number, '4044'); },
  'שני חלונות באותו מכשיר': async () => { const c = cloud(), A = await device(c); await A.set('quotes/q', quote(4044)); await A.sync(); const w = await A.open('/'); await A.up('quotes/q', { status: 'approved' }); await w.waitForFunction(() => S.quotes[0].status === 'approved'); await A.up('quotes/q', { myNote: 'x' }, w); await A.sync(w); await A.sync(); const v = c.docs['quotes/q'].v; assert.equal(v.status, 'approved'); assert.equal(v.myNote, 'x'); assert.equal((await A.get('quotes/q')).myNote, 'x'); },
  'שינוי אחרי שינוי, בלי סנכרונים מיותרים': async () => { const { c, A } = await pair(); A.off = false; await A.up('quotes/q', { myNote: '1' }); await A.sync(); await A.up('quotes/q', { myNote: '2' }); await A.sync(); assert.equal(c.docs['quotes/q'].v.myNote, '2'); assert.deepEqual(await A.p.evaluate(() => Object.keys(S.db.sync.pending())), []); },
  'מספר כפול: חלון, ומספר חדש בלחיצה': async () => {
    const { A, B, join } = await pair(); for (const [d, id, n] of [[A, 'qa', 'דני'], [B, 'qb', 'יוסי']]) { await d.set('quotes/' + id, quote(await d.p.evaluate(() => freeNumber()), { clientName: n })); await d.p.waitForTimeout(20); }
    await join(); await A.p.click('[data-act=watchOk]', { timeout: 9000 }); await A.p.waitForSelector('[data-act=numFix]', { timeout: 9000 }); if (process.env.SHOT) await A.p.screenshot({ path: process.env.SHOT });
    await A.p.click('[data-act=numFix]'); await A.p.waitForFunction(() => new Set(S.quotes.map(q => q.number)).size === 3); await A.sync(); await B.sync();
    assert.deepEqual(await B.p.evaluate(() => S.quotes.map(q => q.id + q.number).sort()), ['q4044', 'qa4045', 'qb4046']); assert.equal(await A.p.evaluate(() => freeNumber()), '4047'); },
  'השאר ככה: לא שואל שוב': async () => { const A = await device(cloud()); await A.set('quotes/q1', quote(7)); await A.set('quotes/q2', quote(7)); await A.p.evaluate(() => numSoon()); await A.p.click('[data-act=numKeep]', { timeout: 9000 }); const p = await A.open('/'); assert.equal(await p.evaluate(() => numClash()), null); },
  'הגיבוי לא כולל את נתוני העזר, ושחזור עובד': async () => { const { A, c } = await pair(); await A.up('quotes/q', { myNote: 'x' }); const b = await A.p.evaluate(() => backupData()); assert.equal(b.quotes.length, 1); assert.deepEqual(b.other, {}); await A.del('quotes/q'); await A.p.evaluate(b => S.db.importAll([['quotes/q', (({ id, ...v }) => v)(b.quotes[0])]]), b); A.off = false; await A.sync(); assert.equal(c.docs['quotes/q'].v.myNote, 'x'); },
  'כל המסכים נפתחים': async () => { const { A } = await pair(); await A.set('clients/c_1', { name: 'דני' }); await A.p.waitForTimeout(100); for (const v of ['tasks', 'new', 'quotes', 'clients', 'balance', 'expenses', 'calendar', 'notes', 'all', 'settings', 'jobs', 'works', 'panels', 'done', 'quote', 'client']) assert.ok(await A.p.evaluate(v => { S.quoteId = 'q'; S.clientId = 'c_1'; go(v); return document.querySelector('#view').innerText.length > 20; }, v), v); },
  'מעבר מהגרסה הישנה: שינוי שחיכה לא הולך לאיבוד': OLD && (async () => { const c = cloud(), A = await device(c, '/old'); await A.set('quotes/q', quote(1)); await A.sync(); A.off = true; await A.up('quotes/q', { myNote: 'x' }); await A.p.close(); A.p = await A.open('/'); A.off = false; await A.sync(); assert.equal(c.docs['quotes/q'].v.myNote, 'x'); }),
  'מכשיר חדש מול מכשיר בגרסה ישנה: החדש ממזג': OLD && (async () => { const { A, B, join } = await pair('/old'); await B.up('quotes/q', { status: 'approved' }); await A.up('quotes/q', { myNote: 'x' }); A.off = B.off = false; await B.sync(); await A.sync(); await B.sync(); const b = await B.get('quotes/q'); assert.equal(b.status, 'approved'); assert.equal(b.myNote, 'x'); })
};
(async () => {
  await new Promise(r => srv.listen(0, r)); br = await chromium.launch(); let bad = 0; const L = Object.entries(T).filter(([, f]) => f);
  const run = async () => { for (let t; (t = L.shift());) { try { await t[1](); console.log('ok   ' + t[0]); } catch (e) { bad++; console.log('FAIL ' + t[0] + '\n     ' + String(e.message).split('\n').slice(0, 12).join('\n     ')); } } };
  await Promise.all([run(), run(), run(), run()]);
  if (errors.length) { bad++; console.log('שגיאות בדף:', [...new Set(errors)]); }
  console.log(bad ? bad + ' נכשלו' : 'הכל עבר'); await br.close(); srv.close(); process.exit(bad ? 1 : 0);
})();
