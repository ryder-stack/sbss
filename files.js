// Reading and writing files: EPUB, Word, Markdown, HTML, plain text, and full backups.
{
const {esc, schema} = App;
const loaded = {};
const GLOBAL = {jszip: 'JSZip', mammoth: 'mammoth', marked: 'Marked', docx: 'docx'};
const lib = f => window[GLOBAL[f]] ? Promise.resolve() : loaded[f] ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/' + f + '.js'; s.onload = ok; s.onerror = () => { delete loaded[f]; no(new Error('Couldn’t load the file converter. Check your connection and try again.')); }; document.head.append(s); });
const BREAK = /^\s*(?:(?:\*\s*){3,}|⁂|(?:⁎\s*){3,})$/;

// Scene breaks arrive as paragraphs of asterisks; make them real breaks.
const tidy = root => {
  root.querySelectorAll('script,style,img,svg,head,template').forEach(e => e.remove());
  root.querySelectorAll('p,div').forEach(e => { if (e.textContent.length < 20 && BREAK.test(e.textContent)) e.replaceWith(e.ownerDocument.createElementNS('http://www.w3.org/1999/xhtml', 'hr')); });
  return root;
};
const doneDoc = el => App.fromDOM(tidy(el));
const base = n => n.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim() || 'Untitled document';
const byTag = (d, n) => [...d.getElementsByTagNameNS('*', n)];

async function readEpub(file) {
  await lib('jszip');
  const zip = await JSZip.loadAsync(file), xml = async p => {
    const f = zip.file(p) || zip.file(decodeURIComponent(p)); if (!f) return null;
    const t = await f.async('string'); let d = new DOMParser().parseFromString(t, /\.(opf|xml|ncx)$/.test(p) ? 'application/xml' : 'application/xhtml+xml');
    if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(t, 'text/html');
    return d;
  };
  const box = await xml('META-INF/container.xml'), opfPath = box && byTag(box, 'rootfile')[0]?.getAttribute('full-path');
  const opf = opfPath && await xml(opfPath); if (!opf) throw new Error('This EPUB is damaged or copy-protected.');
  const dir = opfPath.includes('/') ? opfPath.replace(/[^/]*$/, '') : '';
  const meta = n => byTag(opf, n)[0]?.textContent.trim() || '';
  const items = Object.fromEntries(byTag(opf, 'item').map(i => [i.getAttribute('id'), i]));
  const body = document.implementation.createHTMLDocument('').body, info = {title: meta('title').replace(/\uFFFD+/g, '—') || base(file.name), author: meta('creator'), rights: meta('rights')};
  for (const ref of byTag(opf, 'itemref')) {
    const it = items[ref.getAttribute('idref')]; if (!it || /\bnav\b/.test(it.getAttribute('properties') || '')) continue;
    const d = await xml(new URL(it.getAttribute('href'), 'http://x/' + dir).pathname.slice(1)); if (!d) continue;
    const b = byTag(d, 'body')[0]; if (!b) continue;
    if (b.querySelector('.titlepage')) b.querySelectorAll('.author,.rights,.date').forEach(e => e.remove());
    b.querySelectorAll('h1.title').forEach(e => { e.textContent = e.textContent.replace(/\uFFFD+/g, '—'); });
    const w = body.ownerDocument.createElement('div'); w.append(...[...b.childNodes].map(n => body.ownerDocument.importNode(n, true))); body.append(w);
  }
  return {...info, doc: doneDoc(body)};
}
async function readDocx(file) {
  await lib('mammoth');
  const r = await mammoth.convertToHtml({arrayBuffer: await file.arrayBuffer()}, {styleMap: ["p[style-name='Title'] => h1.title:fresh", "p[style-name='Subtitle'] => p:fresh", "u => u", "strike => s"], convertImage: mammoth.images.imgElement(async () => ({src: ''}))});
  return {title: base(file.name), doc: doneDoc(new DOMParser().parseFromString(r.value, 'text/html').body)};
}
async function readMd(file) {
  await lib('marked');
  const t = (await file.text()).replace(/^\uFEFF?---\n[\s\S]*?\n---\n/, '');
  return {title: base(file.name), doc: doneDoc(new DOMParser().parseFromString(Marked.marked.parse(t), 'text/html').body)};
}
async function readTxt(file) {
  const t = (await file.text()).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), blank = /\n[ \t]*\n/.test(t);
  const ps = t.split(blank ? /\n(?:[ \t]*\n)+/ : /\n/).map(p => p.replace(/^\n+|\s+$/g, '')).filter((p, i, a) => p || !blank);
  const nodes = ps.map(p => BREAK.test(p) ? schema.node('hr') : schema.node('paragraph', null, p.split('\n').flatMap((l, i) => [i ? schema.node('hard_break') : null, l ? schema.text(l) : null].filter(Boolean))));
  return {title: base(file.name), doc: schema.node('doc', null, nodes.length ? nodes : [schema.node('paragraph')])};
}
async function readHtml(file) {
  const d = new DOMParser().parseFromString(await file.text(), 'text/html');
  return {title: d.title || base(file.name), doc: doneDoc(d.body)};
}
App.ACCEPT = '.epub,.docx,.md,.markdown,.txt,.html,.htm,.json';
App.readFile = async file => {
  const x = file.name.split('.').pop().toLowerCase();
  if (x === 'epub') return readEpub(file);
  if (x === 'docx') return readDocx(file);
  if (x === 'md' || x === 'markdown') return readMd(file);
  if (x === 'html' || x === 'htm') return readHtml(file);
  if (x === 'txt' || x === 'text') return readTxt(file);
  if (x === 'json') { let b; try { b = JSON.parse(await file.text()); } catch {} if (b?.app !== 'side-by-side-writer' || !Array.isArray(b.docs)) throw new Error('That .json file isn’t a hard save from this app.'); if (Array.isArray(b.words)) App.store.addWords(b.words); if (b.setup) App.store.useSetup(b.setup); return {backup: b.docs}; }
  throw new Error(x === 'pdf' ? 'PDFs can’t be opened here. Upload the EPUB or Word version instead.' : x === 'doc' ? 'Old .doc files can’t be opened. Save it as .docx first.' : `.${x} files can’t be opened here. Use EPUB, Word (.docx), Markdown, HTML or plain text.`);
};

