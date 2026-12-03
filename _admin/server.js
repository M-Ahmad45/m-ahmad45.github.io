// Local admin panel. Only listens on this machine: http://localhost:4545/_admin/
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const site = require('./build');
const { render } = require('./markdown');

const PORT = Number(process.env.PORT) || 4545;
const { ROOT, CONTENT } = site;
const DRAFTS = path.join(ROOT, '_drafts');
const TRASH = path.join(ROOT, '_trash');
const MEDIA = path.join(ROOT, 'media');
const TOKEN = crypto.randomBytes(24).toString('hex');
const HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
const FIELDS = {
  posts: ['title', 'date', 'summary', 'tags'],
  projects: ['title', 'year', 'summary', 'made_with', 'link', 'repo', 'image'],
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const IMAGES = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

class Oops extends Error { constructor(status, message) { super(message); this.status = status; } }
const need = (ok, message, status = 400) => { if (!ok) throw new Oops(status, message); };

const slugify = s => String(s).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80).replace(/-+$/, '');
const okSlug = s => typeof s === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) && !/^(con|prn|aux|nul|com\d|lpt\d)$/.test(s);
const okKind = k => Object.hasOwn(FIELDS, k);
const fileFor = (kind, slug, draft) => path.join(draft ? DRAFTS : CONTENT, kind, `${slug}.md`);
const oneLine = v => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();

function git(args, timeout = 120000) {
  return new Promise(resolve => {
    execFile('git', args, { cwd: ROOT, timeout, windowsHide: true, maxBuffer: 4e6, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } },
      (err, stdout, stderr) => resolve({ ok: !err, out: stdout, err: (stderr || '').trim() || (err && err.message) || '' }));
  });
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0, tooBig = false;
    req.on('data', c => { size += c.length; if (size > limit) { tooBig = true; parts.length = 0; } else parts.push(c); });
    req.on('end', () => tooBig ? reject(new Oops(413, 'That is too big (15 MB max for images).')) : resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}
async function json(req) {
  const raw = await readBody(req, 4e6);
  try { return JSON.parse(raw.toString('utf8') || '{}'); } catch { throw new Oops(400, 'Bad request.'); }
}

function list(kind) {
  const all = [
    ...site.load(path.join(CONTENT, kind)).map(x => ({ ...x, draft: false })),
    ...site.load(path.join(DRAFTS, kind)).map(x => ({ ...x, draft: true })),
  ];
  return all.sort(kind === 'posts' ? site.byDate : site.byYear);
}

function toTrash(file) {
  fs.mkdirSync(TRASH, { recursive: true });
  fs.renameSync(file, path.join(TRASH, `${Date.now()}-${path.basename(file)}`));
}

function placeholders() {
  const found = [];
  const check = (label, text) => { if (/\[placeholder/i.test(text)) found.push(label); };
  check('Site details', fs.readFileSync(path.join(CONTENT, 'site.json'), 'utf8'));
  check('About page', fs.readFileSync(path.join(CONTENT, 'about.md'), 'utf8'));
  for (const k of Object.keys(FIELDS)) for (const x of site.load(path.join(CONTENT, k))) check(`${k}/${x.slug}`, JSON.stringify(x));
  return found;
}

async function gitState() {
  const [st, branch, up] = await Promise.all([
    git(['status', '--porcelain', '-z', '--untracked-files=all']),
    git(['rev-parse', '--abbrev-ref', 'HEAD']),
    git(['rev-list', '--count', '@{u}..HEAD']),
  ]);
  need(st.ok, `Git isn't working here: ${st.err}`, 500);
  const files = [], parts = st.out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    const code = parts[i].slice(0, 2);
    files.push({ code: code.trim(), file: parts[i].slice(3) });
    if (code[0] === 'R' || code[0] === 'C') i++;
  }
  return { files, branch: branch.out.trim(), ahead: up.ok ? Number(up.out.trim()) : 0, placeholders: placeholders() };
}

