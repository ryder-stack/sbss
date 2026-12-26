// The two-pane editor.
{
const {schema, store, uid, hue, prose} = App, M = schema.marks, N = schema.nodes;
const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) k === 'class' ? e.className = v : k.startsWith('on') ? e.addEventListener(k.slice(2), v) : k in e && k !== 'list' ? e[k] = v : e.setAttribute(k, v); e.append(...kids.filter(k => k != null)); return e; };
const mac = /Mac|iP/.test(navigator.platform), mod = mac ? '⌘' : 'Ctrl+';
const num = n => n.toLocaleString('en-GB');
const clip = (s, n = 90) => (s = s.replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n - 1) + '…' : s;
const LS = {get: (k, d) => { try { return JSON.parse(localStorage.getItem('sbs.' + k)) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('sbs.' + k, JSON.stringify(v)); } catch {} }};
const PATHS = {
  undo: 'M8 5 4 9l4 4M4 9h9a5 5 0 0 1 0 10H9', redo: 'm16 5 4 4-4 4M20 9h-9a5 5 0 0 0 0 10h4', al: 'M4 6h16M4 10h10M4 14h16M4 18h10', ac: 'M4 6h16M7 10h10M4 14h16M7 18h10', ar: 'M4 6h16M10 10h10M4 14h16M10 18h10', aj: 'M4 6h16M4 10h16M4 14h16M4 18h16',
  ul: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01', ol: 'M10 6h10M10 12h10M10 18h10M4 5l1.5-1v4M4 15.500q1.500-1.500 2.500 0T4 20h3', inn: 'M4 5h16M11 10h9M11 14h9M4 19h16M4 9l3 3-3 3', out: 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9l-3 3 3 3',
  full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  mark: 'M7 4h10v16l-5-4-5 4z', search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500 20 20', mic: 'M12 4a2.500 2.500 0 0 1 2.500 2.500v5a2.500 2.500 0 0 1-5 0v-5A2.500 2.500 0 0 1 12 4zM6 11a6 6 0 0 0 12 0M12 17v3', clear: 'M6 5h12M12 5l-2 9M5 19h9M15 14l5 5M20 14l-5 5',
  folder: 'M4 7a1 1 0 0 1 1-1h4l2 2h8a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z', up: 'M12 16V5M7.500 9 12 4.500 16.500 9M5 19h14', plus: 'M12 5v14M5 12h14', lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12v8H6z', pen: 'M5 19l1-4L16 5l3 3L9 18z', x: 'M6 6l12 12M18 6 6 18', panel: 'M4 5h16v14H4zM10 5v14', hl: 'M5 19h14M8 15l-1-3 8-8 4 4-8 8z', prev: 'M6 14l6-6 6 6', next: 'M6 10l6 6 6-6'
};
const icon = n => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'i'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', PATHS[n]); s.append(p); return s; };
const ib = (ic, label, f, x = {}) => el('button', {type: 'button', title: label, 'aria-label': label, onclick: f, ...x}, PATHS[ic] ? icon(ic) : ic);

let toastT; const toast = (msg, act, f) => { const t = $('#toast'); t.replaceChildren(el('span', {}, msg)); if (act) t.append(el('button', {onclick: () => { t.hidden = true; f(); }}, act)); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, act ? 12000 : 5000); };
const oops = e => { console.warn(e); toast(e?.message || 'Something went wrong. Try again.'); };

/* ---------- links and notes inside a document ---------- */
const rangeCache = new WeakMap();
const marksIn = (doc, type = 'rw') => {            // id -> {from, to}
  let c = rangeCache.get(doc); if (!c) rangeCache.set(doc, c = {});
  if (c[type]) return c[type];
  const out = new Map(), t = M[type];
  doc.descendants((n, pos) => { if (n.isText) for (const m of n.marks) if (m.type === t) { const r = out.get(m.attrs.id); if (r) r.to = pos + n.nodeSize; else out.set(m.attrs.id, {from: pos, to: pos + n.nodeSize}); } });
  return c[type] = out;
};
const idsAt = (state, type) => { const {$from} = state.selection, s = new Set(); for (const n of [$from.nodeBefore, $from.nodeAfter]) n?.marks.forEach(m => m.type === M[type] && s.add(m.attrs.id)); return [...s]; };

const chapters = doc => {                          // headings with the text beneath them
  const out = []; let cur = null; const seen = {};
  doc.forEach((n, pos) => {
    if (n.type === N.heading) { const t = n.textContent.trim() || 'Untitled', k = t.toLowerCase(); seen[k] = (seen[k] || 0) + 1; out.push(cur = {t, l: n.attrs.level, pos, key: k + (seen[k] > 1 ? '#' + seen[k] : ''), w: 0, paras: 0, linked: 0}); }
    else if (cur && n.textContent.trim()) { cur.w += App.words({forEach: f => f(n)}); cur.paras++; if (hasLink(n)) cur.linked++; }
    cur && (cur.end = pos + n.nodeSize);
  });
  return out;
};
const linkMemo = new WeakMap();
const hasLink = n => { let v = linkMemo.get(n); if (v === undefined) { v = false; n.descendants(c => { if (c.marks.some(m => m.type === M.rw || m.type === M.cut)) v = true; return !v; }); linkMemo.set(n, v); } return v; };

/* ---------- editor plugins ---------- */
const look = new PM.PluginKey('look');
const LOOK0 = {q: null, hits: [], cur: -1, on: [], src: null};
const findAll = (doc, re) => {
  const hits = []; if (!re) return hits;
  doc.descendants((n, pos) => { if (!n.isTextblock) return hits.length < 5000; const t = n.textBetween(0, n.content.size, null, '\n'); re.lastIndex = 0; let m; while ((m = re.exec(t)) && hits.length < 5000) { if (!m[0]) { re.lastIndex++; continue; } hits.push({from: pos + 1 + m.index, to: pos + 1 + m.index + m[0].length}); } return false; });
  return hits;
};
const lookPlugin = () => new PM.Plugin({
  key: look,
  state: {
    init: () => ({...LOOK0, deco: PM.DecorationSet.empty}),
    apply(tr, s) {
      const set = tr.getMeta(look); if (!set && !tr.docChanged) return s;
      const n = {...s, ...set}; if (tr.docChanged) { if (n.src) n.src = {from: tr.mapping.map(n.src.from), to: tr.mapping.map(n.src.to)}; }
      if (n.q && (tr.docChanged || set && 'q' in set)) { n.hits = findAll(tr.doc, n.q); n.cur = Math.min(n.cur, n.hits.length - 1); } else if (!n.q) { n.hits = []; n.cur = -1; }
      const d = [], R = marksIn(tr.doc);
      n.on.forEach(id => { const r = R.get(id); if (r) d.push(PM.Decoration.inline(r.from, r.to, {class: 'rw-on c' + hue(id)})); });
      if (n.src) d.push(PM.Decoration.inline(n.src.from, n.src.to, {class: 'src'}));
      n.hits.forEach((h, i) => d.push(PM.Decoration.inline(h.from, h.to, {class: i === n.cur ? 'hit cur' : 'hit'})));
      n.deco = d.length ? PM.DecorationSet.create(tr.doc, d) : PM.DecorationSet.empty; return n;
    }
  },
  props: {decorations: s => look.getState(s).deco}
});
/* ---------- bookmarks: one remembers a place in the original and a place in the rewrite ----------
   They live beside the text, never in it: which paragraph, how far along, and its first words to find it again. */
const spots = new PM.PluginKey('spots');
const spotsPlugin = () => {
  const make = (doc, m) => ({m, deco: PM.DecorationSet.create(doc, [...new Set([...m.values()].map(p => { const $p = doc.resolve(p); return $p.depth ? $p.before($p.depth) : -1; }))].filter(p => p >= 0).map(p => PM.Decoration.node(p, p + doc.nodeAt(p).nodeSize, {class: 'place'})))});
  return new PM.Plugin({key: spots, state: {init: (_, s) => make(s.doc, new Map()), apply(tr, v) { const set = tr.getMeta(spots); if (set) return make(tr.doc, set); return tr.docChanged && v.m.size ? make(tr.doc, new Map([...v.m].map(([k, p]) => [k, tr.mapping.map(p)]))) : v; }}, props: {decorations: s => spots.getState(s).deco}});
};
const anchor = (doc, pos) => {
  let n = -1, i = 0, h = '', at = null, last = '';
  doc.descendants((b, p) => { if (!b.isTextblock) return !at; if (!at) { if (b.type === N.heading) last = b.textContent.trim(); if (p + b.nodeSize > pos) { at = {n: i, o: Math.max(0, pos - p - 1), q: b.textContent.slice(0, 120), h: last}; } } i++; return false; });
  return at || {n: Math.max(0, i - 1), o: 0, q: '', h: last};
};
const wordSet = t => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);
const findAnchor = (doc, a) => {
  const L = []; let h = ''; doc.descendants((b, p) => { if (!b.isTextblock) return true; if (b.type === N.heading) h = b.textContent.trim(); L.push({b, p, h}); return false; });
  const at = (x, exact) => x.p + 1 + (exact ? Math.min(a.o || 0, x.b.content.size) : 0), same = L[a.n];
  if (same && same.b.textContent.slice(0, 120) === a.q) return at(same, true);
  const near = l => l.sort((x, y) => Math.abs(L.indexOf(x) - a.n) - Math.abs(L.indexOf(y) - a.n))[0];
  if (a.q) { const x = near(L.filter(x => x.b.textContent.slice(0, 120) === a.q)); if (x) return at(x, true);
    const want = wordSet(a.q); let best = null, score = .5; for (const x of L) { if (x.h !== a.h) continue; const w = wordSet(x.b.textContent.slice(0, 160)); let c = 0; want.forEach(k => { if (w.has(k)) c++; }); if (c / Math.max(1, want.size) > score) { score = c / want.size; best = x; } } if (best) return at(best); }
  if (same && same.h === a.h) return at(same);
  const head = L.find(x => x.b.type === N.heading && x.h === a.h); return head ? at(head) : same ? at(same) : 1;
};
const okSide = s => s && typeof s.d === 'string' && store.docs.has(s.d);
const allPlaces = () => { const m = new Map(); for (const r of store.docs.values()) for (const [id, b] of Object.entries(r.places || {})) if (b && (!m.has(id) || (b.u || 0) > (m.get(id).u || 0))) m.set(id, {...b, id}); return [...m.values()].filter(b => !b.x && (okSide(b.l) || okSide(b.r))); };
const homes = id => [...store.docs.values()].filter(r => r.places?.[id]);
const putPlace = (id, change) => { for (const r of homes(id)) { r.places = {...r.places, [id]: {...r.places[id], ...change, u: Date.now()}}; store.save(r); } };
const spotNow = p => {
  const v = p.view, box = p.scroll.getBoundingClientRect(), y = q => (v.coordsAtPos(q).top - box.top) / Math.max(1, box.height); let pos = v.state.selection.head;
  if (!(p.tapped || v.hasFocus()) || pos <= 1 || y(pos) < 0 || y(pos) > .95) {
    pos = p.topPos(); const first = v.state.doc.resolve(pos).index(0); let at = 0, i = 0; v.state.doc.forEach((b, o) => { if (i++ === first) at = o; });
    // The line at the very top is often the tail of the paragraph before: take the first one that starts in view.
    for (let k = first, o = at; k < v.state.doc.childCount; k++) { const b = v.state.doc.child(k); if (b.textContent.trim()) { const t = y(o + 1); if (t > .4) break; if (t >= -.01) { pos = b.isTextblock ? o + 1 : pos; break; } } o += b.nodeSize; }
  }
  return {d: p.rec.id, y: Math.round(Math.max(0, Math.min(.9, y(pos))) * 100) / 100, ...anchor(v.state.doc, pos)};
};
const placesNow = () => { const o = {}; for (const s of ['l', 'r']) { const p = panes[s]; if (p.view && p.scroll.clientHeight && store.docs.has(p.rec.id)) o[s] = spotNow(p); else if (p.view && store.docs.has(p.rec.id)) { const q = LS.get('pos.' + p.rec.id, p.rec.pos || 0); o[s] = {d: p.rec.id, y: 0, ...anchor(p.view.state.doc, q)}; } } return o; };
const placeName = b => b.n || (okSide(b.r) && b.r.h) || (okSide(b.l) && b.l.h) || 'Start of the document';
const addPlace = () => {
  for (const p of Object.values(panes)) p.flush(); const o = placesNow(), home = o.r ? panes.r.rec : o.l ? panes.l.rec : null; if (!home) return toast('Open a document first.');
  const id = uid(), t = Date.now(); home.places = {...home.places, [id]: {n: '', at: t, u: t, ...o}}; store.save(home); for (const p of Object.values(panes)) p.spots();
  if (tool === 'places') drawTool(true); toast(`Bookmarked ${o.l && o.r ? 'both sides' : 'this place'} at ${clip(placeName(home.places[id]), 50)}.`, 'Name it', () => openTool('places', id));
};
const goPlace = async b => {
  const has = s => okSide(b[s]) ? b[s].d : null, L = has('l'), Rr = has('r'); if (L && panes.r.rec?.id === L || Rr && panes.l.rec?.id === Rr) swap();
  for (const s of ['l', 'r']) if (has(s) && panes[s].rec?.id !== has(s)) await panes[s].open(store.docs.get(has(s)), {pair: false, focus: false});
  for (const s of ['l', 'r']) { const p = panes[s]; if (!has(s) || !p.view) continue; const pos = spots.getState(p.view.state).m.get(b.id) ?? findAnchor(p.view.state.doc, b[s]);
    p.view.dispatch(p.view.state.tr.setSelection(PM.TextSelection.near(p.view.state.doc.resolve(Math.min(pos, p.view.state.doc.content.size)))));
    if (p.scroll.clientHeight) p.jump(pos, b[s].y || 0); LS.set('pos.' + p.rec.id, pos); }
  const p = panes[Rr ? 'r' : 'l']; p.activate(); if (p.narrow) { openTool(''); p.show(); p.jump(spots.getState(p.view.state).m.get(b.id) ?? 0, .1); } else p.view?.focus({preventScroll: true}); drawBooks();
};
let recording = null;                              // {id, pane}: text typed now belongs to this link
const recPlugin = pane => new PM.Plugin({
  appendTransaction(trs, _, state) {
    if (recording?.pane !== pane || !trs.some(t => t.docChanged && !t.getMeta('rec') && !t.getMeta('history$') && !t.getMeta('quiet'))) return null;
    const tr = state.tr.setMeta('rec', true); let any = false;
    trs.forEach((t, i) => t.steps.forEach((st, j) => st.getMap().forEach((a, b, from, to) => {
      const rest = [t.mapping.slice(j + 1), ...trs.slice(i + 1).map(x => x.mapping)];
      rest.forEach(m => { from = m.map(from, -1); to = m.map(to, 1); }); if (to > from) { tr.addMark(from, to, M.rw.create({id: recording.id})); any = true; }
    })));
    return any ? tr : null;
  }
});
const strip = (frag, pane) => {                    // pasted copies must not duplicate a link or note
  const live = {rw: marksIn(pane.view.state.doc), note: marksIn(pane.view.state.doc, 'note')}, kids = [];
  frag.forEach(n => kids.push(n.isText ? n.mark(n.marks.filter(m => !live[m.type.name] || !live[m.type.name].has(m.attrs.id) && (m.type.name === 'rw' ? pane.rec.links : pane.rec.notes)?.[m.attrs.id])) : n.copy(strip(n.content, pane))));
  return PM.Fragment.from(kids);
};

