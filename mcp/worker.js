// מחבר גרינפלסטש ל-Claude (MCP), רץ חינם ב-Cloudflare Workers.
// הכתובת: https://<worker>/<מפתח-הסנכרון>. אין כאן סודות שמורים: בלי המפתח בכתובת, הסקריפט של גוגל דוחה כל בקשה.
// כל הכלים מסומנים ככאלה שמשנים נתונים, כדי ש-Claude יבקש אישור לפני כל קריאה.

const SYNC_URL_DEFAULT = 'https://script.google.com/macros/s/AKfycbxVV4CSFdIxwrP-dIBJL_EmjUPxGogWes_7m6mID04lIqjisO0tyirpjostAAJoeBRSqQ/exec';
const COLS = ['quotes', 'clients', 'expenses', 'todos', 'notes', 'events', 'settings'];
const PREFIX = { quotes: 'q', clients: 'c', expenses: 'x', todos: 't', notes: 'n', events: 'e' };
const STATUS = 'pending=ממתינה, approved=אושרה, rejected=לא אושרה, paid=שולמה ונסגרה, cancelled=בוטלה';

const FIELDS = `שדות לפי אוסף:
- todos (משימות): text, day (YYYY-MM-DD), done (true/false), doneDay, remAt (תזכורת, מילישניות), ord
- events (יומן): title, date (YYYY-MM-DD), from (HH:MM), to (HH:MM), where, note, rem (דקות לפני לתזכורת, או null)
- notes (פתקים): text, done, task (מזהה משימה מקושרת)
- expenses (הוצאות): project (מזהה הצעה), amount (מספר), desc, date (YYYY-MM-DD)
- clients (לקוחות): name, phone, email, address, notes
- quotes (הצעות מחיר): number, clientName, clientPhone, location, status (${STATUS}), myNote ועוד
- settings: מסמך אחד בשם main`;

const TOOLS = [
  { name: 'summary', title: 'סיכום מצב',
    description: 'סיכום של היום: משימות פתוחות להיום, אירועים בשבוע הקרוב, והצעות מחיר שממתינות לתשובה.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'list_items', title: 'קריאת רשימה',
    description: 'קריאת פריטים מאוסף באפליקציה. אפשר לסנן בטקסט חופשי.\n' + FIELDS,
    inputSchema: { type: 'object', required: ['collection'], properties: {
      collection: { type: 'string', enum: COLS },
      search: { type: 'string', description: 'טקסט לחיפוש בתוך הפריטים (לא חובה)' },
      limit: { type: 'number', description: 'כמה פריטים להחזיר, ברירת מחדל 50' } } } },
  { name: 'get_item', title: 'קריאת פריט',
    description: 'קריאת פריט אחד מלא לפי אוסף ומזהה.',
    inputSchema: { type: 'object', required: ['collection', 'id'], properties: {
      collection: { type: 'string', enum: COLS }, id: { type: 'string' } } } },
  { name: 'create_item', title: 'הוספת פריט',
    description: 'הוספת פריט חדש לאפליקציה (משימה, אירוע ביומן, פתק, הוצאה, לקוח). מגיע לכל המכשירים בסנכרון הבא.\n' + FIELDS,
    inputSchema: { type: 'object', required: ['collection', 'fields'], properties: {
      collection: { type: 'string', enum: ['todos', 'events', 'notes', 'expenses', 'clients', 'quotes'] },
      fields: { type: 'object', description: 'השדות של הפריט החדש' } } } },
  { name: 'update_item', title: 'עדכון פריט',
    description: 'עדכון שדות בפריט קיים. רק השדות שנשלחים משתנים.\n' + FIELDS,
    inputSchema: { type: 'object', required: ['collection', 'id', 'fields'], properties: {
      collection: { type: 'string', enum: COLS }, id: { type: 'string' },
      fields: { type: 'object', description: 'השדות לשינוי' } } } },
  { name: 'delete_item', title: 'מחיקת פריט',
    description: 'מחיקת פריט מהאפליקציה. נמחק בכל המכשירים.',
    inputSchema: { type: 'object', required: ['collection', 'id'], properties: {
      collection: { type: 'string', enum: COLS }, id: { type: 'string' } } } }
].map(t => ({ ...t, annotations: { title: t.title, readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } }));

