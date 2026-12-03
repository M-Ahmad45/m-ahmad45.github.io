const token = document.querySelector('meta[name=token]').content;
const main = document.getElementById('main');
const notice = document.getElementById('notice');
let state, dirty = false;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const $ = s => main.querySelector(s);

async function call(method, url, body, raw) {
  let res;
  try {
    res = await fetch('/_admin/api/' + url, { method, headers: { 'X-Admin-Token': token, ...(body && !raw && { 'Content-Type': 'application/json' }) }, body: raw ? body : body && JSON.stringify(body) });
  } catch { throw new Error("Can't reach the server. Is the start-admin window still open?"); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}
function say(text, bad) { notice.textContent = text || ''; notice.hidden = !text; notice.classList.toggle('bad', !!bad); if (text) scrollTo(0, 0); }
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { say(e.message, true); } };
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });

async function show(tab) {
  if (dirty && !confirm("You have changes that aren't saved. Leave anyway?")) return;
  dirty = false; say();
  document.querySelectorAll('#tabs button').forEach(b => b.dataset.tab === tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  state = await call('GET', 'state');
  if (tab === 'publish') return showPublish();
  if (tab === 'site') return showSite();
  showList(tab);
}
document.querySelectorAll('#tabs button').forEach(b => { b.onclick = guard(() => show(b.dataset.tab)); });

const one = kind => kind === 'posts' ? 'post' : 'project';
function showList(kind) {
  const items = state[kind];
  main.innerHTML = `<div class="bar"><h1>${kind === 'posts' ? 'Posts' : 'Projects'}</h1><button class="go push" id="new">New ${one(kind)}</button></div>
  ${items.length ? `<table>${items.map((x, i) => `<tr><td class="soft">${esc(x.date || x.year)}</td><td><button class="link" data-i="${i}">${esc(x.title)}</button></td><td class="soft">${x.draft ? 'Draft' : ''}</td></tr>`).join('')}</table>` : `<p class="soft">No ${kind} yet.</p>`}`;
  $('#new').onclick = () => edit(kind, null);
  main.querySelectorAll('[data-i]').forEach(b => { b.onclick = () => edit(kind, items[b.dataset.i]); });
}

const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function edit(kind, item) {
  say(); dirty = false;
  const was = item && { slug: item.slug, draft: item.draft };
  const v = item || { date: today(), year: today().slice(0, 4) };
  const f = (name, label, extra = '', cls = '') => `<label class="${cls}">${label}<input name="${name}" value="${esc(v[name])}" ${extra}></label>`;
  const slugField = f('slug', 'Web address', 'placeholder="made from the title"');
  const fields = kind === 'posts'
    ? f('title', 'Title', '', 'wide') + f('date', 'Date', 'type="date"') + slugField + f('tags', 'Tags, separated by commas') + f('summary', 'Summary for search results and RSS', '', 'wide')
    : f('title', 'Title', '', 'wide') + f('year', 'Year', 'inputmode="numeric"') + slugField + f('made_with', 'Made with, separated by commas') + f('summary', 'One-line summary', '', 'wide') + f('link', 'Link to it') + f('repo', 'Link to the source') + f('image', 'Main image, such as /media/photo.jpg');
  main.innerHTML = `<form id="form" novalidate><div class="bar"><button type="button" id="back">Back</button><h1>${item ? 'Edit' : 'New'} ${one(kind)}</h1>
  <span class="push"></span>${item ? '<button type="button" class="danger" id="del">Delete</button>' : ''}<button type="button" id="draft">Save as draft</button><button class="go">Save to site</button></div>
  <div class="fields">${fields}</div>
  <div class="bar"><button type="button" id="img">Add image</button>${kind === 'projects' ? '<button type="button" id="mainimg">Set main image</button>' : ''}<span class="soft">Markdown. You can also paste or drop an image in the text.</span><input type="file" id="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden></div>
  <div class="split"><textarea name="body" aria-label="Text">${'\n' + esc(v.body)}</textarea><iframe id="preview" title="Preview" sandbox="allow-same-origin"></iframe></div></form>`;
  const form = $('#form'), text = form.elements.body, frame = $('#preview'), file = $('#file');
  let timer, forMain = false, turn = 0;
  const draw = async () => {
    const mine = ++turn;
    const { html } = await call('POST', 'preview', { body: text.value });
    if (mine !== turn) return;
    frame.srcdoc = `<!DOCTYPE html><link rel="stylesheet" href="/assets/style.css"><body style="padding:20px;background:#fff"><h1>${esc(form.elements.title.value)}</h1><div class="prose">${html}</div>`;
  };
  form.oninput = () => { dirty = true; clearTimeout(timer); timer = setTimeout(guard(draw), 250); };
  guard(draw)();
  const upload = async f => {
    const { url } = await call('POST', 'upload?name=' + encodeURIComponent(f.name || 'image.png'), f, true);
    dirty = true;
    if (forMain) form.elements.image.value = url;
    else text.setRangeText(`![describe the image](${url})`, text.selectionStart, text.selectionEnd, 'end');
    say('Image added.'); guard(draw)();
  };
  $('#img').onclick = () => { forMain = false; file.click(); };
  if ($('#mainimg')) $('#mainimg').onclick = () => { forMain = true; file.click(); };
  file.onchange = guard(async () => { if (file.files[0]) await upload(file.files[0]); file.value = ''; });
  const fromList = guard(async (e, files) => {
    const f = [...files].find(x => x.type.startsWith('image/'));
    if (f) { e.preventDefault(); forMain = false; await upload(f); }
  });
  text.onpaste = e => fromList(e, e.clipboardData.files);
  text.ondragover = e => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); };
  text.ondrop = e => fromList(e, e.dataTransfer.files);
  $('#back').onclick = guard(() => show(kind));
  const save = guard(async draft => {
    const r = await call('POST', 'item/' + kind, { ...Object.fromEntries(new FormData(form)), was, draft });
    dirty = false; clearTimeout(timer);
    state = await call('GET', 'state');
    edit(kind, state[kind].find(x => x.slug === r.slug && x.draft === r.draft));
    say(draft ? 'Draft saved. It stays on your machine.' : `Saved and pages rebuilt. See it at ${location.origin}/${kind === 'posts' ? 'blog' : 'projects'}/${r.slug}/ and use Publish to put it online.`);
  });
  form.onsubmit = e => { e.preventDefault(); save(false); };
  $('#draft').onclick = () => {
    if (was && !was.draft && !confirm('This takes it off the site the next time you publish. Make it a draft?')) return;
    save(true);
  };
  if ($('#del')) $('#del').onclick = guard(async () => {
    if (!confirm(`Delete "${item.title}"? The file moves to the _trash folder.`)) return;
    await call('DELETE', `item/${kind}/${was.slug}?draft=${was.draft ? 1 : 0}`);
    dirty = false; await show(kind); say('Moved to _trash.');
  });
}

