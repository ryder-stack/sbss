// Spelling and grammar. Both run on this device; no text is sent anywhere.
{
const {store} = App, N = App.schema.nodes;
const text = async (id, file) => document.getElementById(id)?.textContent ?? await fetch('vendor/' + file).then(r => { if (!r.ok) throw new Error('Couldn’t load the dictionary.'); return r.text(); });
const get = src => new Promise((ok, no) => { if (window.Nspell) return ok(); const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = no; document.head.append(s); });
const paint = 'highlights' in (window.CSS || {}) && typeof Highlight === 'function';
const on = {fn: () => {}};
let sp = null, loading = null, known = new Map();
const LS = k => { try { return JSON.parse(localStorage.getItem('sbs.' + k)) ?? []; } catch { return []; } }, put = (k, v) => { try { localStorage.setItem('sbs.' + k, JSON.stringify(v)); } catch {} };
const fold = w => w.replace(/[’‘]/g, "'");
const stem = w => fold(w).replace(/'s$|'$/i, '');

const load = () => loading ??= (async () => {
  await get('vendor/nspell.js'); const [aff, dic] = await Promise.all([text('dict-aff', 'en-gb-aff.txt'), text('dict-dic', 'en-gb-dic.txt')]);
  const s = Nspell.default(aff, dic); for (const w of App.LORE) s.add(w); for (const w of store.words()) s.add(w); sp = s; known.clear(); on.fn();
})().catch(e => { loading = null; console.warn(e); });
const good = w0 => {
  const w = stem(w0); if (w.length < 2) return true; let v = known.get(w); if (v !== undefined) return v;
  const low = w.toLowerCase(), cap = w[0].toUpperCase() + low.slice(1), base = w.replace(/s$/, '');
  v = sp.correct(w) || (w !== low && w[0] === w[0].toUpperCase() && sp.correct(low)) || (w === w.toUpperCase() && sp.correct(cap)) || w[0] !== low[0] && base !== w && base.length > 3 && sp.correct(base) || !!sp.correct(fold(w0));
  known.set(w, v); return v;
};
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*['’]?/gu;
const memo = new WeakMap(); let epoch = 0;
const spelling = n => {          // text block -> [{a, b, w}]
  if (!sp) return []; const m = memo.get(n); if (m?.e === epoch) return m.v; const t = n.textBetween(0, n.content.size, null, '\n'), v = [];
  for (const x of t.matchAll(WORD)) { if (/\d/.test(t[x.index - 1] || '') || /[@/]/.test(t[x.index - 1] || '')) continue; if (!good(x[0])) { const w = x[0].replace(/['’]s?$/i, ''); v.push({a: x.index, b: x.index + w.length, w}); } }
  memo.set(n, {e: epoch, v}); return v;
};
const suggest = w => { const s = sp ? sp.suggest(fold(w)) : []; return s.slice(0, 4); };
const refreshWords = () => { epoch++; known.clear(); on.fn(); };

/* Grammar lives in a worker, one paragraph at a time, remembered by its text. */
let worker = null, state = 'off', seq = 0; const done = new Map(), wait = new Map(), ask = new Map(), skip = new Set(LS('skip'));
const startG = () => {
  if (worker || document.getElementById('dict-dic')) return; state = 'loading';
  try {
    worker = new Worker('vendor/grammar.js');
    worker.onmessage = ({data: d}) => { if (d.ready) state = 'on'; else if (d.failed) { state = 'failed'; console.warn('grammar', d.failed); wait.clear(); ask.clear(); } else { const t = ask.get(d.id); ask.delete(d.id); wait.delete(t); done.set(t, d.out); if (done.size > 9000) done.delete(done.keys().next().value); } gSoon(); };
    worker.onerror = e => { state = 'failed'; console.warn('grammar', e.message); wait.clear(); ask.clear(); gSoon(); };
  } catch (e) { state = 'failed'; console.warn(e); }
};
let gT; const gSoon = () => { gT ??= setTimeout(() => { gT = null; on.fn(true); }, 200); };
const blockText = n => n.textBetween(0, n.content.size, null, '\n');
const grammar = (n, want = true) => {   // null while unknown
  if (n.type === N.heading) return []; const t = blockText(n); if (t.trim().length < 6) return []; const v = done.get(t);
  if (v) return v.filter(x => !skip.has(x.k + '|' + t.slice(x.a, x.b) + '|' + x.msg));
  if (want && state !== 'failed') { startG(); if (worker && !wait.has(t)) { const id = ++seq; wait.set(t, id); ask.set(id, t); worker.postMessage({id, text: t}); } }
  return null;
};

App.prose = {
  on, paint, load, get ready() { return !!sp; }, spelling, suggest, grammar, get gstate() { return document.getElementById('dict-dic') ? 'offline' : state; },
  add(w) { store.addWord(stem(w)); sp?.add(stem(w)); refreshWords(); },
  refreshWords() { if (sp) for (const w of [...App.LORE, ...store.words()]) sp.add(w); refreshWords(); },
  ignore(x, t) { skip.add(x.k + '|' + t.slice(x.a, x.b) + '|' + x.msg); put('skip', [...skip].slice(-2000)); on.fn(); }
};
}
