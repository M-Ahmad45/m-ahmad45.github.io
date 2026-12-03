// Turns _content/ into plain HTML pages.
const fs = require('fs');
const path = require('path');
const { esc, render } = require('./markdown');

const ROOT = path.resolve(__dirname, '..');
const CONTENT = path.join(ROOT, '_content');
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parse(text) {
  const m = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { body: text };
  const data = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) data[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return { ...data, body: m[2] };
}

function load(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.md'))
    .map(f => ({ slug: f.slice(0, -3), ...parse(fs.readFileSync(path.join(dir, f), 'utf8')) }));
}
const loadSite = () => JSON.parse(fs.readFileSync(path.join(CONTENT, 'site.json'), 'utf8'));
const byDate = (a, b) => (b.date || '').localeCompare(a.date || '') || a.slug.localeCompare(b.slug);
const byYear = (a, b) => (b.year || '').localeCompare(a.year || '') || a.title.localeCompare(b.title);
const dayMonth = d => { const [, m, day] = d.split('-'); return `${+day} ${MONTHS[m - 1]}`; };
const fullDate = d => `${dayMonth(d)} ${d.slice(0, 4)}`;

function page(site, { title, description, current, main }) {
  const tab = (href, label) => `<li><a href="${href}"${current === href ? ' aria-current="page"' : ''}>${label}</a></li>`;
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title ? `${title} - ${site.name}` : site.name)}</title>
<meta name="description" content="${esc(description || site.description)}">
<script src="/assets/theme.js"></script>
<link rel="stylesheet" href="/assets/style.css">
<link rel="alternate" type="application/rss+xml" title="${esc(site.name)}" href="/feed.xml">
</head>
<body>
<header class="top">
<nav class="wrap" aria-label="Main">
<a class="name" href="/">${esc(site.name)}</a>
<ul>${tab('/projects/', 'Projects')}${tab('/blog/', 'Blog')}${tab('/about/', 'About')}</ul>
<button id="theme" type="button" aria-label="Dark mode" hidden>
<svg class="moon" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1z"/></svg>
<svg class="sun" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="12" cy="12" r="4.4" fill="currentColor"/><path stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.5 1.5M17.2 17.2l1.5 1.5M5.3 18.7l1.5-1.5M17.2 6.8l1.5-1.5"/></svg>
</button>
</nav>
</header>
<main class="wrap">
${main}
</main>
<footer class="wrap">
${(site.links || []).map(l => `<a href="${esc(l.url)}">${esc(l.label)}</a>`).join('\n')}
<a href="/feed.xml">RSS</a>
</footer>
</body>
</html>
`;
}

const row = (side, body, cls = '') => `<section class="row${cls && ' ' + cls}">\n<div class="side">${side}</div>\n<div class="body">\n${body}\n</div>\n</section>`;

const postLines = posts => `<ul class="posts">
${posts.map(p => `<li><a href="/blog/${p.slug}/">${esc(p.title)}</a><span class="dots"></span><time datetime="${esc(p.date)}">${dayMonth(p.date)}</time></li>`).join('\n')}
</ul>`;

const projectLines = projects => projects.map(p => `<article class="project">
<h3><a href="/projects/${p.slug}/">${esc(p.title)}</a></h3>
${p.summary ? `<p>${esc(p.summary)}</p>` : ''}
${p.made_with ? `<p class="small">${esc(p.made_with)}</p>` : ''}
</article>`).join('\n');

function groupRows(items, key, draw) {
  const groups = new Map();
  for (const it of items) { const k = key(it); groups.set(k, [...(groups.get(k) || []), it]); }
  return [...groups].map(([k, list]) => row(`<h2>${esc(k)}</h2>`, draw(list))).join('\n');
}

function postMain(p) {
  return row(`<time datetime="${esc(p.date)}">${fullDate(p.date)}</time>${p.tags ? `<p>${esc(p.tags)}</p>` : ''}`,
    `<h1>${esc(p.title)}</h1>\n<div class="prose">\n${render(p.body)}</div>`, 'entry');
}
function projectMain(p) {
  const links = [p.link && `<a href="${esc(p.link)}">Open it</a>`, p.repo && `<a href="${esc(p.repo)}">Source</a>`].filter(Boolean);
  return row(`<span>${esc(p.year)}</span>${p.made_with ? `<p>${esc(p.made_with)}</p>` : ''}${links.length ? `<p>${links.join('<br>')}</p>` : ''}`,
    `<h1>${esc(p.title)}</h1>\n${p.image ? `<img class="lead" src="${esc(p.image)}" alt="${esc(p.title)}">\n` : ''}<div class="prose">\n${render(p.body)}</div>`, 'entry');
}

function build() {
  const site = loadSite();
  const posts = load(path.join(CONTENT, 'posts')).sort(byDate);
  const projects = load(path.join(CONTENT, 'projects')).sort(byYear);
  const about = fs.readFileSync(path.join(CONTENT, 'about.md'), 'utf8');

  // Render everything first so a bad file can't leave the site half wiped.
  const out = {};
  out['index.html'] = page(site, {
    main: [
      `<div class="row"><div class="side"></div><div class="body intro">\n${render(site.intro)}</div></div>`,
      projects.length && row('<h2>Projects</h2>', projectLines(projects.slice(0, 6)) + (projects.length > 6 ? '\n<p class="small"><a href="/projects/">All projects</a></p>' : '')),
      posts.length && row('<h2>Blog</h2>', postLines(posts.slice(0, 8)) + (posts.length > 8 ? '\n<p class="small"><a href="/blog/">All posts</a></p>' : '')),
    ].filter(Boolean).join('\n'),
  });
  out['blog/index.html'] = page(site, { title: 'Blog', current: '/blog/',
    main: row('', '<h1>Blog</h1>', 'plain') + '\n' + (posts.length ? groupRows(posts, p => p.date.slice(0, 4), postLines) : row('', '<p>Nothing here yet.</p>')) });
  out['projects/index.html'] = page(site, { title: 'Projects', current: '/projects/',
    main: row('', '<h1>Projects</h1>', 'plain') + '\n' + (projects.length ? groupRows(projects, p => p.year || '', projectLines) : row('', '<p>Nothing here yet.</p>')) });
  out['about/index.html'] = page(site, { title: 'About', current: '/about/', main: row('', `<h1>About</h1>\n<div class="prose">\n${render(about)}</div>`, 'plain') });
  out['404.html'] = page(site, { title: 'Not found', main: row('404', '<h1>No page here</h1>\n<p>The link is wrong or the page moved. <a href="/">Back to the front page</a>.</p>', 'entry') });
  for (const p of posts) out[`blog/${p.slug}/index.html`] = page(site, { title: p.title, description: p.summary, current: '/blog/', main: postMain(p) });
  for (const p of projects) out[`projects/${p.slug}/index.html`] = page(site, { title: p.title, description: p.summary, current: '/projects/', main: projectMain(p) });
  out['feed.xml'] = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>${esc(site.name)}</title><link>${esc(site.url)}/</link><description>${esc(site.description)}</description>
${posts.map(p => `<item><title>${esc(p.title)}</title><link>${esc(site.url)}/blog/${p.slug}/</link><guid>${esc(site.url)}/blog/${p.slug}/</guid><pubDate>${new Date(p.date + 'T12:00:00Z').toUTCString()}</pubDate><description>${esc(p.summary || '')}</description></item>`).join('\n')}
</channel></rss>
`;
  // These three folders are fully generated, so clear out pages for deleted entries.
  for (const d of ['blog', 'projects', 'about']) fs.rmSync(path.join(ROOT, d), { recursive: true, force: true });
  for (const [file, html] of Object.entries(out)) {
    const full = path.join(ROOT, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, html);
  }
  return { pages: Object.keys(out).length };
}

module.exports = { ROOT, CONTENT, parse, load, loadSite, build, page, postMain, projectMain, byDate, byYear };
if (require.main === module) console.log(`Built ${build().pages} files.`);
