// Small Markdown renderer: headings, lists, code, quotes, tables, images, links, raw HTML.
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(src) {
  const kept = [];
  const keep = html => `\u0000${kept.push(html) - 1}\u0000`;
  let s = src.replace(/\u0000/g, '');
  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, t, c) => keep(`<code>${esc(c.trim())}</code>`));
  s = s.replace(/\\([\\`*_{}\[\]()#+\-.!|<>])/g, (_, c) => keep(esc(c)));
  s = s.replace(/<(https?:\/\/[^\s>]+)>/g, (_, u) => keep(`<a href="${esc(u)}">${esc(u)}</a>`));
  s = s.replace(/<\/?[a-zA-Z][^<>]*>|<!--[\s\S]*?-->/g, t => keep(t));
  const url = '((?:[^\\s()]|\\([^\\s()]*\\))+)';
  s = s.replace(new RegExp(`!\\[([^\\]]*)\\]\\(${url}\\)`, 'g'), (_, a, u) => keep(`<img src="${esc(u)}" alt="${esc(a)}" loading="lazy">`));
  s = s.replace(new RegExp(`\\[([^\\]]+)\\]\\(${url}\\)`, 'g'), (_, t, u) => keep(`<a href="${esc(u)}">`) + t + keep('</a>'));
  s = esc(s);
  s = s.replace(/\*\*(\S(?:[\s\S]*?\S)?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(\S(?:[^*]*?\S)?)\*/g, '<em>$1</em>')
    .replace(/(^|[^\w])_(\S(?:[^_]*?\S)?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(\S(?:[\s\S]*?\S)?)~~/g, '<del>$1</del>')
    .replace(/ {2,}\n/g, '<br>\n');
  for (let prev; prev !== s;) { prev = s; s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]); }
  return s;
}

const FENCE = /^\s{0,3}(```+|~~~+)\s*([\w+#.-]*)\s*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const HR = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const DELIM = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const BLOCK_HTML = /^<\/?(address|article|aside|audio|blockquote|details|div|dl|figure|figcaption|footer|form|h[1-6]|header|hr|iframe|img|ol|p|picture|pre|script|section|style|summary|table|ul|video|!--)\b|^<!--/i;
const indentOf = l => l.match(/^\s*/)[0].length;
const cells = l => l.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));

function blocks(lines) {
  let out = '', i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m = line.match(FENCE);
    if (m) {
      const code = [], indent = indentOf(line); i++;
      while (i < lines.length && !lines[i].trim().match(new RegExp(`^${m[1][0]}{${m[1].length},}$`))) code.push(lines[i++].replace(new RegExp(`^\\s{0,${indent}}`), ''));
      i++;
      out += `<pre><code${m[2] ? ` class="language-${esc(m[2])}"` : ''}>${esc(code.join('\n'))}</code></pre>\n`;
      continue;
    }
    if ((m = line.match(/^(#{1,6})\s+(.*?)\s*#*$/))) { out += `<h${m[1].length}>${inline(m[2])}</h${m[1].length}>\n`; i++; continue; }
    if (HR.test(line)) { out += '<hr>\n'; i++; continue; }
    if (/^\s{0,3}>/.test(line)) {
      const q = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) q.push(lines[i++].replace(/^\s{0,3}> ?/, ''));
      out += `<blockquote>\n${blocks(q)}</blockquote>\n`; continue;
    }
    if (line.includes('|') && i + 1 < lines.length && lines[i + 1].includes('-') && lines[i + 1].includes('|') && DELIM.test(lines[i + 1])) {
      const head = cells(line); i += 2;
      out += `<div class="scroll"><table><thead><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>\n`;
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) out += `<tr>${cells(lines[i++]).map(c => `<td>${inline(c)}</td>`).join('')}</tr>\n`;
      out += '</tbody></table></div>\n'; continue;
    }
    if ((m = line.match(ITEM))) {
      const base = m[1].length, ordered = /\d/.test(m[2]), items = [];
      let loose = false;
      while (i < lines.length) {
        const n = lines[i].match(ITEM);
        if (!n || n[1].length > base + 1 || n[1].length < base || /\d/.test(n[2]) !== ordered) break;
        const item = [n[3]], pad = n[1].length + n[2].length + 1; i++;
        while (i < lines.length) {
          const l = lines[i];
          if (!l.trim()) {
            let k = i; while (k < lines.length && !lines[k].trim()) k++;
            if (k < lines.length && indentOf(lines[k]) >= Math.min(pad, base + 2)) { loose = true; item.push(''); i++; continue; }
            const next = k < lines.length && lines[k].match(ITEM);
            if (next && next[1].length === base && /\d/.test(next[2]) === ordered) loose = true;
            i = k; break;
          }
          if (indentOf(l) > base) { item.push(l.slice(Math.min(pad, indentOf(l)))); i++; continue; }
          if (ITEM.test(l) || FENCE.test(l) || /^#{1,6}\s|^\s{0,3}>/.test(l) || HR.test(l)) break;
          item.push(l); i++;
        }
        items.push(item);
      }
      const tag = ordered ? 'ol' : 'ul';
      const start = ordered && parseInt(m[2], 10) !== 1 ? ` start="${parseInt(m[2], 10)}"` : '';
      out += `<${tag}${start}>\n${items.map(it => {
        let h = blocks(it).trim();
        if (!loose) h = h.replace(/^<p>([\s\S]*?)<\/p>/, '$1');
        return `<li>${h}</li>`;
      }).join('\n')}\n</${tag}>\n`;
      continue;
    }
    if (BLOCK_HTML.test(line)) {
      while (i < lines.length && lines[i].trim()) out += lines[i++] + '\n';
      continue;
    }
    const p = [lines[i++].trimStart()];
    while (i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !/^#{1,6}\s|^\s{0,3}>/.test(lines[i]) && !HR.test(lines[i]) && !/^\s*([-*+]|1[.)])\s+/.test(lines[i])) p.push(lines[i++].trimStart());
    out += `<p>${inline(p.join('\n'))}</p>\n`;
  }
  return out;
}

module.exports = { esc, render: src => blocks(String(src || '').replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) };
