/* The control file of the app.
   1. The app runs from the version its owner approved, kept on this phone (cache gp2-approved). A change on the site waits until he approves it inside the app.
   2. Nothing approved yet, or the switch is off: network first; the saved copy is used only without internet.
   3. An approved version that did not come up is dropped at the next opening, and the one before it comes back by itself.
   Also receives what is shared to the app (share target): a contact, or a quote as a PDF file, a picture or text, and hands it to the page. */
const SHELL = 'gp-shell-v12', SAFE = 'gp2-approved', GUARD = 1;
const KEEP = ['index.html', 'manifest%20(2).webmanifest', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'badge.png'];
const BASE = new URL('./', self.location).pathname;
const key = (p) => new URL('__gp/' + p, self.location).href;

async function readState() {
  try { const r = await (await caches.open(SAFE)).match(key('state.json')); return r ? await r.json() : null; } catch (_) { return null; }
}
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    try { const c = await caches.open(SHELL); await c.addAll(KEEP.map((f) => new Request(f, { cache: 'reload' }))); } catch (_) {}
    // only while no version was approved here. After that, a change to this file waits as well
    const st = await readState(); if (!st || !st.on) await self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  // only this app's own old copies; other apps on the same site keep theirs
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('gp-shell') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => {
  const d = e.data || {};
  if (d.gp === 'ping' && e.ports && e.ports[0]) e.ports[0].postMessage({ guard: GUARD });
  if (d.gp === 'go') self.skipWaiting();
});

// the approved copy of a file, or null when there is none
async function approved(name, opening) {
  const st = await readState(); if (!st || !st.on || !st.cur) return null;
  const c = await caches.open(SAFE), get = (id) => c.match(key(id + '/' + name));
  if (opening && st.trial && st.prev) {
    const r = await c.match(key('tries')), n = (r ? Number(await r.text()) || 0 : 0) + 1;
    const old = n > 1 ? await get(st.prev) : null;
    if (old) {
      const bad = (st.list || []).find((x) => x.id === st.cur) || {};
      st.failed = st.cur; st.no = (bad.h || '') + (st.sw || ''); st.cur = st.prev; delete st.prev; delete st.trial;
      await c.put(key('state.json'), new Response(JSON.stringify(st), { headers: { 'Content-Type': 'application/json' } })); await c.delete(key('tries'));
      return old;
    }
    await c.put(key('tries'), new Response(String(n)));
  }
  let hit = await get(st.cur);
  if (!hit && opening) for (const x of st.list || []) { hit = await get(x.id); if (hit) break; }
  return hit || null;
}
async function network(req, name) {
  const at = new URL(name, self.location).href;
  try { const r = await fetch(req); if (r.ok) { const copy = r.clone(); caches.open(SHELL).then((c) => c.put(at, copy)).catch(() => {}); } return r; }
  catch (err) { const r = await caches.match(at); if (r) return r; throw err; }
}

async function receiveShare(req) {
  const out = { at: Date.now(), title: '', text: '', url: '', files: [] };
  let doc = null;
  try {
    const fd = await req.formData();
    out.title = String(fd.get('title') || ''); out.text = String(fd.get('text') || ''); out.url = String(fd.get('url') || '');
    for (const f of fd.getAll('vcf')) { if (f && typeof f.text === 'function') out.files.push(await f.text()); }
    // a shared quote file (PDF or picture) is kept as it is for the page to read
    doc = fd.getAll('doc').find((f) => f && typeof f.arrayBuffer === 'function' && f.size) || null;
    if (doc) { out.docs = 1; out.docName = doc.name || 'quote.pdf'; out.docType = doc.type || 'application/pdf'; }
  } catch (_) {}
  const c = await caches.open('gp2-share');
  if (doc) await c.put('share-file-0', new Response(doc, { headers: { 'Content-Type': out.docType } }));
  await c.put('share-payload', new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json' } }));
  return Response.redirect('./?share=1', 303);
}
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/share')) { e.respondWith(receiveShare(req)); return; }
  if (req.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(BASE)) return;
  if (url.searchParams.has('gpnet')) return; // the app asks the site itself what is there now
  const name = url.pathname.slice(BASE.length) || 'index.html';
  if (!KEEP.includes(name)) return;
  e.respondWith((async () => (await approved(name, req.mode === 'navigate' && name === 'index.html').catch(() => null)) || network(req, name))());
});
// a tap on a calendar reminder brings the app up (or opens it)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((cs) => { const c = cs.find((x) => 'focus' in x); return c ? c.focus() : self.clients.openWindow('./'); }));
});