const setBlock = (type, attrs) => (state, dispatch) => {
  const {from, to} = state.selection, tr = state.tr; let ok = false;
  state.doc.nodesBetween(from, to, (n, pos) => { if (n.isTextblock) { const t = type || n.type; tr.setNodeMarkup(pos, t, {align: n.attrs.align, indent: n.attrs.indent, ls: n.attrs.ls, ...(t === N.heading ? {level: n.attrs.level ?? 1} : {}), ...attrs}); ok = true; } });
  if (ok && dispatch) dispatch(tr.scrollIntoView()); return ok;
};
const indent = d => (state, dispatch) => {
  if ((d > 0 ? PM.sinkListItem : PM.liftListItem)(N.list_item)(state, dispatch)) return true;
  if (state.selection.$from.node(-1)?.type === N.list_item) return true;
  const {from, to} = state.selection, tr = state.tr;
  state.doc.nodesBetween(from, to, (n, pos) => { if (n.isTextblock) tr.setNodeMarkup(pos, null, {...n.attrs, indent: Math.max(0, Math.min(8, n.attrs.indent + d))}); });
  dispatch?.(tr); return true;
};
const toggleList = type => (state, dispatch, view) => {
  const {$from} = state.selection; for (let d = $from.depth; d > 0; d--) if ($from.node(d).type === type) return PM.liftListItem(N.list_item)(state, dispatch);
  return PM.wrapInList(type)(state, dispatch, view);
};
const applyMark = (type, attrs) => (state, dispatch) => {
  const {from, to, empty} = state.selection, tr = state.tr;
  if (empty) attrs ? tr.addStoredMark(type.create(attrs)) : tr.removeStoredMark(type);
  else attrs ? tr.addMark(from, to, type.create(attrs)) : tr.removeMark(from, to, type);
  dispatch?.(tr); return true;
};
const clearFmt = (state, dispatch) => { const {from, to} = state.selection, tr = state.tr; for (const t of Object.values(M)) if (t !== M.rw && t !== M.note && t !== M.cut) tr.removeMark(from, to, t); state.doc.nodesBetween(from, to, (n, p) => { if (n.type === N.paragraph) tr.setNodeMarkup(p, null, {}); }); dispatch?.(tr); return true; };
const sceneBreak = (state, dispatch) => { const {$from} = state.selection, tr = state.tr, top = $from.before(1), end = $from.after(1), blank = !$from.node(1).textContent; tr.replaceWith(blank ? top : end, end, [N.hr.create(), N.paragraph.create()]); tr.setSelection(PM.TextSelection.create(tr.doc, (blank ? top : end) + 2)); dispatch?.(tr.scrollIntoView()); return true; };
const enter = (state, dispatch) => { const {$from} = state.selection, keep = $from.parent.type === N.paragraph ? {...$from.parent.attrs} : null; return PM.splitBlockAs((n, atEnd) => atEnd ? {type: N.paragraph, attrs: keep} : null)(state, dispatch && (tr => { const m = state.storedMarks || $from.marks().filter(x => x.type.spec.inclusive !== false); if (keep && m.length) tr.ensureMarks(m); dispatch(tr); })); };
const R = PM.InputRule;
const typing = PM.inputRules({rules: [...PM.smartQuotes, PM.ellipsis, new R(/(?<=[^\s-])--$/, '—'), new R(/(?<= )-- $/, '– '),
  new R(/^(#{1,4}) $/, (s, m, a, b) => s.tr.delete(a, b).setBlockType(a, a, N.heading, {level: m[1].length})),
  new R(/^\* ?\* ?\*$/, (s, m, a) => { const tr = s.tr, p = s.doc.resolve(a); if (p.depth !== 1) return null; tr.replaceWith(p.before(1), p.after(1), [N.hr.create(), N.paragraph.create()]); return tr.setSelection(PM.TextSelection.create(tr.doc, p.before(1) + 2)); }),
  PM.wrappingInputRule(/^- $/, N.bullet_list), PM.wrappingInputRule(/^1\. $/, N.ordered_list)]});

/* ---------- panes ---------- */
const panes = {};
let active, lastSel = null, view0 = LS.get('view', {zoom: 1, gaps: false, wires: true, tool: ''});
class Pane {
  constructor(side) {
    this.side = side; this.box = $('#pane-' + side); this.view = null; this.rec = null;
    this.title = el('input', {class: 'title', id: 'title-' + side, 'aria-label': 'Document title', disabled: true, onchange: () => { if (this.rec) { this.rec.title = this.title.value.trim() || 'Untitled document'; store.save(this.rec); drawTabs(); drawBooks(); } }});
    this.count = el('span', {class: 'count'});
    this.lockB = ib('pen', 'Editing. Press to make read-only', () => { this.rec.locked = !this.rec.locked; store.save(this.rec); this.lock(); });
    this.scroll = el('div', {class: 'scroll', id: 'scroll-' + side});
    this.box.append(el('header', {}, this.title, this.count, this.lockB, ib('folder', 'Open a saved document here', () => library(this)), ib('up', 'Upload a file here', () => pickFiles(this)), ib('plus', 'New blank document here', () => { this.open(store.create()); })), this.scroll);
    this.box.addEventListener('focusin', () => this.activate()); this.box.addEventListener('pointerdown', () => this.activate());
    this.scroll.addEventListener('pointerup', () => { this.tapped = Date.now(); }); this.scroll.addEventListener('scroll', () => { wires(); hideBubble(); proofSoon(this); clearTimeout(this.sT); this.sT = setTimeout(() => { this.keepPlace(); if (tool === 'chapters' || tool === 'proof') drawTool(); }, 400); }, {passive: true});
    this.scroll.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); this.scroll.classList.add('drag'); } }, true);
    this.scroll.addEventListener('dragleave', () => this.scroll.classList.remove('drag'));
    this.scroll.addEventListener('drop', e => { this.scroll.classList.remove('drag'); if (e.dataTransfer.files.length) { e.preventDefault(); e.stopPropagation(); addFiles([...e.dataTransfer.files], this); } }, true);
    this.lockB.hidden = true; this.blank();
  }
  get other() { return panes[this.side === 'l' ? 'r' : 'l']; }
  get narrow() { return innerWidth <= 620; }
  activate() { if (active === this) return; active = this; for (const p of Object.values(panes)) p.box.classList.toggle('on', p === this); drawBar(); if (tool) drawTool(); }
  show() { if (this.narrow) { shown = this.side; drawTabs(); } }
  blank() {
    this.scroll.replaceChildren(el('div', {class: 'empty'}, el('h2', {}, 'Open a document'), el('p', {}, 'Drop an EPUB, Word, Markdown, HTML or text file here.'),
      el('div', {}, el('button', {class: 'go', onclick: () => pickFiles(this)}, 'Upload a file'), el('button', {class: 'line', onclick: () => library(this)}, 'Saved documents'), el('button', {class: 'line', onclick: () => this.open(store.create())}, 'Blank page'), this.other?.view && this.side === 'r' ? el('button', {class: 'line', onclick: () => { this.other.activate(); startRewrite(); }}, 'Start a rewrite of ' + clip(this.other.rec.title, 40)) : null)));
  }
  close() { this.flush(); this.view?.destroy(); this.view = this.rec = null; this.title.value = ''; this.title.disabled = true; this.lockB.hidden = true; this.count.textContent = ''; this.blank(); panesSaved(); wires(); drawTabs(); drawBooks(); }
  async open(r, {pair = true, focus = true} = {}) {
    if (!r) return;
    if (this.rec?.id === r.id && this.view) return;
    if (this.other.rec?.id === r.id) { swap(); return; }
    this.flush(); stopLinking();
    this.view?.destroy(); this.view = null; this.rec = null; this.scroll.replaceChildren(el('div', {class: 'empty'}, el('h2', {}, 'Opening ' + r.title + '…')));
    try { r = await store.load(r.id) || r; } catch (e) { this.blank(); return oops(e); }
    await new Promise(f => setTimeout(f));
    this.rec = r; r.links ??= {}; r.notes ??= {}; r.status ??= {};
    this.mount(); this.sessionVersion = 0;
    this.title.value = r.title; this.title.disabled = false; this.lock(); this.counts(); this.goPlace(); panesSaved(); drawTabs();
    if (focus) { this.activate(); }
    const mate = r.pair && store.docs.get(r.pair);
    if (pair && mate && this.other.rec?.id !== mate.id) await this.other.open(mate, {pair: false, focus: false});
    // A blank page beside a book becomes that book's rewrite.
    const L = panes.l.rec, Rt = panes.r.rec; if (L && Rt && !Rt.of && !Rt.pair && !L.pair && (Rt.words || 0) < 5 && L.words > 5) { Rt.pair = L.id; Rt.of = L.id; L.pair = Rt.id; if (store.docs.has(L.id)) store.keep(L); }
    drawBooks(); proofSoon(this); drawBar(); wires(); if (tool) drawTool();
  }
  mount() {
    let doc; try { doc = App.fromHTML(this.rec.html); } catch (e) { console.warn(e); doc = App.emptyDoc(); }
    const state = PM.EditorState.create({doc, plugins: [typing, PM.keymap({
      'Mod-z': PM.undo, 'Mod-y': PM.redo, 'Shift-Mod-z': PM.redo, 'Mod-b': PM.toggleMark(M.strong), 'Mod-i': PM.toggleMark(M.em), 'Mod-u': PM.toggleMark(M.underline), 'Alt-Shift-5': PM.toggleMark(M.strike), 'Mod-\\': clearFmt,
      'Mod-.': PM.toggleMark(M.sup), 'Mod-,': PM.toggleMark(M.sub), 'Mod-k': () => { linkDialog(); return true; }, 'Mod-Shift-l': setBlock(null, {align: 'left'}), 'Mod-Shift-e': setBlock(null, {align: 'center'}), 'Mod-Shift-r': setBlock(null, {align: 'right'}), 'Mod-Shift-j': setBlock(null, {align: 'justify'}),
      'Mod-Shift-7': toggleList(N.ordered_list), 'Mod-Shift-8': toggleList(N.bullet_list), 'Mod-]': indent(1), 'Mod-[': indent(-1), 'Mod-Enter': sceneBreak, 'Mod-Shift-k': () => { quickLink(); return true; },
      ...Object.fromEntries([0, 1, 2, 3, 4].map(l => ['Mod-Alt-' + l, l ? setBlock(N.heading, {level: l}) : setBlock(N.paragraph, {})])),
      'Shift-Enter': (s, d) => { d?.(s.tr.replaceSelectionWith(N.hard_break.create()).scrollIntoView()); return true; },
      Tab: (s, d) => (s.selection.$from.node(-1)?.type === N.list_item ? indent(1)(s, d) : (d?.(s.tr.insertText('\t').scrollIntoView()), true)), 'Shift-Tab': indent(-1),
      Enter: PM.chainCommands(PM.splitListItem(N.list_item), PM.newlineInCode, PM.createParagraphNear, PM.liftEmptyBlock, enter), Backspace: PM.undoInputRule,
      Escape: () => { if (linking || recording) { recording ? finishWriting() : stopLinking(); return true; } return false; }
    }), PM.keymap(PM.baseKeymap), PM.history({depth: 400}), PM.dropCursor(), PM.gapCursor(), lookPlugin(), spotsPlugin(), recPlugin(this)]});
    this.scroll.replaceChildren();
    this.view = new PM.EditorView(this.scroll, {
      state, editable: () => !this.rec?.locked, attributes: () => ({spellcheck: String(!(prose.paint && prose.ready && view0.proof !== false)), lang: 'en-GB', tabindex: '0', role: 'textbox', 'aria-multiline': 'true', 'aria-label': this.side === 'l' ? 'Left page' : 'Right page'}),
      transformPasted: s => new PM.Slice(strip(s.content, this), s.openStart, s.openEnd),
      handleScrollToSelection: () => false,
      // Keep a highlight visible while the other side is in use, so both ends of a link can be seen.
      handleDOMEvents: {blur: v => { const s = v.state.selection; if (!linking && !s.empty && s instanceof PM.TextSelection) this.tell({src: {from: s.from, to: s.to}}); return false; }, focus: () => { if (linking?.pane !== this) this.tell({src: null}); return false; }},
      dispatchTransaction: tr => {
        const was = this.view.state; this.view.updateState(was.apply(tr));
        if (tr.docChanged) { this.changed(tr.getMeta('quiet')); wires(); proofSoon(this); }
        if (tr.docChanged || tr.selectionSet || tr.storedMarksSet) { if (this === active) drawBarSoon(); this.selected(); }
      }
    });
    this.view.dom.classList.toggle('blank', false); this.placeholder(); this.spots();
  }
  spots() { if (!this.view) return; const m = new Map(), d = this.view.state.doc; for (const b of allPlaces()) for (const s of ['l', 'r']) if (b[s]?.d === this.rec.id) m.set(b.id, findAnchor(d, b[s])); this.view.dispatch(this.view.state.tr.setMeta(spots, m)); }
  keepSpots() {      // after an edit, note where each bookmark has moved to
    const m = spots.getState(this.view.state).m; if (!m.size) return; const all = new Map(allPlaces().map(b => [b.id, b]));
    for (const [id, pos] of m) for (const s of ['l', 'r']) { const was = all.get(id)?.[s]; if (was?.d !== this.rec.id) continue; const now = {...was, ...anchor(this.view.state.doc, pos)}; if (['n', 'o', 'q', 'h'].every(k => now[k] === was[k])) continue; for (const r of homes(id)) { r.places = {...r.places, [id]: {...r.places[id], [s]: now}}; if (r !== this.rec) store.save(r); } }
  }
  placeholder() { const d = this.view.state.doc; this.view.dom.classList.toggle('blank', d.childCount === 1 && !d.textContent && d.firstChild.type === N.paragraph); }
  changed(quiet) {
    this.stale = true; this.rec.unsaved = true; status(); this.placeholder();
    if (!quiet && Date.now() - (this.sessionVersion || 0) > 30 * 60000) { this.sessionVersion = Date.now(); store.version(this.rec, 'Automatic', true); }
    clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 700);
  }
  flush() {
    clearTimeout(this.t); if (!this.stale || !this.view) return; this.stale = false;
    this.rec.html = App.docHTML(this.view.state.doc); this.keepSpots(); this.counts(); const p = store.save(this.rec);
    if (['chapters', 'links', 'places', 'notes', 'check', 'proof'].includes(tool)) drawTool(); return p;
  }
  counts() {
    const s = this.view.state, w = this.rec.words = App.words(s.doc); let t = num(w) + (w === 1 ? ' word' : ' words');
    if (!s.selection.empty && s.selection.to - s.selection.from > 2) { const n = (s.doc.textBetween(s.selection.from, s.selection.to, ' ', ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length; t = `${num(n)} of ${t}`; }
    this.count.textContent = t;
  }
  lock() { const k = !!this.rec?.locked; this.lockB.hidden = !this.rec; this.lockB.replaceChildren(icon(k ? 'lock' : 'pen')); this.lockB.title = k ? 'Read-only. Press to allow editing' : 'Editing. Press to make read-only'; this.lockB.setAttribute('aria-label', this.lockB.title); this.lockB.setAttribute('aria-pressed', k); this.view?.setProps({}); }
  selected() { clearTimeout(this.selT); this.selT = setTimeout(() => { if (!this.view) return; this.counts(); lightUp(this); bubble(this); }, 120); }
  topPos() { const b = this.scroll.getBoundingClientRect(), d = this.view.dom.getBoundingClientRect(); return this.view.posAtCoords({left: Math.max(d.left, b.left) + d.width * .3, top: b.top + 8})?.pos ?? 0; }
  keepPlace() { if (!this.view || !this.scroll.clientHeight) return; this.rec.pos = this.scroll.scrollTop < 20 ? 0 : this.topPos(); LS.set('pos.' + this.rec.id, this.rec.pos); }
  goPlace() { const p = LS.get('pos.' + this.rec.id, this.rec.pos || 0); this.scroll.scrollTop = 0; if (p) this.jump(p, 0); }
  jump(pos, at = .22) { if (!this.view) return; pos = Math.max(0, Math.min(pos, this.view.state.doc.content.size)); const c = this.view.coordsAtPos(pos), b = this.scroll.getBoundingClientRect(); this.scroll.scrollTop += c.top - b.top - b.height * at; wires(); }
  tell(set) { this.view?.dispatch(this.view.state.tr.setMeta(look, set)); }
  reload() { if (!this.rec) return; const p = this.view && this.view.state.selection.from, y = this.scroll.scrollTop; this.view?.destroy(); this.stale = false; this.mount(); this.scroll.scrollTop = y; if (p) try { this.view.dispatch(this.view.state.tr.setSelection(PM.TextSelection.near(this.view.state.doc.resolve(Math.min(p, this.view.state.doc.content.size))))); } catch {} this.title.value = this.rec.title; this.counts(); wires(); proofSoon(this); }
}
let shown = 'l';
const panesSaved = () => LS.set('open', {l: panes.l?.rec?.id, r: panes.r?.rec?.id});
const swap = () => {
  const {l, r} = panes; l.flush(); r.flush(); stopLinking(); const a = l.rec, b = r.rec;
  for (const p of [l, r]) { p.view?.destroy(); p.view = p.rec = null; }
  for (const [p, d] of [[l, b], [r, a]]) if (d) { p.rec = d; p.mount(); p.title.value = d.title; p.title.disabled = false; p.lock(); p.counts(); p.goPlace(); } else { p.title.value = ''; p.title.disabled = true; p.lockB.hidden = true; p.count.textContent = ''; p.blank(); }
  panesSaved(); drawTabs(); drawBar(); drawBooks(); wires(); for (const p of [l, r]) proofSoon(p); if (tool) drawTool();
};
const drawTabs = () => { $('#tabs').replaceChildren(...['l', 'r'].map(s => el('button', {role: 'tab', 'aria-selected': String(shown === s), onclick: () => { shown = s; drawTabs(); panes[s].activate(); hideBubble(); }}, panes[s]?.rec?.title || (s === 'l' ? 'Left' : 'Right')))); for (const s of ['l', 'r']) panes[s]?.box.classList.toggle('show', shown === s); };

/* ---------- pointing a passage at its rewrite ---------- */
let linking = null;                                // {pane, from, to}
const newLink = (from, to) => { const id = uid(); from.rec.links[id] = {o: to.rec.id, r: 'from'}; to.rec.links[id] = {o: from.rec.id, r: 'to'}; for (const [a, b] of [[from, to], [to, from]]) if (!a.rec.pair) a.rec.pair = b.rec.id; if (!from.rec.of && !to.rec.of) to.rec.of = from.rec.id; return id; };
const mark = (pane, from, to, type, id) => pane.view.dispatch(pane.view.state.tr.addMark(from, to, type.create({id})).setMeta('addToHistory', false).setMeta('quiet', true));
const startLinking = pane => {
  const {from, to, empty} = pane.view.state.selection; if (empty) return toast('Highlight a passage first, then point it at its new version.');
  if (!pane.other.view) return toast('Open a document on the other side first.');
  stopLinking(); const o = pane.other.view.state.selection;
  linking = {pane, from, to}; pane.tell({src: {from, to}}); hideBubble(); pane.other.show();
  tip('Now highlight the matching passage on the other side, then press “Point here”.', el('button', {class: 'go', onclick: () => writeNow()}, 'It’s not written yet'), el('button', {onclick: stopLinking}, 'Cancel'));
  if (!o.empty) { pane.other.view.focus(); bubble(pane.other); }
};
const srcRange = () => look.getState(linking.pane.view.state).src;
const pointHere = pane => {
  const src = srcRange(), {from, to} = pane.view.state.selection, [a, b] = linking.pane.side === 'l' ? [linking.pane, pane] : [pane, linking.pane], s = linking.pane;
  const id = newLink(a, b); mark(s, src.from, src.to, M.rw, id); mark(pane, from, to, M.rw, id); stopLinking(); collapse(pane); toast('Linked.'); lightIds([id]); wires();
};
// Both sides already highlighted: tie them together in one go.
const quickLink = () => {
  const {l, r} = panes; if (!l.view || !r.view) return toast('Open a document on each side first.');
  if (linking) return active !== linking.pane && !active.view.state.selection.empty ? pointHere(active) : toast('Highlight the matching passage on the other side.');
  const a = l.view.state.selection, b = r.view.state.selection; if (a.empty || b.empty) return startLinking(active);
  const id = newLink(l, r); mark(l, a.from, a.to, M.rw, id); mark(r, b.from, b.to, M.rw, id); collapse(l); collapse(r); for (const p of [l, r]) p.tell({src: null}); hideBubble(); toast('Linked.'); lightIds([id]); wires();
};
const isBroken = (pane, id) => { const i = pane.rec.links[id], o = pane.other; return !i || !store.docs.has(i.o) || o.rec?.id === i.o && !marksIn(o.view.state.doc).has(id); };
const toggleCut = pane => { const {from, to} = pane.view.state.selection, on = pane.view.state.doc.rangeHasMark(from, to, M.cut), tr = pane.view.state.tr; on ? tr.removeMark(from, to, M.cut) : tr.addMark(from, to, M.cut.create()); pane.view.dispatch(tr.setMeta('quiet', true)); hideBubble(); };
const collapse = p => { const s = p.view.state; p.view.dispatch(s.tr.setSelection(PM.TextSelection.create(s.doc, s.selection.to))); };
const writeNow = (pane = linking?.pane) => {
  let r; if (linking) r = srcRange(); else r = pane.view.state.selection;
  const o = pane.other; if (r.from === r.to || !o.view) return toast(o.view ? 'Highlight the passage you want to rewrite first.' : 'Open a page on the other side first.');
  if (o.rec.locked) return toast('The other side is read-only. Unlock it to write there.');
  const {from, to} = r, text = pane.view.state.doc.textBetween(from, to, ' ', ' '); stopLinking();
  const id = newLink(pane, o); mark(pane, from, to, M.rw, id);
  const s = o.view.state; let tr = s.tr, sel = s.selection;
  // Write under the same chapter heading as the passage, unless the cursor is already in that chapter.
  const ch = chapters(pane.view.state.doc).filter(c => c.pos <= from).pop(), twin = ch && chapters(s.doc).find(c => c.key === ch.key);
  if (twin && !(sel.from > twin.pos && sel.from < twin.end)) { sel = PM.TextSelection.near(s.doc.resolve(twin.end), -1); tr.setSelection(sel); }
  if (sel.$from.parent.textContent || sel.$from.depth !== 1) { const at = s.doc.resolve(sel.to).after(1); tr.insert(at, N.paragraph.create()); tr.setSelection(PM.TextSelection.create(tr.doc, at + 1)); }
  tr.setMeta('quiet', true); o.view.dispatch(tr.scrollIntoView()); recording = {id, pane: o}; o.show(); o.view.focus(); o.jump(o.view.state.selection.from, .3);
  tip(`Rewriting “${clip(text, 70)}”. What you write now is linked to it.`, el('button', {class: 'go', onclick: finishWriting}, 'Done')); hideBubble();
};
const finishWriting = () => { if (!recording) return; const {id, pane} = recording; recording = null; tip(); if (pane.view && !marksIn(pane.view.state.doc).has(id)) unlink(id); else wires(); pane.view?.focus(); };
const stopLinking = () => { finishWriting(); if (linking) { linking.pane.tell({src: null}); linking = null; } tip(); hideBubble(); };
const tip = (msg, ...acts) => { const t = $('#tip'); t.hidden = !msg; t.replaceChildren(...(msg ? [el('span', {}, msg), ...acts] : [])); wires(); };
const unmark = (pane, id, type = M.rw) => { const r = marksIn(pane.view.state.doc, type.name).get(id); if (r) pane.view.dispatch(pane.view.state.tr.removeMark(r.from, r.to, type.create({id})).setMeta('addToHistory', false).setMeta('quiet', true)); };
const unlink = async id => {
  const p = Object.values(panes).filter(p => p.rec), ids = new Set(p.map(x => x.rec.links[id]?.o).filter(Boolean));
  for (const x of p) if (x.rec.links[id] || marksIn(x.view.state.doc).has(id)) { unmark(x, id); delete x.rec.links[id]; ids.delete(x.rec.id); x.stale = true; x.flush(); }
  for (const other of ids) { const r = store.docs.get(other); if (!r) continue; try { await store.load(other); } catch { continue; } const q = store.docs.get(other), d = App.fromHTML(q.html), t = marksIn(d).get(id); if (q.links) delete q.links[id]; if (t) q.html = App.docHTML(PM.EditorState.create({doc: d}).tr.removeMark(t.from, t.to, M.rw.create({id})).doc); store.save(q); }
  wires(); hideBubble(); if (tool) drawTool();
};
const goLink = async (id, from) => {
  const p = from || active, o = p.other, info = p.rec.links[id];
  if (info && o.rec?.id !== info.o && !(o.view && marksIn(o.view.state.doc).has(id))) { const r = store.docs.get(info.o); if (!r) return toast('The document this points to has been deleted.'); await o.open(r, {pair: false, focus: false}); }
  for (const x of [p, o]) { const r = x.view && marksIn(x.view.state.doc).get(id); if (r) x.jump(r.from); }
  if (o.narrow) { o.show(); const r = marksIn(o.view.state.doc).get(id); if (r) o.jump(r.from); }
  lightIds([id]);
};
let lit = [];
const lightIds = ids => { if (ids.join() === lit.join()) return; lit = ids; for (const p of Object.values(panes)) if (p.view) p.tell({on: ids}); wires(); };
const lightUp = pane => { if (pane === active && pane.view) lightIds(idsAt(pane.view.state, 'rw')); };

/* The bands between the pages. */
let wireQ = 0; const wires = () => { wireQ ||= requestAnimationFrame(drawWires); };
const drawWires = () => {
  wireQ = 0; const svg = $('#wires'), {l, r} = panes;
  if (!view0.wires || !l?.view || !r?.view || l.narrow) return svg.replaceChildren();
  const base = svg.getBoundingClientRect(), A = marksIn(l.view.state.doc), B = marksIn(r.view.state.doc), side = p => {
    const s = p.scroll.getBoundingClientRect(), d = p.view.dom, b = d.getBoundingClientRect(), c = getComputedStyle(d);
    const at = y => p.view.posAtCoords({left: b.left + b.width / 2, top: Math.min(Math.max(y, b.top + 2), b.bottom - 2)})?.pos ?? (y < b.top + 2 ? 0 : p.view.state.doc.content.size);
    return {p, top: s.top, bot: s.bottom, x: p.side === 'l' ? Math.min(b.right - parseFloat(c.paddingRight) + 5, s.right) : Math.max(b.left + parseFloat(c.paddingLeft) - 5, s.left), a: at(s.top), b: at(s.bottom - 1)};
  };
  const L = side(l), Rr = side(r), out = [];
  const ys = (s, g) => { const vis = g.to > s.a && g.from <= s.b; if (!vis) { const y = g.to <= s.a ? s.top : s.bot; return [y, y, false]; } return [g.from < s.a ? s.top : Math.max(s.top, s.p.view.coordsAtPos(g.from).top), g.to > s.b ? s.bot : Math.min(s.bot, s.p.view.coordsAtPos(g.to, -1).bottom), true]; };
  const NS = 'http://www.w3.org/2000/svg';
  for (const [id, a] of A) {
    const b = B.get(id); if (!b) continue; const [y1, y2, v1] = ys(L, a), [y3, y4, v2] = ys(Rr, b); if (!v1 && !v2 || out.length > 160) continue;
    const X1 = L.x - base.left, X2 = Rr.x - base.left - 7, m = (X1 + X2) / 2, o = base.top, on = lit.includes(id), col = `var(--c${hue(id)})`;
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', `M${X1} ${y1 - o}C${m} ${y1 - o} ${m} ${y3 - o} ${X2} ${y3 - o}L${X2} ${y4 - o}C${m} ${y4 - o} ${m} ${y2 - o} ${X1} ${y2 - o}Z`); p.style.fill = p.style.stroke = col; if (on) p.setAttribute('class', 'on'); p.dataset.id = id; out.push(p);
    if (v2) { const y = (y3 + y4) / 2 - o, t = document.createElementNS(NS, 'path'); t.setAttribute('class', 'arrow'); t.setAttribute('d', `M${X2} ${y - 6}l8 6l-8 6z`); t.style.fill = col; t.dataset.id = id; out.push(t); }
  }
  svg.replaceChildren(...out);
};
$('#wires').addEventListener('click', e => { const id = e.target.dataset?.id; if (id) goLink(id, panes.l); });

/* The small menu beside a selection. */
const hideBubble = () => { $('#bubble').hidden = true; };
const bubble = pane => {
  const b = $('#bubble'); if (pane !== active || !pane.view || (!pane.view.hasFocus() && !pane.rec.locked)) return hideBubble();
  const s = pane.view.state, sel = s.selection, kids = [], ready = pane.other.view;
  const btn = (t, f, c = '') => el('button', {class: c, onmousedown: e => e.preventDefault(), onclick: f}, t);
  if (recording?.pane === pane && sel.empty) return hideBubble();
  if (!sel.empty && sel instanceof PM.TextSelection) {
    if (linking && linking.pane !== pane) kids.push(btn('Point here', () => pointHere(pane), 'main'), btn('Cancel', stopLinking));
    else if (!linking) { if (ready) { if (!ready.state.selection.empty) kids.push(btn('Link the two highlights', quickLink, 'main')); else kids.push(btn('Link to rewrite', () => startLinking(pane), 'main')); kids.push(btn('Rewrite it now', () => writeNow(pane))); } kids.push(btn('Add note', () => addNote(pane)), btn(s.doc.rangeHasMark(sel.from, sel.to, M.cut) ? 'Not cut after all' : 'Cut on purpose', () => toggleCut(pane))); }
  } else if (sel.empty) {
    const bad = Date.now() - (pane.tapped || 0) < 700 && !pane.rec.locked && issueAt(pane, sel.from);
    if (bad) {
      const fix = t => btn(t || 'Delete it', () => { const v = pane.view, m = v.state.doc.resolve(bad.from + 1).marks(); v.dispatch(t ? v.state.tr.replaceWith(bad.from, bad.to, schema.text(t, m)) : v.state.tr.delete(bad.from, bad.to)); hideBubble(); v.focus(); }, 'main');
      if (bad.w) { const l = prose.suggest(bad.w); if (!l.length) kids.push(el('p', {}, 'No suggestions for “' + bad.w + '”')); kids.push(...l.map(fix), btn('Add to dictionary', () => { prose.add(bad.w); hideBubble(); })); }
      else kids.push(el('p', {}, bad.g.msg), ...bad.g.fix.map(fix), btn('Ignore', () => { prose.ignore(bad.g, bad.t); hideBubble(); }));
    }
    const ids = idsAt(s, 'rw'), [note] = idsAt(s, 'note');
    if (note && pane.rec.notes[note]) kids.push(el('p', {}, pane.rec.notes[note].t || 'Empty note'), btn('Edit note', () => openTool('notes', note)));
    ids.forEach((id, i) => {
      const n = ids.length > 1 ? ' ' + (i + 1) : '', broken = isBroken(pane, id), go = btn(broken ? 'Match' + n + ' was deleted' : 'Go to match' + n, () => goLink(id, pane), 'main'), dot = el('span', {class: 'dot'});
      dot.style.background = `var(--c${hue(id)})`; go.prepend(dot); go.disabled = broken; kids.push(go, btn('Unlink' + n, () => unlink(id)));
    });
  }
  if (!kids.length) return hideBubble();
  b.replaceChildren(...kids); b.hidden = false; let c; try { c = pane.view.coordsAtPos(sel.to, -1); } catch { return hideBubble(); }
  const q = pane.scroll.getBoundingClientRect(); if (c.bottom < q.top || c.top > q.bottom) return hideBubble();
  const w = b.offsetWidth, h = b.offsetHeight; b.style.left = Math.max(8, Math.min(innerWidth - w - 8, c.left - w / 2)) + 'px'; b.style.top = (c.bottom + h + 14 > innerHeight ? c.top - h - 8 : c.bottom + 8) + 'px';
};
const addNote = pane => { const {from, to, empty} = pane.view.state.selection; if (empty) return toast('Highlight the text the note is about.'); const id = uid(); pane.rec.notes[id] = {t: '', at: Date.now()}; mark(pane, from, to, M.note, id); hideBubble(); openTool('notes', id); };

/* ---------- spelling and grammar marks ---------- */
const issueAt = (pane, pos) => {
  const r = pane.view.state.doc.resolve(pos), n = r.parent; if (!n.isTextblock) return null; const o = r.parentOffset, s0 = r.start();
  const s = prose.spelling(n).find(x => o >= x.a && o <= x.b); if (s) return {from: s0 + s.a, to: s0 + s.b, w: s.w};
  const g = (prose.grammar(n, false) || []).find(x => o >= x.a && o <= x.b); return g ? {from: s0 + g.a, to: s0 + g.b, g, t: n.textBetween(0, n.content.size, null, '\n')} : null;
};
const proofSoon = pane => { clearTimeout(pane.pT); pane.pT = setTimeout(() => proofread(pane), 260); };
const marksOn = {l: [[], []], r: [[], []]};
const proofread = pane => {
  if (!prose.paint) return; const S = [], G = [], v = pane.view;
  if (v && view0.proof !== false && pane.scroll.clientHeight) {
    const b = pane.scroll.getBoundingClientRect(), d = v.dom.getBoundingClientRect(), at = y => v.posAtCoords({left: d.left + d.width / 2, top: Math.max(d.top + 2, Math.min(d.bottom - 2, y))})?.pos ?? 0, a = at(b.top), z = Math.max(a, at(b.bottom)), caret = v.hasFocus() && v.state.selection.empty ? v.state.selection.from : -1;
    v.state.doc.nodesBetween(a, Math.min(v.state.doc.content.size, z + 1), (n, pos) => {
      if (!n.isTextblock) return true; const add = (x, to) => { const f = pos + 1 + x.a, t = pos + 1 + x.b; if (caret === t && Date.now() - (pane.tapped || 0) > 700) return; try { const p = v.domAtPos(f, 1), q = v.domAtPos(t, -1), r = document.createRange(); r.setStart(p.node, p.offset); r.setEnd(q.node, q.offset); to.push(r); } catch {} };
      prose.spelling(n).forEach(x => add(x, S)); if (pane.side === 'r' || !panes.r.view) (prose.grammar(n) || []).forEach(x => add(x, G)); return false;
    });
  }
  marksOn[pane.side] = [S, G]; ['sbs-spell', 'sbs-grammar'].forEach((k, i) => CSS.highlights.set(k, new Highlight(...marksOn.l[i], ...marksOn.r[i])));
};
prose.on.fn = quiet => { for (const p of Object.values(panes)) { if (p.view) { if (!quiet) p.view.setProps({}); proofSoon(p); } } if (tool === 'proof') drawTool(); };

/* ---------- switching books ---------- */
const NUM = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const bookNo = t => { const m = t.match(/\bbook\s+(\w+)/i); if (!m) return 99; const i = NUM.indexOf(m[1].toLowerCase()); return i >= 0 ? i + 1 : +m[1] || 99; };
const books = () => { const all = store.list(), used = new Set(), out = []; for (const r of all) { const o = r.of && store.docs.get(r.of); if (o) { out.push({l: o, r}); used.add(o.id).add(r.id); } } for (const r of all) if (!used.has(r.id)) out.push({l: r}); return out.sort((a, b) => bookNo(a.l.title) - bookNo(b.l.title) || a.l.title.localeCompare(b.l.title)); };
const drawBooks = () => {
  const s = $('#books'), l = books(), L = panes.l?.rec?.id, Q = panes.r?.rec?.id; s.hidden = l.length < 2; if (document.activeElement === s) return;
  const here = l.find(b => b.l.id === L && (!b.r || b.r.id === Q));
  s.replaceChildren(...(here ? [] : [el('option', {value: ''}, 'Switch book…')]), ...l.map(b => el('option', {value: b.l.id + '|' + (b.r?.id || '')}, b.l.title + (b.r ? '' : ' · no rewrite yet')))); s.value = here ? here.l.id + '|' + (here.r?.id || '') : '';
};
const goBook = async v => { const [a, b] = v.split('|'), {l, r} = panes; if (!a) return; for (const p of [l, r]) { p.flush(); p.keepPlace(); } if (r.rec && r.rec.id !== b) r.close(); if (l.rec?.id !== a) { if (l.rec) l.close(); await l.open(store.docs.get(a), {pair: false}); } if (b) await r.open(store.docs.get(b), {pair: false}); else if (!r.rec) r.blank(); (b ? r : l).activate(); drawBooks(); };
$('#books').addEventListener('change', e => { const v = e.target.value; e.target.blur(); goBook(v).catch(oops); });

/* ---------- toolbar ---------- */
let barT; const drawBarSoon = () => { clearTimeout(barT); barT = setTimeout(syncBar, 60); };
const run = cmd => { const p = active; if (!p?.view) return; if (p.rec.locked) return toast('This side is read-only. Press the padlock to edit it.'); cmd(p.view.state, p.view.dispatch, p.view); p.view.focus(); };
const B = {};
const buildBar = () => {
  const hold = {onmousedown: e => e.preventDefault()}, t = (k, ic, label, cmd) => B[k] = ib(ic, label, () => run(cmd), hold), sep = () => el('i');
  const styled = (tag, css) => { const s = el('span', {}, tag); s.style.cssText = css; return s; };
  B.style = el('select', {id: 'style', 'aria-label': 'Text style', onchange: () => run(B.style.value === 'p' ? setBlock(N.paragraph, {}) : setBlock(N.heading, {level: +B.style.value}))}, ...[['p', 'Normal text'], [0, 'Title'], [1, 'Heading 1'], [2, 'Heading 2'], [3, 'Heading 3'], [4, 'Heading 4']].map(([v, n]) => el('option', {value: String(v)}, n)));
  B.font = el('select', {id: 'font', 'aria-label': 'Font', onchange: () => run(applyMark(M.font, B.font.value === 'Georgia' ? null : {v: B.font.value}))}, ...App.FONTS.map(f => el('option', {value: f}, f)));
  const size = d => () => { const n = Math.max(6, Math.min(96, d + (+B.size.value || 12))); run(applyMark(M.size, {v: n})); };
  B.size = el('input', {id: 'size', 'aria-label': 'Font size', inputMode: 'decimal', onchange: () => size(0)(), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); size(0)(); } }});
  const colour = (ic, label, type) => { const i = el('input', {type: 'color', id: 'pick-' + type.name, 'aria-label': label, value: type === M.bg ? '#ffe066' : '#c5221f', onchange: () => run(applyMark(type, {v: i.value}))}); return el('span', {class: 'sw'}, ib(ic, label, () => {}), i); };
  const A = styled('A', 'font-weight:700;border-bottom:3px solid #c5221f;line-height:1');
  B.space = el('select', {id: 'spacing', 'aria-label': 'Line spacing', onchange: () => run(setBlock(null, {ls: +B.space.value}))}, ...[[0, 'Spacing'], [1, 'Single'], [1.15, '1.15'], [1.5, '1.5'], [2, 'Double']].map(([v, n]) => el('option', {value: String(v)}, n)));
  $('#bar').append(
    B.tools = ib('panel', 'Writing tools: chapters, links, bookmarks, notes, checks, search, history', () => openTool(tool ? '' : LS.get('tool', 'chapters'))), sep(),
    ib('undo', 'Undo ' + mod + 'Z', () => run(PM.undo), hold), ib('redo', 'Redo', () => run(PM.redo), hold), ib('search', 'Find and replace ' + mod + 'F', () => openFind()), B.mic = ib('mic', 'Dictate', dictate, {id: 'mic', hidden: true, ...hold}), sep(), B.style, B.font, sep(),
    ib('−', 'Smaller', size(-1), hold), B.size, ib('+', 'Larger', size(1), hold), sep(),
    t('strong', styled('B', 'font-weight:700'), 'Bold ' + mod + 'B', PM.toggleMark(M.strong)), t('em', styled('I', 'font-style:italic;font-family:Georgia'), 'Italic ' + mod + 'I', PM.toggleMark(M.em)), t('underline', styled('U', 'text-decoration:underline'), 'Underline ' + mod + 'U', PM.toggleMark(M.underline)), t('strike', styled('S', 'text-decoration:line-through'), 'Strikethrough', PM.toggleMark(M.strike)),
    colour(A, 'Text colour', M.color), colour('hl', 'Highlight colour', M.bg), sep(),
    t('left', 'al', 'Align left', setBlock(null, {align: 'left'})), t('center', 'ac', 'Centre', setBlock(null, {align: 'center'})), t('right', 'ar', 'Align right', setBlock(null, {align: 'right'})), t('justify', 'aj', 'Justify', setBlock(null, {align: 'justify'})), B.space, sep(),
    t('bullet_list', 'ul', 'Bulleted list', toggleList(N.bullet_list)), t('ordered_list', 'ol', 'Numbered list', toggleList(N.ordered_list)), ib('out', 'Less indent', () => run(indent(-1)), hold), ib('inn', 'More indent', () => run(indent(1)), hold), ib('clear', 'Clear formatting', () => run(clearFmt), hold),
    el('span', {class: 'end'}, ib('mark', 'Bookmark this place on both sides ' + mod + 'D', addPlace, hold), el('button', {class: 'go', ...hold, title: 'Highlight a passage on each side, then press this (' + mod + (mac ? '⇧K' : 'Shift+K') + ')', onclick: () => active?.view ? quickLink() : toast('Open a document first.')}, 'Link passages'), B.full = ib('full', 'Full screen', () => setFull(), hold)));
};
const drawBar = () => { for (const e of $('#bar').querySelectorAll('button,select,input')) e.disabled = !active?.view && e !== B.tools && e !== B.full; syncBar(); };
const syncBar = () => {
  const v = active?.view; if (!v) return; const s = v.state, {$from, from, to, empty} = s.selection, par = $from.parent;
  const has = t => empty ? !!t.isInSet(s.storedMarks || $from.marks()) : s.doc.rangeHasMark(from, to, t);
  for (const k of ['strong', 'em', 'underline', 'strike']) B[k].setAttribute('aria-pressed', has(M[k]));
  for (const k of ['left', 'center', 'right', 'justify']) B[k].setAttribute('aria-pressed', par.attrs.align === k);
  const list = $from.node(-2)?.type; for (const k of ['bullet_list', 'ordered_list']) B[k].setAttribute('aria-pressed', list === N[k]);
  B.style.value = par.type === N.heading ? String(Math.min(4, par.attrs.level)) : 'p'; B.space.value = String(par.attrs.ls || 0);
  const marks = s.storedMarks || (empty ? $from.marks() : s.doc.resolve(Math.min(from + 1, s.doc.content.size)).marks()), g = t => t.isInSet(marks)?.attrs.v;
  B.font.value = g(M.font) || 'Georgia'; if (document.activeElement !== B.size) B.size.value = g(M.size) || App.SIZES[par.type === N.heading ? par.attrs.level : 'p'];
};
const linkDialog = () => { const p = active, sel = p.view.state.selection; if (sel.empty) return toast('Highlight the words to turn into a web link.'); dialog('Web link', (d, close) => { const i = el('input', {id: 'href', type: 'url', placeholder: 'https://'}); d.append(el('label', {}, 'Address', i), foot(el('button', {onclick: close}, 'Cancel'), el('button', {onclick: () => { close(); run(applyMark(M.link, null)); }}, 'Remove link'), el('button', {class: 'go', onclick: () => { const h = App.safeHref(/^[a-z]+:/i.test(i.value) ? i.value : 'https://' + i.value); close(); if (h) run(applyMark(M.link, {href: h})); }}, 'Apply'))); setTimeout(() => i.focus()); }); };