let publishing = false;
async function publish({ message }) {
  need(!publishing, 'Already publishing, hang on.', 409);
  publishing = true;
  try {
    site.build();
    const before = await gitState();
    need(before.files.length || before.ahead, 'Nothing new to publish.');
    if (before.files.length) {
      const msg = oneLine(message);
      need(msg, 'Write a short message first.');
      const add = await git(['add', '-A']);
      need(add.ok, `Couldn't stage files: ${add.err}`, 500);
      const commit = await git(['commit', '-m', msg]);
      need(commit.ok, `Commit failed: ${commit.err || commit.out}`, 500);
    }
    const push = await git(['push', 'origin', 'HEAD'], 180000);
    if (!push.ok) {
      const behind = /fetch first|non-fast-forward|rejected/.test(push.err);
      throw new Oops(502, `Committed on your machine, but the push failed. ${behind ? 'GitHub may have changes you don\'t have. Run "git pull --rebase" in the repo, then push again.' : 'Fix the problem below and press the button again.'}\n\n${push.err}`);
    }
    return { ok: true, message: `Pushed to ${before.branch}. GitHub usually takes a minute or so to update the site.` };
  } finally { publishing = false; }
}

const rebuild = () => { try { return site.build(); } catch (e) { throw new Oops(500, `Saved, but the pages couldn't be rebuilt: ${e.message}`); } };

async function api(req, url) {
  const [, , , name, kind, slug] = url.pathname.split('/');
  switch (`${req.method} ${name}`) {
    case 'GET state': return { posts: list('posts'), projects: list('projects'), site: site.loadSite(), about: fs.readFileSync(path.join(CONTENT, 'about.md'), 'utf8') };
    case 'GET git': return gitState();
    case 'POST publish': return publish(await json(req));
    case 'POST preview': return { html: render((await json(req)).body) };
    case 'POST build': return rebuild();
    case 'POST item': {
      need(okKind(kind), 'Unknown type.', 404);
      const d = await json(req);
      const title = oneLine(d.title);
      need(title, 'It needs a title.');
      const to = slugify(d.slug || title);
      need(okSlug(to), 'Type a web address using letters or numbers.');
      if (kind === 'posts') need(/^\d{4}-\d{2}-\d{2}$/.test(d.date) && !isNaN(new Date(d.date + 'T12:00:00Z')), 'Pick a date.');
      else need(/^\d{4}$/.test(oneLine(d.year)), 'Year should be four digits.');
      for (const f of ['link', 'repo']) need(!oneLine(d[f]) || /^(https?:\/\/|\/)/.test(oneLine(d[f])), 'Links should start with https:// or /.');
      let old = null;
      if (d.was) {
        need(okSlug(d.was.slug), 'Bad original address.');
        old = fileFor(kind, d.was.slug, d.was.draft);
        need(fs.existsSync(old), 'The original file is gone. Reload the page.', 409);
      }
      for (const draft of [true, false]) {
        const f = fileFor(kind, to, draft);
        need(f === old || !fs.existsSync(f), `Something already uses the address "${to}".`, 409);
      }
      const target = fileFor(kind, to, !!d.draft);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      const head = FIELDS[kind].map(f => `${f}: ${oneLine(d[f])}`.trimEnd()).join('\n');
      fs.writeFileSync(target, `---\n${head}\n---\n${String(d.body || '').replace(/\r\n/g, '\n').trim()}\n`);
      if (old && old !== target) fs.unlinkSync(old);
      rebuild();
      return { slug: to, draft: !!d.draft };
    }
    case 'DELETE item': {
      need(okKind(kind) && okSlug(slug), 'Not found.', 404);
      const f = fileFor(kind, slug, url.searchParams.get('draft') === '1');
      need(fs.existsSync(f), 'Already gone.', 404);
      toTrash(f); rebuild();
      return { ok: true };
    }
    case 'POST site': {
      const d = await json(req);
      need(oneLine(d.name), 'The site needs a name.');
      const links = String(d.links || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
        const m = l.match(/^(.*?)\s+((?:https?:\/\/|mailto:|\/)\S+)$/);
        need(m && m[1], `This link line doesn't look right: ${l}`);
        return { label: m[1], url: m[2] };
      });
      const next = { ...site.loadSite(), name: oneLine(d.name), description: oneLine(d.description), intro: String(d.intro || '').replace(/\r\n/g, '\n').trim(), links };
      fs.writeFileSync(path.join(CONTENT, 'site.json'), JSON.stringify(next, null, 2) + '\n');
      fs.writeFileSync(path.join(CONTENT, 'about.md'), String(d.about || '').replace(/\r\n/g, '\n').trim() + '\n');
      rebuild();
      return { ok: true };
    }
    case 'POST upload': {
      const orig = url.searchParams.get('name') || 'image.png';
      const ext = path.extname(orig).toLowerCase();
      need(IMAGES.includes(ext), 'Only PNG, JPG, GIF and WebP images.');
      const data = await readBody(req, 15e6);
      need(data.length, 'That file is empty.');
      const base = slugify(path.basename(orig, path.extname(orig))) || 'image';
      fs.mkdirSync(MEDIA, { recursive: true });
      let file = base + ext;
      for (let n = 2; fs.existsSync(path.join(MEDIA, file)); n++) file = `${base}-${n}${ext}`;
      fs.writeFileSync(path.join(MEDIA, file), data);
      return { url: `/media/${file}` };
    }
  }
  throw new Oops(404, 'Not found.');
}

