// Sync through a private GitHub repository that belongs to the writer. It offers the same small
// interface as the database the app was first written for: doc().get/set/delete, collection().get/onSnapshot.
// Chapters are gathered up and written together with the document's entry, as one commit.
{
const fail = (code, message) => Object.assign(new Error(message || code), {code});
const MSG = {
  auth: 'Sync needs a new key',
  denied: 'Sync key can’t write to the repository',
  missing: 'Sync can’t find the repository',
  public: 'Sync stopped: the repository is public'
};
const bytes = new TextEncoder();
const blobSha = async s => {      // the name Git itself gives this text
  const b = bytes.encode(s), h = bytes.encode(`blob ${b.length}\0`), a = new Uint8Array(h.length + b.length); a.set(h); a.set(b, h.length);
  return [...new Uint8Array(await crypto.subtle.digest('SHA-1', a))].map(x => x.toString(16).padStart(2, '0')).join('');
};
const each = async (items, n, f) => { const q = [...items]; await Promise.all(Array.from({length: n}, async () => { while (q.length) await f(q.shift()); })); };
const isPart = p => p.includes('/parts/');
const fileOf = p => p + (isPart(p) ? '.html' : '.json');
const wrap = (id, v) => ({id, exists: v !== undefined, data: () => v});

App.github = ({repo, token, onState = () => {}}) => {
  const base = 'https://api.github.com/repos/' + repo;
  const files = new Map();        // path -> blob name, as last seen in the repository
  const json = new Map();         // blob name -> text, for the small entries
  const up = new Map(), down = new Set();          // waiting for the next commit
  const subs = [], old = new Set();
  const writes = [];             // when this device last wrote; GitHub allows 500 writes an hour, and a save takes three
  let head = null, branch = null, etag = null, checked = false, stopped = null, closed = false, pause = 0, timer = null, chain = Promise.resolve();
  const lock = f => { const p = chain.then(f); chain = p.catch(() => {}); return p; };
  const stop = code => { stopped = code; onState(code, MSG[code]); return fail(code, MSG[code]); };

  const call = async (path, {method = 'GET', body, headers = {}} = {}) => {
    if (closed) throw fail('closed'); if (stopped) throw fail(stopped, MSG[stopped]);
    if (Date.now() < pause) throw fail('resource_exhausted', 'GitHub asked the app to wait a moment.');
    if (method !== 'GET') writes.push(Date.now());
    let r;
    try {
      r = await fetch(base + path, {method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(method === 'GET' ? 30000 : 120000), headers: {Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(body ? {'Content-Type': 'application/json'} : {}), ...headers}, body: body && JSON.stringify(body)});
    } catch { throw fail('unavailable', 'GitHub can’t be reached right now.'); }
    if (r.ok || r.status === 304) return r;
    const m = (await r.json().catch(() => ({}))).message || '';
    if (r.status === 401) throw stop('auth');
    if (r.status === 429 || r.status === 403 && (r.headers.get('retry-after') || r.headers.get('x-ratelimit-remaining') === '0' || /rate limit|abuse/i.test(m))) {
      const reset = r.headers.get('x-ratelimit-remaining') === '0' && +r.headers.get('x-ratelimit-reset') * 1000 - Date.now();
      pause = Date.now() + Math.min(3.6e6, Math.max(+r.headers.get('retry-after') * 1000 || 0, reset || 0, 60000)); throw fail('resource_exhausted', m);
    }
    if (r.status === 403) throw stop('denied');
    if (r.status === 404) throw fail('missing', m);
    if (r.status === 409) throw fail('empty', m);
    if (r.status === 422) throw fail('refused', m);
    throw fail('unavailable', 'GitHub answered with an error (' + r.status + ').');
  };
  const read = async (path, o) => (await call(path, o)).json();

  // The repository must be private. Looked at each time the app starts, before anything is written.
  const check = async () => {
    let r; try { r = await read(''); } catch (e) { throw e.code === 'missing' ? stop('missing') : e; }
    if (r.private !== true) throw stop('public');
    branch = r.default_branch || 'main'; checked = true;
  };
  const start = async () => {     // a brand new repository has no first commit to build on
    await call('/contents/README.md', {method: 'PUT', body: {message: 'Start', branch, content: btoa('Side by Side Scribe keeps its documents here. Keep this repository private.\n')}});
  };
  const refresh = async force => {
    if (!checked) await check();
    let r; const ask = () => call('/git/ref/heads/' + encodeURIComponent(branch), etag && !force ? {headers: {'If-None-Match': etag}} : {});
    try { r = await ask(); } catch (e) { if (!['empty', 'missing'].includes(e.code)) throw e; await start(); r = await ask(); }
    if (r.status === 304) return false;
    const sha = (await r.json()).object.sha, tag = r.headers.get('etag');
    if (sha === head) { etag = tag; return false; }
    if (old.has(sha) && !force) return false;       // an answer from before our own last commit
    const t = await read(`/git/trees/${sha}?recursive=1`); if (t.truncated) throw fail('full', 'The repository holds too many files to read.');
    const now = new Map(t.tree.filter(x => x.type === 'blob').map(x => [x.path, x.sha])), first = !head, touched = new Set();
    for (const p of new Set([...now.keys(), ...files.keys()])) if (now.get(p) !== files.get(p)) touched.add(p.split('/').slice(0, 2).join('/').replace(/\.json$/, ''));
    for (const p of [...down]) if (touched.has(p.split('/').slice(0, 2).join('/'))) down.delete(p);     // another device may need them now
    files.clear(); now.forEach((v, k) => files.set(k, v)); if (head) old.add(head); head = sha; etag = tag;
    for (const s of subs) if (first || [...touched].some(p => p.startsWith(s.c + '/'))) s.go();
    return true;
  };

  const blob = async (sha, keep) => {
    if (json.has(sha)) return json.get(sha);
    const s = await (await call('/git/blobs/' + sha, {headers: {Accept: 'application/vnd.github.raw+json'}})).text();
    if (keep) json.set(sha, s); return s;
  };
  const ready = () => head ? null : lock(() => head ? null : refresh());

  // Everything waiting goes up as one commit. `guard` is an entry that must not have changed since it was read.
  const commit = guard => lock(async () => {
    for (let go = 0; go < 5; go++) {
      if (!head || go) await refresh(go > 0);
      if (guard && guard.seen !== undefined && (files.get(guard.path) || null) !== guard.seen) throw fail('stale');
      if (guard?.needs) for (const h of guard.needs) if (!files.has(h) && !up.has(h)) throw fail('stale');
      const adds = [...up], cuts = [...down].filter(p => files.has(p) && !up.has(p)), done = new Map(), entries = [];
      for (const [p, s] of adds) { const sha = await blobSha(s); done.set(p, sha); if (files.get(p) !== sha) entries.push({path: p, mode: '100644', type: 'blob', content: s}); }
      for (const p of cuts) entries.push({path: p, mode: '100644', type: 'blob', sha: null});
      if (entries.length) {
        let tree = head, set = [], size = 0;
        const send = async () => { tree = (await read('/git/trees', {method: 'POST', body: {base_tree: tree, tree: set}})).sha; set = []; size = 0; };
        for (const e of entries) { const n = e.content?.length || 0; if (set.length && (size + n > 900000 || set.length >= 200)) await send(); set.push(e); size += n; }
        await send();
        const sha = (await read('/git/commits', {method: 'POST', body: {message: guard?.note || 'Save', tree, parents: [head]}})).sha;
        try { await call('/git/refs/heads/' + encodeURIComponent(branch), {method: 'PATCH', body: {sha, force: false}}); }
        catch (e) { if (['refused', 'empty'].includes(e.code)) continue; throw e; }      // another device got there first
        old.add(head); head = sha;
      }
      for (const [p, s] of adds) { files.set(p, done.get(p)); if (!isPart(p)) json.set(done.get(p), s); if (up.get(p) === s) up.delete(p); }
      for (const p of cuts) { files.delete(p); down.delete(p); }
      onState('on'); return;
    }
    throw fail('unavailable', 'Another device kept saving at the same moment.');
  });

  const doc = path => {
    const f = fileOf(path), id = path.split('/').pop(), part = isPart(path);
    const ref = {
      id, seen: undefined,
      async get() {
        await ready(); if (part && up.has(f)) return wrap(id, {html: up.get(f)});
        const sha = files.get(f); ref.seen = sha || null; if (!sha) return wrap(id, undefined);
        const s = await blob(sha, !part); return wrap(id, part ? {html: s} : JSON.parse(s));
      },
      async set(v) {
        if (part) { down.delete(f); up.set(f, v.html); return; }       // goes up with its document
        const s = JSON.stringify(v, null, 1), top = /^docs\/[^/]+$/.test(path); up.set(f, s);
        try { await commit({path: f, seen: ref.seen, needs: top && !v.deleted ? v.hashes.map(h => `${path}/parts/${h}.html`) : null, note: top ? (v.deleted ? 'Delete a document' : 'Save ' + (v.title || 'a document')).slice(0, 120) : 'Save'}); }
        catch (e) { if (up.get(f) === s) up.delete(f); throw e; }
        ref.seen = files.get(f);
      },
      async delete() { up.delete(f); down.add(f); }
    };
    return ref;
  };
  const collection = c => {
    const get = async () => {
      await ready(); const list = [...files.keys()].filter(p => p.startsWith(c + '/') && !p.slice(c.length + 1).includes('/') && p.endsWith('.json')), docs = [];
      await each(list, 6, async p => { const sha = files.get(p); if (sha) docs.push(wrap(p.slice(c.length + 1, -5), JSON.parse(await blob(sha, true)))); });
      return {docs, size: docs.length, metadata: {fromCache: false}};
    };
    return {get, onSnapshot(f) {
      const s = {c, busy: false, again: false, go() { if (s.busy) { s.again = true; return; } s.busy = true; get().then(f).catch(() => { s.again = false; head && setTimeout(() => s.go(), 20000); }).finally(() => { s.busy = false; if (s.again) { s.again = false; s.go(); } }); }};
      subs.push(s); if (head) s.go();
    }};
  };

  const poll = async () => {
    clearTimeout(timer); if (closed) return;
    try { await lock(() => refresh()); if (!stopped) onState('on'); } catch (e) { if (!stopped && !closed) onState('error'); }
    clearTimeout(timer); if (!closed && !stopped && !document.hidden) timer = setTimeout(poll, 20000);
  };
  const wake = () => { if (!document.hidden && !closed && !stopped) poll(); };
  addEventListener('online', wake); addEventListener('focus', wake); document.addEventListener('visibilitychange', wake);
  setTimeout(poll, 0);

  // How long to wait before the next save: three seconds after typing pauses, or while typing carries on,
  // every 15 seconds. Both stretch as the hour's allowance is used up, so saving never has to stop.
  const gap = first => {
    const now = Date.now(); while (writes.length && now - writes[0] > 3.6e6) writes.shift();
    const n = writes.length, space = n < 120 ? 6000 : n < 220 ? 30000 : n < 300 ? 60000 : 180000, free = (writes.at(-1) || 0) + space - now;
    return Math.max(300, free, now - first > 15000 ? 0 : 3000);
  };
  return {doc, collection, poll, gap, slow: true, has: p => files.has(fileOf(p)) || up.has(fileOf(p)),
    clear: p => { for (const f of [...files.keys(), ...up.keys()]) if (f.startsWith(p + '/')) { up.delete(f); down.add(f); } },
    close() { closed = true; clearTimeout(timer); ['online', 'focus'].forEach(e => removeEventListener(e, wake)); document.removeEventListener('visibilitychange', wake); }};
};

// Tried once when the key is entered, so a wrong key or repository is explained there and then.
App.githubTest = async ({repo, token}) => {
  const go = (path, o = {}) => fetch('https://api.github.com/repos/' + repo + path, {cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', ...o, headers: {Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, ...(o.body ? {'Content-Type': 'application/json'} : {})}}).catch(() => { throw new Error('GitHub can’t be reached. Check your connection and try again.'); });
  const r = await go('');
  if (r.status === 401) throw new Error('GitHub didn’t accept that key. Copy it again, or make a new one.');
  if (r.status === 404) throw new Error('That key can’t see that repository. Check the name, and that the key was given access to it.');
  if (!r.ok) throw new Error('GitHub answered with an error (' + r.status + '). Try again in a minute.');
  if ((await r.json()).private !== true) throw new Error('That repository is public, so your books would be too. Make it private first.');
  const w = await go('/git/blobs', {method: 'POST', body: JSON.stringify({content: 'ok', encoding: 'utf-8'})});
  if (w.status === 403 || w.status === 404) throw new Error('That key can read the repository but not write to it. Give it “Contents: Read and write”.');
  if (!w.ok && w.status !== 409) throw new Error('GitHub answered with an error (' + w.status + '). Try again in a minute.');
};
}