/* ---------- menus ---------- */
let menuEl; const closeMenu = () => { menuEl?.remove(); menuEl = null; };
const MENUS = {
  File: () => [['New document', () => active.open(store.create())], ['Open…', () => library(active)], ['Upload…', () => pickFiles(active)], 0, ['Start a rewrite of this document', startRewrite], ['Download…', exportDialog], 0, ['Save a version now', async () => { active.flush(); const v = await store.version(active.rec, 'Saved by hand'); toast(v ? 'Version saved.' : 'Couldn’t save a version in this browser.'); }], ['Hard save everything to a file', hardSave], ['Load a hard save…', () => pickFiles(active, '.json')], ...(App.standalone ? [['Print or save as PDF…', printDoc], 0, ['Sync between devices…', syncDialog], ...(store.hosted ? [['Sync now', async () => { flushAll(); await store.sync1.go(); toast(store.problem || (store.failed ? 'No connection. Your work is saved here and will sync later.' : 'Synced.')); }]] : []), ...(App.canInstall() ? [['Install on this device', App.install]] : [])] : []), ...(window.claude?.use ? [['Get the offline copy', offlineCopy]] : [])],
  Edit: () => [['Undo', () => run(PM.undo), mod + 'Z'], ['Redo', () => run(PM.redo), mod + 'Y'], 0, ['Find and replace', () => openFind(), mod + 'F'], ['Search every document', () => openTool('search'), mod + (mac ? '⇧F' : 'Shift+F')], ['Select all', () => { active.view.focus(); active.view.dispatch(active.view.state.tr.setSelection(new PM.AllSelection(active.view.state.doc))); }, mod + 'A']],
  View: () => [['Full screen', () => setFull(true)], ['Swap sides', swap], [(view0.wires ? '✓ ' : '') + 'Show link bands', () => setView({wires: !view0.wires})], [(view0.gaps ? '✓ ' : '') + 'Mark paragraphs with no rewrite', () => setView({gaps: !view0.gaps})], 0, ...[.8, 1, 1.25, 1.5].map(z => [(view0.zoom === z ? '✓ ' : '') + 'Zoom ' + z * 100 + '%', () => setView({zoom: z})])],
  Insert: () => [['Scene break', () => run(sceneBreak), mod + '↵'], ['Web link…', linkDialog, mod + 'K'], ['Note on selection', () => addNote(active)], ['Link passages', quickLink, mod + (mac ? '⇧K' : 'Shift+K')], ['Bookmark this place', addPlace, mod + 'D']],
  Tools: () => [...Object.entries(TOOLS).map(([k, t]) => [t[0], () => openTool(k)]), 0, ['Next paragraph with no rewrite', nextGap], [(view0.proof === false ? '' : '✓ ') + 'Underline mistakes as you write', () => { setView({proof: view0.proof === false}); prose.on.fn(); }]]
};
const NEEDS = /Download|Print or|version now|Start a rewrite|Undo|Redo|Find and|Select all|Scene|Web link|Note on|Bookmark this|Link to|Next para/;
const openMenu = (btn, items) => {
  closeMenu(); const r = btn.getBoundingClientRect();
  menuEl = el('div', {class: 'menu', role: 'menu'}, ...items.map(i => i ? el('button', {role: 'menuitem', disabled: NEEDS.test(i[0]) && !active?.view, onclick: () => { closeMenu(); Promise.resolve(i[1]()).catch(oops); }}, i[0], i[2] ? el('kbd', {}, i[2]) : null) : el('hr')));
  document.body.append(menuEl); menuEl.style.left = Math.max(6, Math.min(r.left, innerWidth - menuEl.offsetWidth - 6)) + 'px'; menuEl.style.top = r.bottom + 2 + 'px'; menuEl.for = btn; menuEl.querySelector('button').focus({preventScroll: true});
  menuEl.addEventListener('keydown', e => { const b = [...menuEl.querySelectorAll('button:not(:disabled)')], i = b.indexOf(document.activeElement), k = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (k) { e.preventDefault(); b[(i + k + b.length) % b.length].focus(); } if (e.key === 'Escape') { closeMenu(); btn.focus(); } });
};
for (const k of Object.keys(MENUS)) $('#menus').append(el('button', {'aria-haspopup': 'menu', onclick: e => { const b = e.currentTarget; menuEl?.for === b ? closeMenu() : openMenu(b, MENUS[k]()); }, onpointerenter: e => { if (menuEl && menuEl.for !== e.currentTarget && e.pointerType === 'mouse') openMenu(e.currentTarget, MENUS[k]()); }}, k));
addEventListener('pointerdown', e => { if (menuEl && !menuEl.contains(e.target) && !e.target.closest?.('#menus')) closeMenu(); });
// Full screen hides the browser and the menus. If the browser refuses, the menus still go.
const setFull = (on = !document.body.classList.contains('full')) => {
  document.body.classList.toggle('full', on); B.full.setAttribute('aria-pressed', on); B.full.title = on ? 'Leave full screen (Esc)' : 'Full screen';
  if (on) document.documentElement.requestFullscreen?.({navigationUI: 'hide'}).catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  requestAnimationFrame(wires);
};
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && document.body.classList.contains('full')) setFull(false); });
const setView = v => { view0 = {...view0, ...v}; LS.set('view', view0); $('#panes').style.setProperty('--z', view0.zoom); for (const p of Object.values(panes)) p.box.classList.toggle('gaps', view0.gaps && p.side === 'l'); wires(); };

