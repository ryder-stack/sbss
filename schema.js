// Document model shared by the editor, the store and the importers/exporters.
window.App = window.App || {};
{
const ALIGN = ['left', 'center', 'right', 'justify'];
const safeCss = v => /^[#\w(),.%\s-]+$/.test(v || '') ? v.trim() : '';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const safeHref = h => /^(https?:|mailto:)/i.test((h || '').trim()) ? h.trim() : '';

const blockAttrs = {align: {default: 'left'}, indent: {default: 0}, ls: {default: 0}};
const readBlock = dom => {
  const a = dom.style?.textAlign || dom.getAttribute('align') || '';
  const ls = parseFloat(dom.getAttribute('data-ls')) || 0;
  return {align: ALIGN.includes(a) ? a : 'left', indent: Math.min(8, +dom.getAttribute('data-indent') || 0), ls: ls > 0 && ls <= 4 ? ls : 0};
};
const blockDom = a => {
  const o = {}, s = [];
  if (a.align !== 'left') s.push('text-align:' + a.align);
  if (a.indent) { o['data-indent'] = a.indent; s.push(`margin-left:${a.indent * 2.25}em`); }
  if (a.ls) { o['data-ls'] = a.ls; s.push('line-height:' + a.ls); }
  if (s.length) o.style = s.join(';');
  return o;
};
const toPt = v => {
  const n = parseFloat(v); if (!n) return 0;
  const pt = /px$/.test(v) ? n * .75 : /pt$/.test(v) ? n : 0;
  return pt >= 5 && pt <= 120 ? Math.round(pt * 2) / 2 : 0;
};
const plainInk = /^(#0{3,8}|black|rgb\(0,\s*0,\s*0\)|inherit|initial|unset|windowtext|currentcolor)$/i;
const plainBg = /^(transparent|white|#f{3,8}|rgb\(255,\s*255,\s*255\)|rgba\(\d+,\s*\d+,\s*\d+,\s*0\)|inherit|initial|unset|none)$/i;
const hue = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 6; };

const schema = new PM.Schema({
  nodes: {
    doc: {content: 'block+'},
    paragraph: {content: 'inline*', group: 'block', attrs: blockAttrs, parseDOM: [{tag: 'p', getAttrs: readBlock}], toDOM: n => ['p', blockDom(n.attrs), 0]},
    heading: {
      content: 'inline*', group: 'block', defining: true, attrs: {level: {default: 1}, ...blockAttrs},
      parseDOM: [{tag: 'h1.title', getAttrs: d => ({level: 0, ...readBlock(d)}), priority: 60},
        ...[1, 2, 3, 4, 5, 6].map(level => ({tag: 'h' + level, getAttrs: d => ({level, ...readBlock(d)})}))],
      toDOM: n => ['h' + (n.attrs.level || 1), {...blockDom(n.attrs), ...(n.attrs.level ? {} : {class: 'title'})}, 0]
    },
    blockquote: {content: 'block+', group: 'block', defining: true, parseDOM: [{tag: 'blockquote'}], toDOM: () => ['blockquote', 0]},
    bullet_list: {content: 'list_item+', group: 'block', parseDOM: [{tag: 'ul'}], toDOM: () => ['ul', 0]},
    ordered_list: {content: 'list_item+', group: 'block', attrs: {order: {default: 1}}, parseDOM: [{tag: 'ol', getAttrs: d => ({order: d.start || 1})}], toDOM: n => ['ol', n.attrs.order === 1 ? {} : {start: n.attrs.order}, 0]},
    list_item: {content: 'paragraph block*', defining: true, parseDOM: [{tag: 'li'}], toDOM: () => ['li', 0]},
    hr: {group: 'block', parseDOM: [{tag: 'hr'}], toDOM: () => ['hr']},
    text: {group: 'inline'},
    hard_break: {inline: true, group: 'inline', selectable: false, parseDOM: [{tag: 'br'}], toDOM: () => ['br']}
  },
  marks: {
    rw: {attrs: {id: {}}, inclusive: false, excludes: '',
      parseDOM: [{tag: 'span[data-rw]', getAttrs: d => ({id: d.getAttribute('data-rw')}), consuming: false}],
      toDOM: m => ['span', {'data-rw': m.attrs.id, class: 'rw c' + hue(m.attrs.id)}, 0]},
    note: {attrs: {id: {}}, inclusive: false, excludes: '',
      parseDOM: [{tag: 'span[data-note]', getAttrs: d => ({id: d.getAttribute('data-note')}), consuming: false}],
      toDOM: m => ['span', {'data-note': m.attrs.id, class: 'note'}, 0]},
    cut: {inclusive: false, parseDOM: [{tag: 'span[data-cut]', consuming: false}], toDOM: () => ['span', {'data-cut': '1', class: 'cut', title: 'Cut on purpose'}, 0]},
    link: {attrs: {href: {}}, inclusive: false,
      parseDOM: [{tag: 'a[href]', getAttrs: d => { const href = safeHref(d.getAttribute('href')); return href ? {href} : false; }}],
      toDOM: m => ['a', {href: m.attrs.href, rel: 'noopener', target: '_blank'}, 0]},
    em: {parseDOM: [{tag: 'i'}, {tag: 'em'}, {tag: 'cite'}, {style: 'font-style=italic'}], toDOM: () => ['em', 0]},
    strong: {parseDOM: [{tag: 'strong'}, {tag: 'b', getAttrs: d => d.style.fontWeight === 'normal' || d.style.fontWeight === '400' ? false : null},
      {style: 'font-weight', getAttrs: v => /^(bold(er)?|[6-9]\d{2})$/.test(v) && null}], toDOM: () => ['strong', 0]},
    underline: {parseDOM: [{tag: 'u'}, {style: 'text-decoration', getAttrs: v => /underline/.test(v) && null}, {style: 'text-decoration-line', getAttrs: v => /underline/.test(v) && null}], toDOM: () => ['u', 0]},
    strike: {parseDOM: [{tag: 's'}, {tag: 'del'}, {tag: 'strike'}, {style: 'text-decoration', getAttrs: v => /line-through/.test(v) && null}], toDOM: () => ['s', 0]},
    sup: {excludes: 'sub', parseDOM: [{tag: 'sup'}], toDOM: () => ['sup', 0]},
    sub: {excludes: 'sup', parseDOM: [{tag: 'sub'}], toDOM: () => ['sub', 0]},
    color: {attrs: {v: {}}, parseDOM: [{style: 'color', getAttrs: v => { v = safeCss(v); return v && !plainInk.test(v) ? {v} : false; }}], toDOM: m => ['span', {style: 'color:' + m.attrs.v}, 0]},
    bg: {attrs: {v: {}}, parseDOM: [{style: 'background-color', getAttrs: v => { v = safeCss(v); return v && !plainBg.test(v) ? {v} : false; }}], toDOM: m => ['span', {class: 'hl', style: 'background-color:' + m.attrs.v}, 0]},
    font: {attrs: {v: {}}, parseDOM: [{style: 'font-family', getAttrs: v => { v = v.split(',')[0].replace(/["']/g, '').trim(); return App.FONTS.includes(v) ? {v} : false; }}], toDOM: m => ['span', {style: `font-family:'${m.attrs.v}',serif`}, 0]},
    size: {attrs: {v: {}}, parseDOM: [{style: 'font-size', getAttrs: v => { const n = toPt(v); return n ? {v: n} : false; }}, {tag: 'span[data-pt]', getAttrs: d => ({v: +d.getAttribute('data-pt')}), priority: 60}],
      toDOM: m => ['span', {'data-pt': m.attrs.v, style: `font-size:calc(var(--z,1)*${m.attrs.v}pt)`}, 0]}
  }
});

// Node -> HTML string. ProseMirror nodes never change in place, so unchanged paragraphs come from the cache.
const TAG = {em: 'em', strong: 'strong', underline: 'u', strike: 's', sup: 'sup', sub: 'sub'};
const openMark = (m, o) => {
  const n = m.type.name, a = m.attrs;
  if (TAG[n]) return [`<${TAG[n]}>`, `</${TAG[n]}>`];
  if (n === 'rw') return o.links ? [`<span data-rw="${esc(a.id)}">`, '</span>'] : ['', ''];
  if (n === 'note') return o.links ? [`<span data-note="${esc(a.id)}">`, '</span>'] : ['', ''];
  if (n === 'cut') return o.links ? ['<span data-cut="1">', '</span>'] : ['', ''];
  if (n === 'link') return [`<a href="${esc(a.href)}">`, '</a>'];
  const css = n === 'color' ? 'color:' + a.v : n === 'bg' ? 'background-color:' + a.v : n === 'font' ? `font-family:'${a.v}',serif` : `font-size:${a.v}pt`;
  return [`<span style="${esc(css)}">`, '</span>'];
};
const inline = (node, o) => {
  let s = '';
  node.forEach(c => {
    let t = c.isText ? esc(c.text) : '<br/>';
    for (let i = c.marks.length - 1; i >= 0; i--) { const [a, b] = openMark(c.marks[i], o); t = a + t + b; }
    s += t;
  });
  return s;
};
const attrs = o => Object.entries(o).map(([k, v]) => ` ${k}="${esc(v)}"`).join('');
const block = (n, o) => {
  const kids = () => { let s = ''; n.forEach(c => { s += block(c, o); }); return s; };
  switch (n.type.name) {
    case 'paragraph': return `<p${attrs(blockDom(n.attrs))}>${inline(n, o)}</p>`;
    case 'heading': { const l = n.attrs.level || 1; return `<h${l}${n.attrs.level ? '' : ' class="title"'}${attrs(blockDom(n.attrs))}>${inline(n, o)}</h${l}>`; }
    case 'hr': return o.hr || '<hr/>';
    case 'bullet_list': return `<ul>${kids()}</ul>`;
    case 'ordered_list': return `<ol${n.attrs.order === 1 ? '' : ` start="${n.attrs.order}"`}>${kids()}</ol>`;
    case 'list_item': return `<li>${kids()}</li>`;
    case 'blockquote': return `<blockquote>${kids()}</blockquote>`;
  }
  return '';
};
const cache = new WeakMap(), STORE = {links: true};
const storeBlock = n => { let h = cache.get(n); if (h === undefined) cache.set(n, h = block(n, STORE)); return h; };

const fromHTML = html => PM.DOMParser.fromSchema(schema).parse(new DOMParser().parseFromString('<body>' + html, 'text/html').body, {preserveWhitespace: true});
const fromDOM = el => PM.DOMParser.fromSchema(schema).parse(el);
const emptyDoc = () => schema.node('doc', null, [schema.node('paragraph')]);

const wc = new WeakMap();
const words = doc => {
  let t = 0;
  doc.forEach(n => { let c = wc.get(n); if (c === undefined) { c = (n.textBetween(0, n.content.size, ' ', ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu) || []).length; wc.set(n, c); } t += c; });
  return t;
};

Object.assign(App, {
  FONTS: ['Georgia', 'Arial', 'Times New Roman', 'EB Garamond', 'Lora', 'Merriweather', 'Roboto', 'Courier Prime', 'Comic Neue'],
  SIZES: {p: 12, 0: 26, 1: 20, 2: 16, 3: 14, 4: 12, 5: 12, 6: 12},
  schema, esc, hue, safeHref, block, inline, storeBlock, fromHTML, fromDOM, emptyDoc, words,
  docHTML: d => { let s = ''; d.forEach(n => { s += storeBlock(n); }); return s; },
  uid: () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
});
}