function sendFile(res, file, transform) {
  let data = fs.readFileSync(file);
  if (transform) data = transform(data.toString('utf8'));
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Frame-Options': 'SAMEORIGIN' });
  res.end(data);
}

const server = http.createServer(async (req, res) => {
  const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    // Other websites open in your browser must not be able to drive this server.
    if (!HOSTS.has(req.headers.host)) return reply(403, { error: 'Local only.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (url.pathname === '/_admin') { res.writeHead(302, { Location: '/_admin/' }); return res.end(); }
    if (url.pathname.startsWith('/_admin/api/')) {
      if (req.headers['x-admin-token'] !== TOKEN) return reply(403, { error: 'Reload the admin page. The server was restarted.' });
      return reply(200, await api(req, url));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(405, { error: 'Nope.' });
    if (url.pathname === '/_admin/') return sendFile(res, path.join(__dirname, 'ui', 'index.html'), s => s.replace('__TOKEN__', TOKEN));
    const ui = url.pathname.match(/^\/_admin\/(admin\.(?:js|css))$/);
    if (ui) return sendFile(res, path.join(__dirname, 'ui', ui[1]));
    const rel = decodeURIComponent(url.pathname);
    const bits = rel.split(/[\\/]/).filter(Boolean);
    let file = path.join(ROOT, ...bits);
    const allowed = !bits.some(b => /^[._]/.test(b) || b.includes(':')) && (file === ROOT || file.startsWith(ROOT + path.sep));
    if (allowed && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      if (!rel.endsWith('/')) { res.writeHead(302, { Location: '/' + bits.map(encodeURIComponent).join('/') + '/' }); return res.end(); }
      file = path.join(file, 'index.html');
    }
    if (allowed && fs.existsSync(file)) return sendFile(res, file);
    res.writeHead(404, { 'Content-Type': TYPES['.html'] });
    res.end(fs.existsSync(path.join(ROOT, '404.html')) ? fs.readFileSync(path.join(ROOT, '404.html')) : 'Not found');
  } catch (e) {
    if (!(e instanceof Oops)) console.error(e);
    if (!res.headersSent) reply(e.status || 500, { error: e.message }); else res.end();
  }
});

const address = `http://localhost:${PORT}/_admin/`;
const open = () => { if (process.argv.includes('--open') && process.platform === 'win32') spawn('cmd', ['/c', 'start', '', address], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); };
server.on('error', e => {
  if (e.code === 'EADDRINUSE') { console.log(`Port ${PORT} is taken. The panel is probably already running: ${address}`); open(); } else console.error(e.message);
  process.exitCode = 1;
});
try { site.build(); } catch (e) { console.error(`Couldn't build the pages: ${e.message}`); }
server.listen(PORT, '127.0.0.1', () => { console.log(`Admin panel: ${address}\nSite preview: http://localhost:${PORT}/\nClose this window to stop it.`); open(); });