/* ---------- dialogs: library, export ---------- */
const foot = (...b) => el('div', {class: 'foot'}, ...b);
const dialog = (title, build) => { const d = $('#dlg'), close = () => d.close(); d.replaceChildren(el('h2', {}, title)); build(d, close); if (!d.open) d.showModal(); return close; };
$('#dlg').addEventListener('click', e => { if (e.target === e.currentTarget && e.offsetX < 0) e.currentTarget.close(); });
const when = t => new Date(t).toLocaleString('en-GB', {day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'});
const library = pane => dialog('Your documents', (d, close) => {
  const list = el('div'), draw = () => list.replaceChildren(...(store.list().length ? store.list().map(r => {
    const del = el('button', {onclick: async () => { if (del.dataset.sure) { for (const p of Object.values(panes)) if (p.rec?.id === r.id) p.close(); await store.remove(r.id); draw(); drawBooks(); } else { del.dataset.sure = 1; del.textContent = 'Really delete?'; del.style.color = 'var(--red)'; } }}, 'Delete');
    const go = p => () => { close(); p.open(r); };
    return el('div', {class: 'doc'}, el('span', {}, r.title, el('small', {}, `${num(r.words || 0)} words · edited ${when(r.updated)}${store.hosted && r.dirty ? ' · not synced yet' : ''}`)), el('span', {}, el('button', {class: 'line', onclick: go(panes.l)}, 'Left'), el('button', {class: 'line', onclick: go(panes.r)}, 'Right'), del));
  }) : [el('p', {}, 'Nothing saved yet. Upload a file or start a blank page.')]));
  draw(); d.append(list, foot(el('button', {onclick: close}, 'Close'), el('button', {class: 'line', onclick: () => { close(); pane.open(store.create()); }}, 'Blank page'), el('button', {class: 'go', onclick: () => { close(); pickFiles(pane); }}, 'Upload files')));
});
const safeName = s => s.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').trim().slice(0, 120) || 'document';
const exportDialog = () => { const p = active; p.flush(); dialog('Download', (d, close) => {
  let fmt = LS.get('fmt', 'epub'); const title = el('input', {id: 'x-title', value: p.rec.title}), who = el('input', {id: 'x-author', value: p.rec.author || p.other.rec?.author || ''});
  const go = el('button', {class: 'go', onclick: async () => {
    go.disabled = true; go.textContent = 'Preparing…'; const m = {title: title.value.trim() || 'Untitled', author: who.value.trim(), rights: p.rec.rights || ''};
    if (m.author !== p.rec.author) { p.rec.author = m.author; store.save(p.rec); }
    try { const data = await App.exportDoc(fmt, p.view.state.doc, m); if (await App.saveFile(safeName(m.title) + '.' + fmt, data)) { close(); toast('Downloaded.'); } } catch (e) { oops(e); } go.disabled = false; go.textContent = 'Download';
  }}, 'Download');
  d.append(...Object.entries(App.FORMATS).map(([k, n]) => el('label', {class: 'rad'}, el('input', {type: 'radio', name: 'fmt', value: k, checked: k === fmt, onchange: () => { fmt = k; LS.set('fmt', k); }}), n)), el('label', {}, 'Title', title), el('label', {}, 'Author', who), foot(el('button', {onclick: close}, 'Cancel'), go));
}); };
const hardSave = async () => { for (const p of Object.values(panes)) p.flush(); toast('Gathering your documents…'); const data = await store.hardSave(), t = new Date(), z = n => String(n).padStart(2, '0'); if (await App.saveFile(`SBSS hard save ${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())} ${z(t.getHours())}${z(t.getMinutes())}.json`, data)) toast('Hard save downloaded.'); };
const printDoc = async () => { const p = active; p.flush(); App.printDoc(await App.exportDoc('html', p.view.state.doc, {title: p.rec.title, author: p.rec.author, rights: p.rec.rights}), p.rec.title); };
const syncDialog = () => dialog('Sync between devices', (d, close) => {
  const now = store.sync1.now;
  if (now) return d.append(el('p', {}, `This device syncs with ${now.repo}, your private repository on GitHub.`), el('p', {}, store.problem || (store.failed ? 'No connection right now. Changes are saved on this device and will sync later.' : 'Everything saved here also goes there.')),
    foot(el('button', {class: 'line', onclick: () => { store.sync1.stop(); syncDialog(); }}, 'Change the key'), el('button', {class: 'line', onclick: () => { store.sync1.stop(); close(); toast('Sync is off on this device. Your documents are still here.'); }}, 'Turn off on this device'), el('button', {class: 'go', onclick: close}, 'Close')));
  const hint = new URLSearchParams(location.hash.slice(1)).get('repo') || LS.get('repo', ''), repo = el('input', {value: hint, placeholder: 'your-name/your-repository', autocapitalize: 'off', autocomplete: 'off', spellcheck: false}), key = el('input', {type: 'password', placeholder: 'github_pat_…', autocomplete: 'off'}), msg = el('p', {class: 'bad', role: 'alert'});
  const go = el('button', {class: 'go', onclick: async () => {
    const r = repo.value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/*$/, ''), t = key.value.trim(); if (!/^[\w.-]+\/[\w.-]+$/.test(r)) return msg.textContent = 'Write the repository as name/repository.'; if (!t) return msg.textContent = 'Paste the key.';
    go.disabled = true; msg.textContent = 'Checking…'; try { flushAll(); await store.sync1.connect({repo: r, token: t}); LS.set('repo', r); App.keepSafe(); close(); toast('Sync is on. Your documents are on their way.'); } catch (e) { msg.textContent = e.message; } go.disabled = false;
  }}, 'Turn on sync');
  d.append(el('p', {}, 'Your documents are kept on this device and copied to a private GitHub repository that belongs to you. Each device needs the key once. It is kept in this browser and sent only to GitHub.'),
    el('label', {}, 'Repository', repo), el('label', {}, 'Key', key), el('p', {}, el('a', {href: 'https://github.com/settings/personal-access-tokens/new?name=SBSS&description=Side+by+Side+Scribe&expires_in=none&contents=write', target: '_blank', rel: 'noopener noreferrer'}, 'Make a key on GitHub'), '. Under Repository access choose “Only select repositories” and pick this one repository.'), msg,
    foot(el('button', {class: 'line', onclick: close}, 'Cancel'), go));
});
App.offerUpdate = go => { const t = $('#toast'); clearTimeout(toastT); t.replaceChildren('A new version is ready. ', el('button', {onclick: () => { flushAll(); setTimeout(go, 300); }}, 'Reload')); t.hidden = false; };
const offlineCopy = async () => { const r = await fetch('offline.html'); if (!r.ok) throw new Error('Couldn’t fetch the offline copy. Try again.'); if (await App.saveFile('SBSS offline.html', await r.text())) toast('Saved. Open it in Chrome, then load a hard save to bring your documents across.'); };

let pickFor; const pickFiles = (pane, accept = App.ACCEPT) => { pickFor = pane; const f = $('#file'); f.accept = accept; f.value = ''; f.click(); };
$('#file').addEventListener('change', e => addFiles([...e.target.files], pickFor || active));
const addFiles = async (files, pane) => {
  let first = null, n = 0;
  for (const f of files) {
    toast(`Reading ${f.name}…`); await new Promise(r => setTimeout(r, 20));
    try {
      const x = await App.readFile(f);
      if (x.backup) { const s = await store.sync(x.backup); await bothSides(s.both, `Hard save loaded: ${s.added} added, ${s.updated} updated, ${s.same} already up to date${s.both.length ? `, ${s.both.length} changed in both places` : ''}.`); continue; }
      const r = store.create({title: x.title, author: x.author || '', rights: x.rights || '', html: App.docHTML(x.doc), words: App.words(x.doc)}); await store.save(r); first ??= r; n++;
    } catch (e) { return oops(e); }
  }
  if (first) { await pane.open(first); drawBooks(); toast(n > 1 ? `${n} documents added. Switch between them at the top.` : `Opened ${first.title}.`); }
};
const bothSides = async (pairs, msg) => { if (!pairs.length) return toast(msg); toast(msg + ' Both versions are kept.', 'Compare', async () => { const [a, b] = pairs[0]; await panes.l.open(store.docs.get(a), {pair: false}); await panes.r.open(store.docs.get(b), {pair: false}); }); };
const startRewrite = async () => {
  const p = active, src = p.rec, kids = []; p.flush();
  p.view.state.doc.forEach(n => { if (n.type === N.heading) kids.push(N.heading.create(n.attrs, n.textContent ? schema.text(n.textContent) : null), N.paragraph.create()); });
  const doc = kids.length ? schema.node('doc', null, kids) : App.emptyDoc(), r = store.create({title: src.title + ' (rewrite)', author: src.author, rights: src.rights, html: App.docHTML(doc), words: App.words(doc), pair: src.id, of: src.id});
  src.pair = r.id; await store.save(r); store.save(src); if (p.side === 'r') swap(); await panes.r.open(r, {pair: false}); toast(kids.length ? 'New page made with the same chapter headings.' : 'New blank page made.');
};

/* ---------- find and replace ---------- */
const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’‘]/g, "['’‘]").replace(/["“”]/g, '["“”]');
let findPane; const F = {};
const buildFind = () => {
  F.q = el('input', {id: 'find-q', placeholder: 'Find', 'aria-label': 'Find', oninput: () => search(), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } if (e.key === 'Escape') closeFind(); }});
  F.r = el('input', {id: 'find-r', placeholder: 'Replace with', 'aria-label': 'Replace with'}); F.n = el('span', {role: 'status'}); F.c = el('button', {'aria-pressed': 'false', title: 'Match case', onclick: () => { F.c.setAttribute('aria-pressed', F.c.getAttribute('aria-pressed') !== 'true'); search(); }}, 'Aa');
  $('#find').append(F.q, F.c, ib('prev', 'Previous', () => step(-1)), ib('next', 'Next', () => step(1)), F.n, F.r, el('button', {class: 'line', onclick: () => replace(false)}, 'Replace'), el('button', {class: 'line', onclick: () => replace(true)}, 'Replace all'), ib('x', 'Close find', () => closeFind()));
};
const openFind = () => { if (!active?.view) return; findPane = active; const s = active.view.state, t = s.selection.empty ? '' : s.doc.textBetween(s.selection.from, s.selection.to, ' '); $('#find').hidden = false; if (t && t.length < 80) F.q.value = t; F.q.focus(); F.q.select(); search(); };
const closeFind = () => { $('#find').hidden = true; for (const p of Object.values(panes)) p.tell({q: null}); findPane?.view?.focus(); wires(); };
const search = (re, at) => { const p = findPane; if (!p?.view) return; if (!(re instanceof RegExp)) re = F.q.value ? new RegExp(reEsc(F.q.value), F.c.getAttribute('aria-pressed') === 'true' ? 'gu' : 'giu') : null; p.other.tell({q: null}); const from = p.view.state.selection.from; p.tell({q: re, cur: -1}); const h = look.getState(p.view.state).hits; if (at != null) { step(0, at); return; } let i = h.findIndex(x => x.from >= from); step(0, i < 0 ? 0 : i); };
const step = (d, to) => { const p = findPane; if (!p?.view) return; const s = look.getState(p.view.state), n = s.hits.length, i = n ? ((to ?? s.cur + d) + n) % n : -1; p.tell({cur: i}); F.n.textContent = n ? `${num(i + 1)} of ${n >= 5000 ? '5,000+' : num(n)}` : F.q.value || s.q ? 'No matches' : ''; if (n) { p.show(); p.jump(s.hits[i].from, .35); } };
const replace = all => {
  const p = findPane; if (!p?.view) return; if (p.rec.locked) return toast('This side is read-only. Press the padlock to edit it.'); p.flush(); const s = look.getState(p.view.state), h = all ? s.hits : s.hits.slice(Math.max(0, s.cur), s.cur + 1); if (!h.length) return;
  if (all) store.version(p.rec, 'Before replace all'); let tr = p.view.state.tr;
  [...h].reverse().forEach(x => { const m = p.view.state.doc.resolve(x.from + 1).marks(); F.r.value ? tr.replaceWith(x.from, x.to, schema.text(F.r.value, m)) : tr.delete(x.from, x.to); });
  p.view.dispatch(tr); all ? toast(`Replaced ${num(h.length)}.`) : 0; step(0);
};

/* ---------- the tools panel ---------- */
let tool = '', noteFocus = null;
// Project writing rules. This only points; it never changes the text.
const RULES = [
  ['American spelling', /\b(colou?r(?<=color)(s|ed|ing|ful|less)?|gr(?:ay)(s|ed|er|ish)?|hon(?:or)(s|ed|ing|able)?|arm(?:or)(s|ed|y)?|harb(?:or)(s|ed|ing)?|neighb(?:or)(s|ing|hood)?|rum(?:or)(s|ed)?|vap(?:or)|val(?:or)|lab(?:or)(s|ed|er|ers|ing)?|parl(?:or)(s)?|hum(?:or)|od(?:or)(s)?|behavi(?:or)(s)?|fav(?:or)(s|ed|ite|ites)?|cent(?:er)(s|ed)?|theat(?:er)s?|somb(?:er)|defense|offense|jewelry|plow(s|ed|ing)?|mold(s|y)?|skeptic(al|s)?|travel(?:ed|ing|er|ers)|cancel(?:ed|ing)|gotten)\b/giu]
];
const TOOLS = {
  chapters: ['Chapters and progress', drawChapters], links: ['Links', drawLinks], places: ['Bookmarks', drawPlaces], notes: ['Notes', drawNotes], check: ['Writing rules check', drawCheck], proof: ['Spelling and grammar', drawProof], search: ['Search every document', drawSearch], history: ['Version history', drawHistory]
};
function openTool(k, focus) { tool = k; noteFocus = focus || null; if (k) LS.set('tool', k); setView({tool: k}); $('#tools').hidden = !k; B.tools.setAttribute('aria-pressed', !!k); if (k) { const s = el('select', {id: 'tool-pick', 'aria-label': 'Tool', onchange: () => openTool(s.value)}, ...Object.entries(TOOLS).map(([v, t]) => el('option', {value: v}, t[0]))); s.value = k; $('#tools').replaceChildren(el('header', {}, s, ib('x', 'Close tools', () => openTool(''))), el('div', {class: 'body'})); drawTool(true); } wires(); }
let toolT; const drawTool = now => { clearTimeout(toolT); const f = () => { if (!tool) return; const b = $('#tools .body'); if (!now && b.contains(document.activeElement) && /TEXTAREA|INPUT/.test(document.activeElement.tagName)) return; const y = b.scrollTop; TOOLS[tool][1](b, now); if (!now) b.scrollTop = y; }; now ? f() : toolT = setTimeout(f, 150); };
const say = (b, t) => b.replaceChildren(el('p', {}, t));
const pct = (a, b) => b ? Math.min(100, Math.round(a / b * 100)) : 0;

function drawChapters(b) {
  const p = panes.l.view ? panes.l : panes.r, o = p.other; if (!p.view) return say(b, 'Open a document to see its chapters.');
  const cs = chapters(p.view.state.doc), mate = o.view && new Map(chapters(o.view.state.doc).map(c => [c.key, c])), here = p.scroll.clientHeight ? p.topPos() + 2 : 0;
  if (!cs.length) return say(b, 'This document has no headings yet. Give chapter titles a heading style and they’ll appear here.');
  const real = cs.filter(c => c.w), st = c => p.rec.status[c.key] || (mate?.get(c.key)?.w || c.linked ? 'drafting' : 'to do'), done = real.filter(c => st(c) === 'done').length;
  let paras = 0, linked = 0; p.view.state.doc.forEach(n => { if (n.type !== N.heading && n.textContent.trim()) { paras++; if (hasLink(n)) linked++; } });
  const meter = el('i'); meter.style.width = pct(done, real.length) + '%'; let cur = null; for (const c of cs) if (c.pos <= here) cur = c;
  b.replaceChildren(el('p', {}, el('b', {}, `${done} of ${real.length} chapters done`), el('br'), `${pct(linked, paras)}% of paragraphs linked to a rewrite` + (o.view ? ` · ${num(o.rec.words)} words written against ${num(p.rec.words)}` : '')), el('div', {class: 'meter'}, meter),
    el('div', {class: 'acts'}, el('button', {class: 'line', onclick: nextGap}, 'Next gap'), o.view ? null : el('button', {class: 'line', onclick: startRewrite}, 'Start a rewrite')),
    ...cs.map(c => { const s = st(c), m = mate?.get(c.key); return el('div', {class: `row l${Math.max(1, Math.min(3, c.l))}` + (c === cur ? ' here' : '')},
      el('button', {onclick: () => { p.jump(c.pos + 1, .04); if (m) o.jump(m.pos + 1, .04); if (innerWidth <= 900) openTool(''); }}, c.w ? c.t : el('b', {}, c.t), c.w ? el('small', {}, `${num(c.w)} words${m ? ` → ${num(m.w)}` : ''}${c.linked ? ` · ${pct(c.linked, c.paras)}% linked` : ''}`) : null),
      c.w ? el('button', {class: 'st ' + s.replace(' ', ''), title: 'Change status', onclick: () => { p.rec.status[c.key] = s === 'to do' ? 'drafting' : s === 'drafting' ? 'done' : 'to do'; store.save(p.rec); drawTool(true); }}, s[0].toUpperCase() + s.slice(1)) : null); }));
}
function nextGap() {
  const p = panes.l; if (!p.view) return toast('Open the original on the left first.'); const from = p.gapAt?.doc === p.view.state.doc && Math.abs(p.scroll.scrollTop - p.gapAt.y) < 4 ? p.gapAt.pos + 1 : p.topPos(); let hit = -1, any = -1;
  p.view.state.doc.forEach((n, pos) => { if (n.type === N.paragraph && n.textContent.trim() && !hasLink(n)) { if (any < 0) any = pos; if (hit < 0 && pos >= from) hit = pos; } });
  if (hit < 0) hit = any; if (hit < 0) return toast('Every paragraph on the left is linked to a rewrite.');
  p.show(); p.jump(hit + 1); const n = p.view.state.doc.nodeAt(hit); p.view.dispatch(p.view.state.tr.setSelection(PM.TextSelection.create(p.view.state.doc, hit + 1, hit + 1 + n.content.size))); p.activate(); p.view.focus(); p.gapAt = {doc: p.view.state.doc, pos: hit, y: p.scroll.scrollTop};
}
function drawLinks(b) {
  const p = active?.view ? active : panes.l.view ? panes.l : panes.r; if (!p.view) return say(b, 'Open a document to see its links.');
  const A = marksIn(p.view.state.doc), O = p.other.view && marksIn(p.other.view.state.doc), txt = (x, r) => clip(x.view.state.doc.textBetween(r.from, r.to, ' ', ' '));
  if (!A.size) return say(b, 'No links yet. Highlight a passage on the left and its new version on the right, then press “Link passages”.');
  b.replaceChildren(el('p', {}, `${num(A.size)} linked ${A.size === 1 ? 'passage' : 'passages'} in ${p.rec.title}`), ...[...A].map(([id, r]) => { const m = O?.get(id), dot = el('span', {class: 'dot'}), ot = store.docs.get(p.rec.links[id]?.o)?.title; dot.style.background = `var(--c${hue(id)})`; return el('div', {class: 'row'}, el('button', {onclick: () => { goLink(id, p); if (innerWidth <= 900) openTool(''); }}, dot, txt(p, r), el('small', {}, m ? '→ ' + txt(p.other, m) : isBroken(p, id) ? '⚠ Its match has been deleted' : 'In ' + ot)), ib('x', 'Unlink', () => unlink(id))); }));
}
function drawNotes(b) {
  const p = active?.view ? active : panes.l; if (!p.view) return say(b, 'Open a document to see its notes.'); const A = marksIn(p.view.state.doc, 'note'), all = Object.entries(p.rec.notes);
  const add = el('div', {class: 'acts'}, el('button', {class: 'line', onclick: () => addNote(p)}, 'Note on selected text'));
  if (!all.length) return b.replaceChildren(el('p', {}, 'No notes yet. Highlight some text and add one.'), add);
  b.replaceChildren(el('p', {}, 'Notes in ' + p.rec.title + '. They never go into downloads.'), add, ...all.sort((x, y) => (A.get(x[0])?.from ?? 1e9) - (A.get(y[0])?.from ?? 1e9)).map(([id, n]) => {
    const r = A.get(id), t = el('textarea', {id: 'note-' + id, value: n.t, placeholder: 'Write a note', 'aria-label': 'Note', oninput: () => { n.t = t.value; clearTimeout(p.nT); const rec = p.rec; p.nT = setTimeout(() => store.save(rec), 500); }}); if (id === noteFocus) setTimeout(() => { t.focus(); t.scrollIntoView({block: 'nearest'}); });
    return el('div', {}, el('div', {class: 'row'}, el('button', {onclick: () => { if (r) { p.show(); p.jump(r.from); } }}, el('small', {}, r ? '“' + clip(p.view.state.doc.textBetween(r.from, r.to, ' ', ' '), 70) + '”' : 'The text this was on has been deleted')), ib('x', 'Delete note', () => { unmark(p, id, M.note); delete p.rec.notes[id]; store.save(p.rec); drawTool(true); })), t);
  }));
}
function drawPlaces(b) {
  const hold = {onmousedown: e => e.preventDefault()};
  const open = new Set(Object.values(panes).flatMap(p => p.rec ? [p.rec.id, p.rec.of, p.rec.pair] : []).filter(Boolean)), mine = x => open.has(x.l?.d) || open.has(x.r?.d);
  const list = allPlaces().sort((x, y) => (y.at || 0) - (x.at || 0)), here = list.filter(mine), rest = list.filter(x => !mine(x));
  const row = x => {
    const side = (s, t) => okSide(x[s]) ? el('small', {}, `${t}: ${clip(x[s].h || store.docs.get(x[s].d).title, 40)}${x[s].q && x[s].q !== x[s].h ? ' · “' + clip(x[s].q, 50) + '”' : ''}`) : null;
    if (x.id === noteFocus) { const i = el('input', {id: 'place-name', value: x.n || '', placeholder: placeName({...x, n: ''}), 'aria-label': 'Bookmark name', maxLength: 80}), done = () => { if (noteFocus !== x.id) return; noteFocus = null; putPlace(x.id, {n: i.value.trim()}); drawTool(true); }; i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); done(); } if (e.key === 'Escape') { noteFocus = null; drawTool(true); } }; i.onblur = done; setTimeout(() => i.isConnected && i.focus()); return el('div', {class: 'row'}, i, el('button', {class: 'line', ...hold, onclick: done}, 'Save')); }
    return el('div', {class: 'row'}, el('button', {title: 'Go to this bookmark', onclick: () => goPlace(x).catch(oops)}, el('b', {}, placeName(x)), side('l', okSide(x.r) ? 'Original' : 'Left'), side('r', okSide(x.l) ? 'Rewrite' : 'Right'), el('small', {}, when(x.at))),
      el('span', {}, ib('pen', 'Rename', () => { noteFocus = x.id; drawTool(true); }), ib('x', 'Delete bookmark', () => { putPlace(x.id, {x: 1}); for (const p of Object.values(panes)) p.spots(); drawTool(true); toast('Bookmark deleted.', 'Undo', () => { putPlace(x.id, {x: 0}); for (const p of Object.values(panes)) p.spots(); drawTool(true); }); })),
      mine(x) ? el('button', {class: 'line', title: 'Keep this bookmark, but move it to where you are now', onclick: () => { for (const p of Object.values(panes)) p.flush(); putPlace(x.id, {at: Date.now(), ...placesNow()}); for (const p of Object.values(panes)) p.spots(); drawTool(true); toast('Bookmark moved to where you are now.'); }}, 'Move it here') : null);
  };
  b.replaceChildren(el('div', {class: 'acts'}, el('button', {class: 'line', ...hold, onclick: addPlace}, 'Bookmark this place')), ...(here.length ? here.map(row) : [el('p', {}, 'No bookmarks in this book yet. A bookmark keeps your place on both sides, and opening it brings both back.')]), ...(rest.length ? [el('p', {}, 'Other books'), ...rest.map(x => { const r = row(x), t = store.docs.get(okSide(x.l) ? x.l.d : x.r.d).title; r.querySelector('button')?.prepend(el('small', {}, t)); return r; })] : []));
}
function drawCheck(b) {
  const p = active?.view ? active : panes.r.view ? panes.r : panes.l; if (!p.view) return say(b, 'Open a document to check it.');
  const res = [...(App.RULES || []).map(([n, r, f]) => [n, new RegExp(r, f)]), ...RULES].map(([n, re]) => [n, re, findAll(p.view.state.doc, re).length]).filter(r => r[2]);
  b.replaceChildren(el('p', {}, `Checking ${p.rec.title}. This only points things out. Some will be fine as they are.`), ...(res.length ? res.map(([n, re, c]) => el('div', {class: 'row'}, el('button', {onclick: () => { findPane = p; F.q.value = ''; $('#find').hidden = false; search(re); if (innerWidth <= 900) openTool(''); }}, n), el('span', {}, num(c)))) : [el('p', {}, 'Nothing to flag.')]));
}
function drawProof(b) {
  const p = active?.view ? active : panes.r.view ? panes.r : panes.l; if (!p.view) return say(b, 'Open a document to check it.'); if (!prose.ready) { prose.load(); return say(b, 'Loading the dictionary…'); }
  const seen = new Map(), doc = p.view.state.doc; doc.descendants(n => { if (!n.isTextblock) return true; for (const x of prose.spelling(n)) seen.set(x.w, (seen.get(x.w) || 0) + 1); return false; });
  const list = [...seen].sort((x, y) => x[1] - y[1] || x[0].localeCompare(y[0])), go = w => { findPane = p; F.q.value = ''; $('#find').hidden = false; search(new RegExp(`(?<![\\p{L}\\p{M}])${reEsc(w)}(?![\\p{L}\\p{M}])`, 'gu')); if (innerWidth <= 900) openTool(''); };
  const cs = chapters(doc), pos = p.topPos() + 2, ch = cs.filter(c => c.pos <= pos).pop(), from = ch?.pos ?? 0, to = ch?.end ?? doc.content.size, G = []; let left = 0;
  if (prose.gstate !== 'offline' && prose.gstate !== 'failed') doc.nodesBetween(from, to, (n, at) => { if (!n.isTextblock) return true; const g = prose.grammar(n); if (g === null) left++; else for (const x of g) G.push([x, at, n.textBetween(0, n.content.size, null, '\n')]); return false; });
  const note = {offline: 'The grammar check needs the online app. Spelling works here.', failed: 'The grammar check couldn’t start in this browser. Spelling still works.'}[prose.gstate];
  b.replaceChildren(...[el('p', {}, 'Checking ' + p.rec.title + '. It all happens on your device.'), el('h3', {}, 'Grammar in ' + (ch ? clip(ch.t, 44) : 'this document')),
    ...(note ? [el('p', {}, note)] : [left ? el('p', {}, prose.gstate === 'loading' ? 'Loading the grammar checker. The first time takes a little longer.' : `Reading… ${num(left)} ${left === 1 ? 'paragraph' : 'paragraphs'} to go`) : G.length ? null : el('p', {}, 'Nothing to flag in this chapter.')].filter(Boolean)),
    ...G.slice(0, 150).map(([x, at, t]) => el('div', {class: 'row'}, el('button', {onclick: () => { p.show(); p.jump(at + 1 + x.a, .35); const s = p.view.state; if (at + 1 + x.b <= s.doc.content.size) p.view.dispatch(s.tr.setSelection(PM.TextSelection.create(s.doc, at + 1 + x.a, at + 1 + x.b))); p.view.focus(); if (innerWidth <= 900) openTool(''); }}, (x.a > 24 ? '…' : '') + t.slice(Math.max(0, x.a - 24), x.a), el('mark', {}, t.slice(x.a, x.b)), t.slice(x.b, x.b + 24), el('small', {}, x.msg)), el('button', {class: 'line', onclick: () => prose.ignore(x, t)}, 'Ignore'))),
    el('h3', {}, 'Spelling, whole document'), el('p', {}, list.length ? `${num(list.length)} words not in the dictionary, rarest first. Press one to find it.` : 'Nothing to flag.'),
    ...list.slice(0, 250).map(([w, n]) => el('div', {class: 'row'}, el('button', {onclick: () => go(w)}, w, n > 1 ? el('small', {}, num(n) + ' times') : null), el('button', {class: 'line', onclick: () => prose.add(w)}, 'Add'))), list.length > 250 ? el('p', {}, `And ${num(list.length - 250)} more.`) : null].filter(Boolean));
}
function drawSearch(b, fresh) {
  if (!fresh) return; const q = el('input', {id: 'all-q', type: 'search', placeholder: 'A name, a place, a phrase', 'aria-label': 'Search every document'}), out = el('div'); let t, run = 0;
  const go = async () => {
    const me = ++run, s = q.value.trim(); if (s.length < 2) return out.replaceChildren(); const re = new RegExp(reEsc(s), 'giu'), kids = []; let total = 0;
    for (const p of Object.values(panes)) p.flush();
    for (const r0 of store.list()) {
      let r; try { r = await store.load(r0.id); } catch { kids.push(el('p', {}, r0.title + ' can’t be reached right now.')); continue; } if (me !== run) return;
      const box = document.createElement('template'); box.innerHTML = r.html.replace(/<br\/>/g, '\n'); let n = 0, ch = ''; const rows = [];
      for (const e of box.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6')) { const x = e.textContent; if (/^H/.test(e.tagName)) ch = x; re.lastIndex = 0; let m; while (m = re.exec(x)) { const k = n++; if (rows.length < 40) { const a = Math.max(0, m.index - 40); rows.push(el('div', {class: 'row'}, el('button', {onclick: async () => { const p = panes.r.rec?.id === r.id ? panes.r : panes.l.rec?.id === r.id ? panes.l : active; await p.open(store.docs.get(r.id), {pair: false}); findPane = p; F.q.value = s; F.c.setAttribute('aria-pressed', 'false'); $('#find').hidden = false; search(null, k); }}, (a ? '…' : '') + x.slice(a, m.index), el('mark', {}, m[0]), x.slice(m.index + m[0].length, m.index + m[0].length + 60), el('small', {}, clip(ch, 50))))); } } }
      if (n) { total += n; kids.push(el('p', {}, el('b', {}, r.title), ` · ${num(n)}${n > rows.length ? `, first ${rows.length} shown` : ''}`), ...rows); }
    }
    out.replaceChildren(...(total ? kids : [el('p', {}, 'No matches in any document.'), ...kids]));
  };
  q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(go, 300); }); b.replaceChildren(q, out); q.focus();
}
async function drawHistory(b, fresh) {
  const p = active?.view ? active : panes.r; if (!p?.view) return say(b, 'Open a document to see its past versions.'); if (!fresh && b.dataset.h === p.rec.id) return; b.dataset.h = p.rec.id;
  const rec = p.rec, top = [el('p', {}, `Past versions of ${rec.title}. One is kept automatically each time you start writing, and every half hour after that.`), el('div', {class: 'acts'}, el('button', {class: 'line', onclick: async () => { p.flush(); await store.version(rec, 'Saved by hand'); drawTool(true); }}, 'Save a version now'))];
  b.replaceChildren(...top); const vs = await store.versions(rec.id); if (tool !== 'history' || p.rec !== rec) return;
  b.replaceChildren(...top, ...(vs.length ? vs.map(v => el('div', {class: 'row'}, el('button', {title: 'Open a copy of this version on the other side', onclick: async () => { try { const c = store.create({title: `${rec.title} (${when(v.at)})`, author: rec.author, html: await store.versionHTML(v), words: v.words}); await store.save(c); await p.other.open(c, {pair: false}); } catch (e) { oops(e); } }}, when(v.at), el('small', {}, `${v.label} · ${num(v.words || 0)} words · press to open a copy`)),
    el('button', {class: 'line', onclick: async () => { try { const h = await store.versionHTML(v); p.flush(); await store.version(rec, 'Before going back'); rec.html = h; await store.save(rec); p.reload(); toast('Went back to ' + when(v.at) + '. The version you had is in the list too.'); drawTool(true); } catch (e) { oops(e); } }}, 'Restore'))) : [el('p', {}, 'No versions yet.')]));
}