/* ---------- writing ---------- */
const mdText = n => {
  let s = '';
  n.forEach(c => {
    if (!c.isText) { s += '\\\n'; return; }
    const [, a, t, b] = c.text.match(/^(\s*)([\s\S]*?)(\s*)$/); if (!t) { s += c.text; return; }
    let x = t.replace(/([\\*_`\[\]])/g, '\\$1').replace(/</g, '&lt;');
    const m = Object.fromEntries(c.marks.map(k => [k.type.name, k]));
    if (m.strike) x = `~~${x}~~`; if (m.em) x = `*${x}*`; if (m.strong) x = `**${x}**`; if (m.underline) x = `<u>${x}</u>`;
    if (m.link) x = `[${x}](${m.link.attrs.href})`;
    s += a + x + b;
  });
  return s;
};
const md = (n, ctx = '') => {
  const each = f => { const o = []; n.forEach((c, _, i) => o.push(f(c, i))); return o; };
  switch (n.type.name) {
    case 'doc': return each(c => md(c)).join('\n\n') + '\n';
    case 'paragraph': return mdText(n).replace(/^(\s*)(#{1,6}\s|[-+>]\s|\d+\.\s)/, '$1\\$2');
    case 'heading': return '#'.repeat(n.attrs.level || 1) + ' ' + mdText(n);
    case 'hr': return '* * *';
    case 'blockquote': return each(c => md(c)).join('\n\n').replace(/^/gm, '> ');
    case 'bullet_list': return each(c => '- ' + md(c).replace(/\n/g, '\n  ')).join('\n');
    case 'ordered_list': return each((c, i) => { const k = n.attrs.order + i + '. '; return k + md(c).replace(/\n/g, '\n' + ' '.repeat(k.length)); }).join('\n');
    case 'list_item': return each(c => md(c)).join('\n');
  }
  return '';
};
const txt = n => {
  const o = [];
  n.forEach((c, _, i) => {
    if (c.isTextblock) o.push(c.textBetween(0, c.content.size, '', '\n'));
    else if (c.type.name === 'hr') o.push('* * *');
    else if (/_list$/.test(c.type.name)) { const l = []; c.forEach((li, _, k) => l.push((c.type.name === 'bullet_list' ? '• ' : c.attrs.order + k + '. ') + txt(li).replace(/\n+/g, '\n   '))); o.push(l.join('\n')); }
    else o.push(txt(c));
  });
  return o.join('\n\n');
};

// The Kindle recipe used for the published builds: indented paragraphs, centred headings, no fonts or colours.
const BOOKCSS = `body{margin:0;padding:0}
p{margin:0;text-indent:1.5em;line-height:1.3;text-align:justify}
h1,h2,h3,h4,h5,h6{text-align:center;font-weight:normal;page-break-after:avoid;text-indent:0}
h1{font-size:1.6em;margin:30% 0 1em 0;page-break-before:always;letter-spacing:.05em}
h2{font-size:1.35em;margin:15% 0 1.2em 0;page-break-before:always}
h3{font-size:1.15em;margin:2em 0 1.5em 0;page-break-before:always}
h1+p,h2+p,h3+p,div.break+p{text-indent:0}
div.break{margin:1em 0}div.break p{text-align:center;text-indent:0}
blockquote{margin:1em 1.5em}li p{text-indent:0}
.titlepage{text-align:center}h1.title{margin-top:35%;page-break-before:avoid}
.titlepage p{text-align:center;text-indent:0;margin-top:2em}
nav ol{list-style-type:none;padding:0;margin-left:1em}`;
async function epub(doc, m) {
  await lib('jszip');
  const secs = []; let cur = null, first = true;
  doc.forEach(n => {
    const h = n.type.name === 'heading', l = h ? n.attrs.level : 9, t = h ? n.textContent.trim() : '';
    if (h && l === 0 && first && !secs.length) return;          // the book title goes on its own page
    if (h && l <= 3) secs.push(cur = {t: t || 'Untitled', l: l || 1, nodes: []});
    if (!cur) { if (!n.textContent.trim() && n.type.name === 'paragraph') return; secs.push(cur = {t: m.title, l: 1, nodes: [], bare: true}); }
    cur.nodes.push(n); first = false;
  });
  if (!secs.length) secs.push({t: m.title, l: 1, nodes: [schema.node('paragraph')], bare: true});
  const o = {hr: '<div class="break"><p>* * *</p></div>'}, page = (title, b, type = 'bodymatter') => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en-GB" xml:lang="en-GB">
<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head>
<body epub:type="${type}">${b}</body>
</html>`;
  const name = i => 'text/ch' + String(i + 1).padStart(3, '0') + '.xhtml', id = 'urn:uuid:' + (crypto.randomUUID?.() || App.uid());
  // Nested contents: a lower heading always sits under the nearest higher one.
  const tree = [], path = [{l: -1, k: tree}];
  secs.forEach((s, i) => { while (path.at(-1).l >= s.l) path.pop(); const e = {s, i, l: s.l, k: []}; path.at(-1).k.push(e); path.push(e); });
  const ol = k => `<ol>${k.map(e => `<li><a href="${name(e.i)}">${esc(e.s.t)}</a>${e.k.length ? ol(e.k) : ''}</li>`).join('')}</ol>`;
  let n = 0; const pts = k => k.map(e => `<navPoint id="n${++n}" playOrder="${e.i + 2}"><navLabel><text>${esc(e.s.t)}</text></navLabel><content src="${name(e.i)}"/>${pts(e.k)}</navPoint>`).join('');
  const depth = k => k.length ? 1 + Math.max(...k.map(e => depth(e.k))) : 0;
  const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', {compression: 'STORE'});
  z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  z.file('EPUB/style.css', BOOKCSS);
  z.file('EPUB/text/title.xhtml', page(m.title, `<section class="titlepage" epub:type="titlepage"><h1 class="title">${esc(m.title)}</h1>${m.author ? `<p class="author">${esc(m.author)}</p>` : ''}${m.rights ? `<p class="rights">${esc(m.rights)}</p>` : ''}</section>`, 'frontmatter'));
  secs.forEach((s, i) => z.file('EPUB/' + name(i), page(s.t, `<section>${s.nodes.map(x => App.block(x, o)).join('\n')}</section>`)));
  z.file('EPUB/nav.xhtml', page('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1>${ol(tree)}</nav>`, 'frontmatter').replace('../style.css', 'style.css'));
  z.file('EPUB/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?><ncx version="2005-1" xmlns="http://www.daisy.org/z3986/2005/ncx/"><head><meta name="dtb:uid" content="${id}"/><meta name="dtb:depth" content="${depth(tree)}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${esc(m.title)}</text></docTitle><navMap><navPoint id="n0" playOrder="1"><navLabel><text>${esc(m.title)}</text></navLabel><content src="text/title.xhtml"/></navPoint>${pts(tree)}</navMap></ncx>`);
  z.file('EPUB/content.opf', `<?xml version="1.0" encoding="UTF-8"?>
<package version="3.0" xmlns="http://www.idpf.org/2007/opf" unique-identifier="uid" xml:lang="en-GB"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">${id}</dc:identifier><dc:title>${esc(m.title)}</dc:title><dc:language>en-GB</dc:language>${m.author ? `<dc:creator>${esc(m.author)}</dc:creator>` : ''}${m.rights ? `<dc:rights>${esc(m.rights)}</dc:rights>` : ''}<meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta></metadata>
<manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/><item id="title" href="text/title.xhtml" media-type="application/xhtml+xml"/>${secs.map((s, i) => `<item id="c${i}" href="${name(i)}" media-type="application/xhtml+xml"/>`).join('')}</manifest>
<spine toc="ncx"><itemref idref="title"/><itemref idref="nav"/>${secs.map((s, i) => `<itemref idref="c${i}"/>`).join('')}</spine></package>`);
  return z.generateAsync({type: 'blob', compression: 'DEFLATE', mimeType: 'application/epub+zip'});
}

const cv = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
const hex = c => { cv.fillStyle = '#000'; cv.fillStyle = c; const m = /^#(\w{6})/.exec(cv.fillStyle); if (m) return m[1]; const r = cv.fillStyle.match(/\d+/g) || [0, 0, 0]; return r.slice(0, 3).map(x => (+x).toString(16).padStart(2, '0')).join(''); };
async function word(doc, m) {
  await lib('docx');
  const D = docx, out = [], H = D.HeadingLevel, lists = [];
  const AL = {left: undefined, center: D.AlignmentType.CENTER, right: D.AlignmentType.RIGHT, justify: D.AlignmentType.JUSTIFIED};
  const runs = n => {
    const o = [];
    n.forEach(c => {
      const k = Object.fromEntries(c.marks.map(x => [x.type.name, x.attrs]));
      const p = {bold: !!k.strong || undefined, italics: !!k.em || undefined, underline: k.underline ? {} : undefined, strike: !!k.strike || undefined, superScript: !!k.sup || undefined, subScript: !!k.sub || undefined,
        color: k.color && hex(k.color.v), shading: k.bg && {type: D.ShadingType.CLEAR, color: 'auto', fill: hex(k.bg.v)}, font: k.font?.v, size: k.size && k.size.v * 2};
      const r = c.isText ? c.text.split('\t').flatMap((t, i) => [i ? new D.TextRun({...p, children: [new D.Tab()]}) : null, t ? new D.TextRun({...p, text: t}) : null]).filter(Boolean) : [new D.TextRun({...p, break: 1})];
      if (k.link && c.isText) o.push(new D.ExternalHyperlink({link: k.link.href, children: r})); else o.push(...r);
    });
    return o;
  };
  const para = (n, x = {}) => new D.Paragraph({children: runs(n), alignment: AL[n.attrs.align], ...(n.attrs.indent ? {indent: {left: n.attrs.indent * 540}} : {}), ...(n.attrs.ls ? {spacing: {line: Math.round(n.attrs.ls * 240)}} : {}), ...x});
  const go = (n, q, li) => {
    const t = n.type.name;
    if (t === 'paragraph') out.push(para(n, li || (q ? {indent: {left: 720 * q, right: 720}} : {})));
    else if (t === 'heading') out.push(para(n, {heading: [H.TITLE, H.HEADING_1, H.HEADING_2, H.HEADING_3, H.HEADING_4, H.HEADING_5, H.HEADING_6][n.attrs.level]}));
    else if (t === 'hr') out.push(new D.Paragraph({alignment: AL.center, spacing: {before: 240, after: 240}, children: [new D.TextRun('* * *')]}));
    else if (t === 'blockquote') n.forEach(c => go(c, q + 1));
    else if (/_list$/.test(t)) {
      const level = li ? li.level + 1 : 0; let ref;
      if (t === 'ordered_list') { ref = 'ol' + lists.length; lists.push({reference: ref, levels: [0, 1, 2, 3, 4, 5, 6, 7, 8].map(l => ({level: l, format: [D.LevelFormat.DECIMAL, D.LevelFormat.LOWER_LETTER, D.LevelFormat.LOWER_ROMAN][l % 3], text: `%${l + 1}.`, start: l === level ? n.attrs.order : 1, alignment: D.AlignmentType.LEFT, style: {paragraph: {indent: {left: 720 * (l + 1), hanging: 360}}}}))}); }
      const lv = Math.min(8, level);
      n.forEach(item => item.forEach((c, _, i) => go(c, 0, {level, ...(i || c.type.name !== 'paragraph' ? {indent: {left: 720 * (lv + 1)}} : ref ? {numbering: {reference: ref, level: lv}} : {bullet: {level: lv}})})));
    }
  };
  doc.forEach(n => go(n, 0));
  const hs = (size, before) => ({run: {size, bold: true, font: 'Georgia', color: '000000'}, paragraph: {spacing: {before, after: 160}, keepNext: true}});
  const d = new D.Document({title: m.title, creator: m.author || undefined, numbering: {config: lists},
    styles: {default: {document: {run: {font: 'Georgia', size: 24}, paragraph: {spacing: {line: 324, after: 160}}}, title: {run: {size: 52, font: 'Georgia'}, paragraph: {spacing: {after: 240}}}, heading1: hs(40, 480), heading2: hs(32, 400), heading3: hs(28, 320), heading4: hs(24, 280)}},
    sections: [{properties: {}, children: out}]});
  return D.Packer.toBlob(d);
}
const htmlFile = (doc, m) => { let b = ''; doc.forEach(n => { b += App.block(n, {hr: '<p class="break">* * *</p>'}) + '\n'; }); return `<!DOCTYPE html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(m.title)}</title>
<style>body{max-width:42em;margin:3em auto;padding:0 1em;font:12pt/1.6 Georgia,serif}.break{text-align:center}</style></head><body>
${b}</body></html>`; };

App.FORMATS = {docx: 'Word (.docx)', epub: 'EPUB e-book (.epub)', md: 'Markdown (.md)', html: 'Web page (.html)', txt: 'Plain text (.txt)'};
App.exportDoc = (fmt, doc, m) => ({docx: word, epub, md: async d => md(d), html: async (d, x) => htmlFile(d, x), txt: async d => txt(d) + '\n'})[fmt](doc, m);
App.saveFile = async (filename, data) => {
  if (window.claude?.use) {
    const d = await claude.use('downloads'); if (!d) throw new Error('Downloads aren’t available in this view. Open the app in a browser on claude.ai.');
    try { await d.save({filename, data}); return true; }
    catch (e) { if (e.code === 'declined') return false; throw new Error(e.code === 'host_unavailable' ? 'This app can’t save files. Open the page in a browser to download.' : 'The download didn’t go through. Try again.'); }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
};
}
