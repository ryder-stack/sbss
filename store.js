// Saving. Every document is written to this browser (IndexedDB) and, when the page
// runs on claude.ai, to the artifact's own database as well, one entry per chapter.
// The installed app uses a private GitHub repository for the second copy instead (app-only/github.js).
{
const DBN = 'side-by-side-writer';
let idb = null;
const docs = new Map();          // id -> record {id,title,author,rights,created,updated,words,links,locked,pos,html,rev,baseRev,hashes,dirty}
const subs = new Set();
const mine = new Set();          // revisions written from this tab
let cloud = null, cloudState = 'none', problem = '';   // none | on | error

const say = (type, d) => subs.forEach(f => f(type, d));
const openIdb = () => new Promise(res => {
  try {
    const r = indexedDB.open(DBN, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('docs', {keyPath: 'id'});
      r.result.createObjectStore('vers', {keyPath: 'id'}).createIndex('doc', 'doc');
      r.result.createObjectStore('parts', {keyPath: 'h'});
    };
    r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
  } catch { res(null); }
});
const idbDo = (mode, f, name = 'docs') => new Promise((res, rej) => {
  if (!idb) return rej(new Error('no local store'));
  const t = idb.transaction(name, mode), q = f(t.objectStore(name));
  t.oncomplete = () => res(q?.result); t.onerror = t.onabort = () => rej(t.error);
});
const putLocal = async r => { try { await idbDo('readwrite', s => s.put(r)); return true; } catch { return false; } };

// 53-bit string hash: names each saved chapter by its content.
const hash = s => {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + '-' + s.length.toString(36);
};
// Split at headings. A stored entry may hold 256 KiB, so 60,000 characters is safe even in Cyrillic.
const MAX = 60000;
const chunk = html => {
  const out = []; let cur = '';
  const push = () => { while (cur.length > MAX) { out.push(cur.slice(0, MAX)); cur = cur.slice(MAX); } if (cur) out.push(cur); cur = ''; };
  for (const part of html.split(/(?=<h[1-6][\s>])|(?<=<\/p>)(?=<p[\s>])/)) {
    if (/^<h[1-6]/.test(part) || cur.length + part.length > MAX) push();   // every chapter apart, so edits to two chapters never collide
    cur += part;
  }
  push();
  return out;
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const tryDb = async f => {
  for (let i = 0; ; i++) {
    try { return await f(); }
    catch (e) { if (i >= (e?.code === 'resource_exhausted' ? 9 : 4) || !['unavailable', 'resource_exhausted'].includes(e?.code)) throw e; await sleep(Math.min(15000, 600 * 2 ** i) + Math.random() * 400); }
  }
};
const pool = async (items, n, f) => { const q = [...items]; await Promise.all(Array.from({length: n}, async () => { while (q.length) await f(q.shift()); })); };
const META = ['title', 'author', 'rights', 'created', 'updated', 'words', 'links', 'notes', 'status', 'pair', 'of', 'locked', 'trail', 'places'];
// Bookmarks from two copies of a document: the newer change to each one wins, deletions included.
const places = (a, b) => { const o = {...a}; for (const [k, v] of Object.entries(b || {})) if (!o[k] || (v?.u || 0) > (o[k].u || 0)) o[k] = v; return Object.keys(o).length ? {places: o} : {}; };
const pick = r => Object.fromEntries(META.filter(k => r[k] !== undefined).map(k => [k, r[k]]));

const sent = new Set();           // chapters already uploaded, so an interrupted upload carries on where it stopped
const pushing = new Map();
const again = async (id, n = 0) => { try { await doPush(id); } catch (e) { if (e?.code !== 'stale' || n > 3) throw e; await again(id, n + 1); } };     // stale: changed elsewhere since it was read
const push = id => {
  const p = (pushing.get(id) || Promise.resolve()).then(() => again(id)).catch(e => { cloudState = 'error'; console.warn('cloud save', e?.code || e); say('status'); }).then(() => pushVersions(id)).catch(() => {});
  pushing.set(id, p); return p;
};
async function doPush(id) {
  let r = docs.get(id);
  if (!cloud || !r?.dirty || r.html == null) return;
  const ref = cloud.doc('docs/' + id), snap = await tryDb(() => ref.get()), was = snap.exists ? snap.data() : null;
  if (was && !was.deleted && was.rev !== r.baseRev && was.rev !== r.pend && !mine.has(was.rev)) { await reconcile(r, was); return; }
  const stamp = r.updated, parts = chunk(r.html), hashes = parts.map(hash), have = new Set(was?.hashes || []);
  const todo = new Map(); hashes.forEach((h, i) => { if (cloud.has ? !cloud.has(`docs/${id}/parts/${h}`) : !have.has(h) && !sent.has(id + '/' + h)) todo.set(h, parts[i]); });
  await pool(todo.entries(), 4, ([h, html]) => tryDb(() => cloud.doc(`docs/${id}/parts/${h}`).set({html})).then(() => sent.add(id + '/' + h)));
  const rev = App.uid(); mine.add(rev); r.pend = rev; await putLocal(r);
  await tryDb(() => ref.set({...pick(r), hashes, rev}));
  delete r.pend; r.baseRev = rev; r.hashes = hashes;
  if (r.updated === stamp) r.dirty = false; else later(id);
  cloudState = 'on'; await putLocal(r); say('status');
  const keep = new Set([...hashes, ...await versionParts(id)]);
  pool([...have].filter(h => !keep.has(h)), 3, h => (sent.delete(id + '/' + h), cloud.doc(`docs/${id}/parts/${h}`).delete()).catch(() => {}));
}
// Changed on another device since this one last synced. Edits to different chapters are joined;
// if the same chapter changed in both places, both versions are kept.
const span = (base, now) => { let a = 0, e = 0; while (a < base.length && a < now.length && base[a] === now[a]) a++; while (e < base.length - a && e < now.length - a && base.at(-1 - e) === now.at(-1 - e)) e++; return {a, b: base.length - e, put: now.slice(a, now.length - e)}; };
async function reconcile(r, theirs) {
  const base = r.hashes || [], parts = chunk(r.html), ours = parts.map(hash), stamp = r.updated;
  if (ours.join() === theirs.hashes?.join()) { Object.assign(r, {baseRev: theirs.rev, hashes: ours, links: {...theirs.links, ...r.links}, notes: {...theirs.notes, ...r.notes}, status: {...theirs.status, ...r.status}, ...places(theirs.places, r.places)}); return later(r.id, true); }      // same words, so nothing to settle
  const o = span(base, ours), t = span(base, theirs.hashes);
  if (base.length && (o.b <= t.a || t.b <= o.a) && !(o.a === t.a && o.a === o.b && t.a === t.b)) {
    const text = new Map(ours.map((h, i) => [h, parts[i]]));
    const need = new Set([...theirs.hashes, ...base].filter(h => !text.has(h)));
    await pool(need, 6, async h => { const s = await tryDb(() => cloud.doc(`docs/${r.id}/parts/${h}`).get()); if (s.exists) text.set(h, s.data().html); });
    if (r.updated !== stamp) return later(r.id, true);
    const [x, y] = o.b <= t.a ? [o, t] : [t, o];
    const all = [...base.slice(0, x.a), ...x.put, ...base.slice(x.b, y.a), ...y.put, ...base.slice(y.b)];
    if (all.every(h => text.has(h))) {
      Object.assign(r, {html: all.map(h => text.get(h)).join(''), links: {...theirs.links, ...r.links}, notes: {...theirs.notes, ...r.notes}, status: {...theirs.status, ...r.status}, ...places(theirs.places, r.places), baseRev: theirs.rev, hashes: [...theirs.hashes], updated: Date.now()});
      await putLocal(r); say('changed', r.id); say('merged', r); return later(r.id, true);
    }
  }
  if (r.updated !== stamp) return later(r.id, true);
  fork(r, theirs);
}
function fork(r, theirs) {
  const old = r.id, copy = {...r, id: App.uid(), title: r.title + ' (other version)', baseRev: null, hashes: [], dirty: true};
  docs.set(copy.id, copy); putLocal(copy);
  const o = {id: old, ...theirs, baseRev: theirs.rev, html: null, dirty: false};
  docs.set(old, o); putLocal(o);
  say('forked', {from: old, to: copy.id}); later(copy.id, true); if (cloud.slow) { queue.add(old); fetchAll(); }
}

/* Versions: a dated list of the chapters a document was made of. Unchanged chapters are stored once. */
const localVersions = id => idbDo('readonly', s => s.index('doc').getAll(id), 'vers').catch(() => []);
// Chapters that past versions still need. Throws if that can't be known, so nothing is cleared by mistake.
const versionParts = async id => { const s = new Set(); for (const d of (await tryDb(() => cloud.collection(`docs/${id}/vers`).get())).docs) d.data().hashes.forEach(h => s.add(h)); for (const v of await localVersions(id)) v.hashes.forEach(h => s.add(h)); return s; };
async function pushVersions(id) {
  if (!cloud || !docs.get(id)?.baseRev) return;
  const vs = await localVersions(id);
  for (const v of vs.filter(v => !v.up)) {
    await pool(new Set(v.hashes), 4, async h => { const ref = cloud.doc(`docs/${id}/parts/${h}`), p = await idbDo('readonly', s => s.get(h), 'parts'); if (p && !docs.get(id)?.hashes?.includes(h)) await tryDb(() => ref.set({html: p.html})); });
    const {up, ...body} = v; await tryDb(() => cloud.doc(`docs/${id}/vers/${v.id}`).set(body));
    await idbDo('readwrite', s => s.put({...v, up: true}), 'vers');
  }
  for (const v of vs.filter(v => v.auto).sort((a, b) => b.at - a.at).slice(40)) { await cloud.doc(`docs/${id}/vers/${v.id}`).delete().catch(() => {}); await idbDo('readwrite', s => s.delete(v.id), 'vers'); }
}

const timers = new Map();
const later = (id, soon) => {
  if (!cloud) return;
  const t = timers.get(id) || {first: Date.now()};
  clearTimeout(t.h);
  t.h = setTimeout(() => { timers.delete(id); push(id); }, soon ? 300 : cloud.gap ? cloud.gap(t.first) : Date.now() - t.first > 20000 ? 0 : 3000);
  timers.set(id, t);
};

async function pull(id) {
  for (let go = 0; go < 3; go++) {
    const m = (await tryDb(() => cloud.doc('docs/' + id).get())).data();
    if (!m || m.deleted) return null;
    const got = new Map(), need = new Set(m.hashes), had = docs.get(id);
    if (had?.html != null) for (const p of chunk(had.html)) { const h = hash(p); if (need.has(h)) got.set(h, p); }
    if (!cloud.has && !got.size) try { for (const d of (await cloud.collection(`docs/${id}/parts`).get()).docs) if (need.has(d.id)) got.set(d.id, d.data().html); } catch {}
    await pool([...need].filter(h => !got.has(h)), 6, async h => { const s = await tryDb(() => cloud.doc(`docs/${id}/parts/${h}`).get()); if (s.exists) got.set(h, s.data().html); });
    if (m.hashes.every(h => got.has(h))) {
      say('flush', id); if (docs.get(id)?.dirty) { later(id, true); return docs.get(id); }     // written on while this was arriving
      const old = docs.get(id), r = {...JSON.parse(JSON.stringify(m)), id, pos: old?.pos, html: m.hashes.map(h => got.get(h)).join(''), baseRev: m.rev, dirty: false};
      docs.set(id, r); await putLocal(r); return r;
    }
    await sleep(1200);
  }
  throw new Error('Some of this document has not arrived yet. Try again in a moment.');
}

// The installed app fetches the text of every document as it changes, so all of it can be read with no signal.
const queue = new Set(); let fetching = false;
const fetchAll = async () => {
  if (fetching) return; fetching = true;
  try { for (const id of queue) { queue.delete(id); const r = docs.get(id); if (!r) continue; const was = r.baseRev, had = r.html != null; await pull(id); if (docs.get(id)?.baseRev !== was || !had) say('changed', id); say('status'); } }
  catch (e) { console.warn('fetch', e?.code || e); setTimeout(() => { for (const r of docs.values()) if (r.html == null) queue.add(r.id); fetchAll(); }, 30000); }
  finally { fetching = false; say('status'); }
};
function onCloud(snap) {
  const seen = new Set();
  for (const d of snap.docs) {
    const m = d.data(), id = d.id, r = docs.get(id); seen.add(id);
    if (m.deleted) { if (r && !r.dirty) { docs.delete(id); idbDo('readwrite', s => s.delete(id)).catch(() => {}); say('gone', id); } continue; }
    if (mine.has(m.rev) || r && r.baseRev === m.rev) { if (cloud.slow && r?.html == null) queue.add(id); continue; }
    if (r?.dirty) { later(id, true); continue; }     // doPush sees the clash and keeps both
    if (cloud.slow && r?.html != null) { queue.add(id); continue; }     // keep the copy here until the new one has arrived
    const n = {...JSON.parse(JSON.stringify(m)), id, pos: r?.pos, html: null, baseRev: m.rev, dirty: false};
    docs.set(id, n); putLocal(n); if (cloud.slow) queue.add(id); else say('changed', id);
  }
  if (queue.size) fetchAll();
  if (!snap.metadata.fromCache) for (const r of docs.values()) if (!seen.has(r.id) && r.html != null) { r.baseRev = null; r.dirty = true; later(r.id); }
  else if (r.dirty) later(r.id);
  cloudState = 'on'; say('list'); say('status');
}

// Words Six has added to the dictionary: kept here, online, and in hard saves.
let words = new Set(); try { words = new Set(JSON.parse(localStorage.getItem('sbs.words')) || []); } catch {}
const keepWords = () => { try { localStorage.setItem('sbs.words', JSON.stringify([...words])); } catch {} };
let wT; const pushWords = () => { if (!cloud) return; clearTimeout(wT); wT = setTimeout(async () => { try { const ref = cloud.doc('settings/words'), s = await tryDb(() => ref.get()), was = s.data()?.list || []; for (const w of was) words.add(w); keepWords(); if (words.size > was.length) await tryDb(() => ref.set({list: [...words].slice(-8000)})); say('words'); } catch (e) { console.warn('words', e?.code || e); } }, 1500); };
// Names and writing rules drawn from the books. The installed app's own code is public, so it carries none
// of them; they arrive from the private repository or from a hard save.
let setup = null; try { setup = App.standalone ? JSON.parse(localStorage.getItem('sbs.setup')) : null; } catch {}
const useSetup = (s, share) => {
  if (!App.standalone || !Array.isArray(s?.lore)) return;
  setup = {lore: s.lore.filter(w => typeof w === 'string' && w.length < 60).slice(0, 20000), rules: (Array.isArray(s.rules) ? s.rules : []).filter(r => { try { return typeof r[0] === 'string' && new RegExp(r[1], r[2]); } catch { return false; } })};
  try { localStorage.setItem('sbs.setup', JSON.stringify(setup)); } catch {}
  App.LORE = setup.lore; App.RULES = setup.rules; say('words'); if (share && cloud) shareSetup();
};
const shareSetup = async () => { try { const ref = cloud.doc('settings/setup'), s = await tryDb(() => ref.get()); if (s.exists) useSetup(s.data()); else if (setup) await tryDb(() => ref.set(setup)); } catch (e) { console.warn('setup', e?.code || e); } };
if (setup) { App.LORE = setup.lore; App.RULES = setup.rules; }
const addWords = l => { for (const w of l) if (typeof w === 'string' && w.length < 60) words.add(w); keepWords(); pushWords(); say('words'); };

const SYNC = 'sbs.sync';
const github = cfg => {
  cloud?.close?.(); problem = ''; cloudState = 'none';
  cloud = App.github({...cfg, onState: (s, text) => { const was = cloudState; problem = text || ''; cloudState = s === 'on' ? 'on' : 'error'; if (was !== cloudState) { if (s === 'on') for (const r of docs.values()) if (r.dirty && r.html != null) later(r.id, true); say('status'); } }});
  cloud.collection('docs').onSnapshot(onCloud); cloud.collection('settings').onSnapshot(() => { pushWords(); shareSetup(); }); say('status');
};
App.store = {
  sync1: {      // the private repository this device syncs with
    get now() { try { return JSON.parse(localStorage.getItem(SYNC)); } catch { return null; } },
    async connect(cfg) { await App.githubTest(cfg); localStorage.setItem(SYNC, JSON.stringify(cfg)); sent.clear(); github(cfg); },
    stop() { localStorage.removeItem(SYNC); cloud?.close?.(); cloud = null; cloudState = 'none'; problem = ''; say('status'); },
    go() { for (const [id, t] of timers) { clearTimeout(t.h); timers.delete(id); push(id); } return cloud?.poll?.(); }
  },
  get problem() { return problem; }, get waiting() { return !!cloud?.slow && [...docs.values()].some(r => r.html == null); },
  setup: () => App.standalone ? setup : {lore: App.LORE, rules: App.RULES}, useSetup: s => useSetup(s, true),
  words: () => words, addWord: w => addWords([w]), addWords,
  docs, on: f => subs.add(f),
  get where() { return cloud && cloudState !== 'error' ? 'cloud' : idb ? 'local' : 'memory'; },
  get failed() { return cloudState === 'error' || !!cloud && !navigator.onLine; },
  get hosted() { return !!cloud; },
  get busy() { return [...docs.values()].some(r => r.dirty) && !!cloud; },
  list: () => [...docs.values()].sort((a, b) => b.updated - a.updated),
  async init() {
    idb = await openIdb();
    if (idb) try { for (const r of await idbDo('readonly', s => s.getAll())) docs.set(r.id, r); } catch {}
    const again = () => { for (const r of docs.values()) if (r.dirty && r.html != null) later(r.id, true); };
    addEventListener('online', () => { again(); pushWords(); }); setInterval(() => { if (cloudState === 'error') again(); }, 30000);
    if (App.standalone) { document.addEventListener('visibilitychange', () => { if (document.hidden) setTimeout(() => App.store.sync1.go(), 0); }); const cfg = App.store.sync1.now; if (cfg) github(cfg); return; }
    (async () => {
      cloud = await window.claude?.use?.('db').catch(() => null) || null;
      if (!cloud) return;
      pushWords();
      cloud.collection('docs').onSnapshot(onCloud, () => { cloud = null; cloudState = 'none'; say('status'); });
    })();
  },
  create(o = {}) {
    const now = Date.now(), r = {id: App.uid(), title: 'Untitled document', author: '', created: now, updated: now, words: 0, links: {}, notes: {}, status: {}, trail: [], html: '<p></p>', baseRev: null, hashes: [], dirty: true, ...o};
    docs.set(r.id, r); return r;
  },
  async load(id) {
    const r = docs.get(id); if (!r) return null;
    if (r.html != null) return r;
    if (!cloud) for (let i = 0; i < 40 && !cloud; i++) await sleep(250);
    if (!cloud) throw new Error('This document is saved online and can’t be reached right now.');
    return pull(id);
  },
  async save(r) {                 // content or title changed
    if (!docs.has(r.id)) docs.set(r.id, r);
    r.updated = Math.max(Date.now(), r.updated + 1); r.dirty = true;
    say('status'); const ok = await putLocal(r); r.unsaved = false;
    if (!ok && !cloud) say('unsafe');
    later(r.id); say('status');
  },
  async version(r, label, auto = false) {
    const parts = chunk(r.html), v = {id: App.uid(), doc: r.id, at: Date.now(), label, auto, words: r.words, hashes: parts.map(hash), up: false};
    try {
      const last = (await localVersions(r.id)).sort((a, b) => b.at - a.at)[0];
      if (last && last.hashes.join() === v.hashes.join()) return last;
      await idbDo('readwrite', s => { v.hashes.forEach((h, i) => s.put({h, html: parts[i]})); }, 'parts');
      await idbDo('readwrite', s => s.put(v), 'vers'); later(r.id); return v;
    } catch { return null; }
  },
  async versions(id) {
    const m = new Map((await localVersions(id)).map(v => [v.id, v]));
    if (cloud) try { for (const d of (await cloud.collection(`docs/${id}/vers`).get()).docs) if (!m.has(d.id)) m.set(d.id, {...d.data(), id: d.id, up: true}); } catch {}
    return [...m.values()].sort((a, b) => b.at - a.at);
  },
  async versionHTML(v) {
    const got = new Map();
    await pool(new Set(v.hashes), 6, async h => {
      let p = await idbDo('readonly', s => s.get(h), 'parts').catch(() => null);
      if (!p && cloud) p = (await tryDb(() => cloud.doc(`docs/${v.doc}/parts/${h}`).get())).data();
      if (p) got.set(h, p.html);
    });
    if (!v.hashes.every(h => got.has(h))) throw new Error('Part of this version can’t be reached right now.');
    return v.hashes.map(h => got.get(h)).join('');
  },
  // A hard save carries each document's trail of content fingerprints, so two copies can tell which is newer.
  async hardSave() {
    const out = [];
    for (const r0 of [...docs.values()]) {
      const r = await App.store.load(r0.id); if (!r) continue;
      const h = hash(r.html); if (r.trail?.at(-1) !== h) { r.trail = [...(r.trail || []), h].slice(-60); putLocal(r); }
      out.push({...pick(r), id: r.id, html: r.html});
    }
    return JSON.stringify({app: 'side-by-side-writer', v: 1, at: Date.now(), words: [...words], setup: App.store.setup() || undefined, docs: out});
  },
  async sync(list) {
    const n = {added: 0, updated: 0, same: 0, both: []};
    for (const f of list) {
      if (typeof f?.id !== 'string' || !/^[\w-]+$/.test(f.id) || typeof f.html !== 'string') continue;
      const html = App.docHTML(App.fromHTML(f.html));      // only what the editor itself allows
      const fh = hash(html), here = docs.has(f.id) ? await App.store.load(f.id) : null, body = {...pick(f), title: String(f.title || 'Untitled document'), html};
      const lh = here && hash(here.html), trail = [...new Set([...(f.trail || []), fh])].slice(-60);
      if (!here) { await App.store.save(App.store.create({...body, id: f.id, trail})); n.added++; }
      else if (lh === fh || (here.trail || []).includes(fh)) { const was = JSON.stringify(here.places || {}); here.trail = [...new Set([...(here.trail || []), ...trail, lh])].slice(-60); Object.assign(here, places(here.places, f.places)); if (JSON.stringify(here.places || {}) !== was) { await App.store.save(here); n.updated++; } else { putLocal(here); n.same++; } }
      else if (trail.includes(lh)) { await App.store.version(here, 'Before loading a hard save'); Object.assign(here, body, {trail}, places(here.places, f.places)); await App.store.save(here); say('changed', f.id); n.updated++; }
      else { const c = App.store.create({...body, title: body.title + ' (other version)', trail}); await App.store.save(c); n.both.push([f.id, c.id]); }
    }
    say('list'); return n;
  },
  retry: id => push(id),
  keep: r => putLocal(r),         // small details that need no sync of their own
  async remove(id) {
    const r = docs.get(id); docs.delete(id); clearTimeout(timers.get(id)?.h);
    try { await idbDo('readwrite', s => s.delete(id)); } catch {}
    if (cloud) {
      await pushing.get(id); if (cloud.clear) { cloud.clear('docs/' + id); }
      const rev = App.uid(); mine.add(rev);
      try { await cloud.doc('docs/' + id).set({deleted: true, rev, title: '', hashes: []}); } catch {}
      if (!cloud?.clear) for (const c of ['vers', 'parts']) { const l = await cloud.collection(`docs/${id}/${c}`).get().catch(() => null); if (l) pool(l.docs, 3, d => cloud.doc(`docs/${id}/${c}/${d.id}`).delete().catch(() => {})); }
    }
    say('list'); return r;
  },
  _chunk: chunk, _hash: hash
};
}