/* ---------- dictation ---------- */
let dict = null; const dictate = () => { if (!dict) return; if (dict.active()) return dict.stop(); active?.view?.focus(); if (App.standalone && !LS.get('dictOK', false)) { LS.set('dictOK', true); toast('Listening. In Chrome, dictation sends the sound to Google to be turned into text.'); } dict.start().catch(e => { if (!['stopped', 'dismissed'].includes(e.code)) toast(e.code === 'not_granted' ? 'Dictation is blocked for this page. You can allow it in the page’s permissions.' : 'Dictation isn’t available right now.'); }); };
const spoken = text => {
  const p = active; if (!p?.view || p.rec.locked) return;
  for (const part of text.split(/[\s,.]*\b(new paragraph|new line|scene break)\b[\s,.]*/i)) {
    const c = part.toLowerCase(), v = p.view; if (c === 'new paragraph') enter(v.state, v.dispatch); else if (c === 'new line') v.dispatch(v.state.tr.replaceSelectionWith(N.hard_break.create())); else if (c === 'scene break') sceneBreak(v.state, v.dispatch);
    else if (part.trim()) { const s = v.state, b = s.selection.$from.parent.textBetween(0, s.selection.$from.parentOffset, null, '\n'), x = part.trim(); v.dispatch(s.tr.insertText((b && !/\s$/.test(b) && !/^[,.;:!?]/.test(x) ? ' ' : '') + x).scrollIntoView()); }
  }
};
const setUpDictation = async () => { dict = App.standalone ? App.browserDictation() : await window.claude?.use?.('dictation').catch(() => null); if (!dict) return; B.mic.hidden = false; dict.onFinal(e => spoken(e.text)); dict.onState(e => { B.mic.setAttribute('aria-pressed', e.state !== 'idle'); }); };