function showSite() {
  const s = state.site;
  main.innerHTML = `<form id="form"><div class="bar"><h1>Site &amp; About</h1><button class="go push">Save</button></div><div class="fields">
  <label>Name<input name="name" value="${esc(s.name)}"></label>
  <label>Description for search results<input name="description" value="${esc(s.description)}"></label>
  <label class="wide">Front page intro (Markdown)<textarea name="intro" rows="5">${esc(s.intro)}</textarea></label>
  <label class="wide">Footer links, one per line: label, then address<textarea name="links" rows="4">${esc((s.links || []).map(l => `${l.label} ${l.url}`).join('\n'))}</textarea></label>
  <label class="wide">About page (Markdown)<textarea name="about" rows="14">${esc(state.about)}</textarea></label></div></form>`;
  const form = $('#form');
  form.oninput = () => { dirty = true; };
  form.onsubmit = guard(async e => {
    e.preventDefault();
    await call('POST', 'site', Object.fromEntries(new FormData(form)));
    dirty = false; say('Saved and pages rebuilt.');
  });
}

const word = { '??': 'new', M: 'changed', D: 'deleted', A: 'new', R: 'renamed' };
async function showPublish() {
  await call('POST', 'build');
  const g = await call('GET', 'git');
  main.innerHTML = `<div class="bar"><h1>Publish</h1><button id="again" class="push">Refresh</button></div>
  ${g.placeholders.length ? `<p class="warn">Placeholder text is still in: ${g.placeholders.map(esc).join(', ')}.</p>` : ''}
  ${g.files.length ? `<h2>${g.files.length} changed ${g.files.length === 1 ? 'file' : 'files'}</h2><pre class="files">${g.files.map(f => `${(word[f.code] || f.code).padEnd(9)}${esc(f.file)}`).join('\n')}</pre>
  <p><label>What changed?<input id="msg" placeholder="Add post about..."></label></p>` : ''}
  ${g.ahead ? `<p>${g.ahead} ${g.ahead === 1 ? 'commit is' : 'commits are'} waiting to be pushed.</p>` : ''}
  ${g.files.length || g.ahead ? `<button class="go" id="push">${g.files.length ? 'Commit and push' : 'Push'}</button> <span class="soft">Goes to ${esc(g.branch)} on GitHub.</span>` : '<p>Nothing new. The site matches what you last pushed.</p>'}`;
  $('#again').onclick = guard(() => show('publish'));
  const push = $('#push');
  if (push) push.onclick = guard(async () => {
    if (g.placeholders.length && !confirm('There is still placeholder text on the site. Publish anyway?')) return;
    const typed = $('#msg') ? $('#msg').value : '';
    push.disabled = true; push.textContent = 'Working...'; say();
    let result, failed;
    try { result = await call('POST', 'publish', { message: typed }); } catch (e) { failed = e; }
    await showPublish();
    if (failed) { if ($('#msg')) $('#msg').value = typed; throw failed; }
    say(result.message);
  });
}
guard(() => show('posts'))();