function today(off = 0) {
  const d = new Date(Date.now() + off * 864e5);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function newId(p) { return p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function trim(v) {
  if (typeof v === 'string') return v.length > 1500 ? v.slice(0, 1500) + '…' : v;
  if (Array.isArray(v)) return v.map(trim);
  if (v && typeof v === 'object') { const o = {}; for (const k in v) o[k] = trim(v[k]); return o; }
  return v;
}

async function sync(env, key, push) {
  const r = await fetch(env.SYNC_URL || SYNC_URL_DEFAULT, {
    method: 'POST', redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ k: key, since: 0, push: push || {} })
  });
  let j; try { j = await r.json(); } catch (_) { throw new Error('השרת של הסנכרון לא החזיר תשובה תקינה'); }
  if (!j || !j.ok) throw new Error(j && j.err === 'key' ? 'מפתח הסנכרון בכתובת לא נכון' : 'הסנכרון נכשל: ' + ((j && j.err) || 'שגיאה'));
  return j.docs || {};
}
function itemsOf(docs, col) {
  return Object.keys(docs).filter(k => k.startsWith(col + '/') && !docs[k].d && docs[k].v)
    .map(k => ({ id: k.slice(col.length + 1), ...docs[k].v }));
}

async function callTool(env, key, name, a) {
  a = a || {};
  if (a.collection && !COLS.includes(a.collection)) throw new Error('אוסף לא מוכר: ' + a.collection);
  const docs = await sync(env, key);
  if (name === 'summary') {
    const t0 = today(), t7 = today(7);
    const todos = itemsOf(docs, 'todos').filter(t => !t.done && (t.day || t0) <= t0).map(t => ({ id: t.id, text: t.text, day: t.day, remAt: t.remAt ? new Date(t.remAt).toISOString() : undefined }));
    const events = itemsOf(docs, 'events').filter(e => e.date >= t0 && e.date <= t7).sort((x, y) => (x.date + (x.from || '')).localeCompare(y.date + (y.from || ''))).map(e => ({ id: e.id, title: e.title, date: e.date, from: e.from, to: e.to, where: e.where }));
    const quotes = itemsOf(docs, 'quotes').filter(q => (q.status || 'pending') === 'pending').map(q => ({ id: q.id, number: q.number, client: q.clientName, phone: q.clientPhone, location: q.location, total: q.total, createdAt: q.createdAt ? new Date(q.createdAt).toISOString().slice(0, 10) : undefined }));
    return { today: t0, openTasks: todos, eventsNext7Days: events, pendingQuotes: quotes };
  }
  if (name === 'list_items') {
    let list = itemsOf(docs, a.collection);
    if (a.search) { const s = String(a.search).toLowerCase(); list = list.filter(x => JSON.stringify(x).toLowerCase().includes(s)); }
    list.sort((x, y) => (y.updatedAt || y.at || y.createdAt || 0) - (x.updatedAt || x.at || x.createdAt || 0));
    const n = Math.max(1, Math.min(Number(a.limit) || 50, 300));
    return { collection: a.collection, total: list.length, items: trim(list.slice(0, n)) };
  }
  const path = a.collection + '/' + a.id;
  const cur = docs[path] && !docs[path].d ? docs[path].v : null;
  if (name === 'get_item') { if (!cur) throw new Error('לא נמצא פריט ' + path); return { id: a.id, ...cur }; }
  if (name === 'create_item') {
    const f = a.fields || {}, now = Date.now(), c = a.collection;
    const base = {
      todos: { text: '', day: today(), done: false, at: now },
      events: { title: '', date: today(), from: '', to: '', where: '', note: '', at: now, gId: null, rem: 30 },
      notes: { text: '', at: now },
      expenses: { project: '', amount: 0, desc: '', date: today(), createdAt: now },
      clients: { name: '', phone: '', email: '', address: '', notes: '', createdAt: now, updatedAt: now },
      quotes: { status: 'pending', createdAt: now, updatedAt: now }
    }[c] || {};
    const v = { ...base, ...f };
    if (c === 'expenses') v.amount = Number(v.amount) || 0;
    if (c === 'events' && v.from && !f.to) { const [h, m] = v.from.split(':').map(Number); v.to = String(Math.min(23, h + 1)).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0'); }
    const id = newId(PREFIX[c] || 'i');
    await sync(env, key, { [c + '/' + id]: { t: now, v } });
    return { created: c + '/' + id, item: v, note: 'יופיע באפליקציה בסנכרון הבא (פתיחה או רענון).' };
  }
  if (name === 'update_item') {
    if (!cur) throw new Error('לא נמצא פריט ' + path);
    const now = Date.now(), v = { ...cur, ...(a.fields || {}) };
    if ('updatedAt' in cur) v.updatedAt = now;
    if (a.collection === 'todos' && a.fields && 'done' in a.fields) Object.assign(v, a.fields.done ? { doneDay: today(), doneAt: now } : { doneDay: '' });
    await sync(env, key, { [path]: { t: now, v } });
    return { updated: path, item: trim(v) };
  }
  if (name === 'delete_item') {
    if (!cur) throw new Error('לא נמצא פריט ' + path);
    await sync(env, key, { [path]: { t: Date.now(), d: 1 } });
    return { deleted: path };
  }
  throw new Error('כלי לא מוכר: ' + name);
}

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
async function rpc(env, key, m) {
  const id = m.id;
  const ok = result => ({ jsonrpc: '2.0', id, result });
  const bad = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  switch (m.method) {
    case 'initialize': {
      const want = m.params && m.params.protocolVersion;
      return ok({ protocolVersion: PROTOCOLS.includes(want) ? want : PROTOCOLS[1],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'grinplastch', title: 'גרינפלסטש', version: '1.0.0' },
        instructions: 'זה המחבר לאפליקציית העסק של גרינפלסטש הנדסה: הצעות מחיר, לקוחות, הוצאות, משימות, יומן ופתקים. התאריכים לפי שעון ישראל. לענות בעברית.' });
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({ tools: TOOLS });
    case 'tools/call': {
      const p = m.params || {};
      try {
        const res = await callTool(env, key, p.name, p.arguments);
        return ok({ content: [{ type: 'text', text: JSON.stringify(res, null, 1) }], structuredContent: res });
      } catch (e) {
        return ok({ content: [{ type: 'text', text: 'שגיאה: ' + (e && e.message || e) }], isError: true });
      }
    }
    case 'resources/list': return ok({ resources: [] });
    case 'prompts/list': return ok({ prompts: [] });
    default: return bad(-32601, 'Method not found: ' + m.method);
  }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const key = decodeURIComponent(url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] || '');
    if (!/^[A-Za-z0-9_-]{20,}$/.test(key)) return new Response('Not found', { status: 404 });
    if (req.method === 'GET') return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
    if (req.method === 'DELETE') return new Response(null, { status: 204 });
    if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
    let body; try { body = await req.json(); } catch (_) {
      return Response.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 });
    }
    const msgs = Array.isArray(body) ? body : [body];
    const out = [];
    for (const m of msgs) { if (m && m.method && m.id !== undefined && m.id !== null) out.push(await rpc(env, key, m)); }
    if (!out.length) return new Response(null, { status: 202 });
    return Response.json(Array.isArray(body) ? out : out[0]);
  }
};