/* ---------- saving status, sync, start ---------- */
const status = () => {
  const s = $('#status'), w = store.where, any = Object.values(panes).some(p => p.stale), off = !navigator.onLine;
  const t = w === 'memory' && !store.hosted ? 'This browser won’t keep your work. Make a hard save before you close.' : any ? 'Saving…' : store.problem ? store.problem + '. Saved on this device' : store.hosted ? store.waiting && !store.failed && !off ? 'Fetching your documents…' : (store.failed || off ? 'Offline. Saved on this device, will sync' : store.busy ? App.standalone ? 'Saved on this device. Copying online…' : 'Saved on this device, syncing…' : 'Saved online') : 'Saved on this device';
  s.textContent = t; s.title = t; s.classList.toggle('bad', w === 'memory' || !!store.problem);
};
store.on((type, d) => {
  if (type === 'status') status();
  if (type === 'list') drawBooks();
  if (type === 'words') prose.refreshWords();
  if (type === 'flush') for (const p of Object.values(panes)) if (p.rec?.id === d && p.stale) p.flush();
  if (type === 'changed') for (const p of Object.values(panes)) if (p.rec?.id === d) { const r = store.docs.get(d); if (r.html != null) { p.rec = r; p.reload(); } else store.load(d).then(n => { if (n && p.rec?.id === d) { p.rec = n; p.reload(); } }).catch(oops); }
  if (type === 'changed') { for (const p of Object.values(panes)) p.spots?.(); if (tool === 'places') drawTool(); }
  if (type === 'gone') for (const p of Object.values(panes)) if (p.rec?.id === d) { p.stale = false; p.close(); toast('That document was deleted on another device.'); }
  if (type === 'merged') toast(`Changes from your other device were added to ${d.title}.`);
  if (type === 'forked') { const c = store.docs.get(d.to); for (const p of Object.values(panes)) if (p.rec?.id === d.from) { p.rec = c; if (p.stale) c.html = App.docHTML(p.view.state.doc); p.title.value = c.title; panesSaved(); drawTabs(); } bothSides([[d.from, d.to]], 'The same chapter was changed on two devices.'); }
  if (type === 'list' && !opened) restore();
});
let opened = false;
const restore = async () => {
  const o = LS.get('open', {}), want = {l: store.docs.get(o.l), r: store.docs.get(o.r)}; if (!want.l && !want.r) return; opened = true;
  for (const s of ['l', 'r']) if (want[s] && !(panes[s].rec && store.docs.has(panes[s].rec.id))) await panes[s].open(want[s], {pair: false, focus: false});
};
addEventListener('keydown', e => {
  const m = mac ? e.metaKey : e.ctrlKey; if (!m) return; const k = e.key.toLowerCase();
  if (k === 'd' && !e.shiftKey) { e.preventDefault(); if (!e.repeat) addPlace(); }
  if (k === 'f') { e.preventDefault(); e.shiftKey ? openTool('search') : openFind(); }
  if (k === 's') { e.preventDefault(); for (const p of Object.values(panes)) p.flush(); if (active?.rec) store.retry(active.rec.id); toast('Saved.'); }
  if (k === 'o' && !e.shiftKey) { e.preventDefault(); library(active); }
});
const flushAll = () => { for (const p of Object.values(panes)) { p.flush(); p.keepPlace(); } };
addEventListener('pagehide', flushAll); document.addEventListener('visibilitychange', () => { if (document.hidden) flushAll(); });
addEventListener('online', status); addEventListener('offline', status);
window.claude?.hot?.snapshot?.(() => { flushAll(); return {}; });
{
  const sp = $('#split'), set = f => { f = Math.max(.2, Math.min(.8, f)); $('#panes').style.setProperty('--l', f + 'fr'); $('#panes').style.setProperty('--r', 1 - f + 'fr'); LS.set('split', f); wires(); };
  sp.addEventListener('pointerdown', e => { sp.setPointerCapture(e.pointerId); const mv = e => { const r = $('#panes').getBoundingClientRect(); set((e.clientX - r.left) / r.width); }; sp.addEventListener('pointermove', mv); sp.addEventListener('pointerup', () => sp.removeEventListener('pointermove', mv), {once: true}); });
  sp.addEventListener('dblclick', () => set(.5)); sp.addEventListener('keydown', e => { const d = {ArrowLeft: -.03, ArrowRight: .03}[e.key]; if (d) { e.preventDefault(); set(LS.get('split', .5) + d); } }); set(LS.get('split', .5));
}
(async () => {
  buildBar(); buildFind(); panes.l = new Pane('l'); panes.r = new Pane('r'); new ResizeObserver(() => { wires(); hideBubble(); }).observe($('#panes')); document.fonts?.addEventListener?.('loadingdone', wires);
  panes.l.activate(); drawTabs(); setView({}); await store.init(); status(); await restore(); drawBar();
  if (innerWidth > 1100 && view0.tool) openTool(view0.tool); setUpDictation(); prose.load(); drawBooks();
  if (!panes.r.rec && !opened) { const r = store.create(); r.dirty = false; await panes.r.open(r, {pair: false, focus: false}); store.docs.delete(r.id); }   // saved once something is typed
})().catch(oops);
App.panes = panes; App.toolsFor = {marksIn, chapters};
}
