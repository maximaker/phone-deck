let token = localStorage.getItem('pdToken');
let cfg = null;
let live = { app: '', page: null };
let pinned = localStorage.getItem('pdPinned') || null; // null = follow the PC
let editing = false;
let edit = null; // { page, index } ; index -1 = new
let es = null;

const $ = s => document.querySelector(s);

async function api(path, body) {
  const r = await fetch(path, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-token': token || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/api/pair') { localStorage.removeItem('pdToken'); token = null; showPair(); }
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

// ---------- pairing ----------
function showPair() { if (es) es.close(); $('#deck').hidden = true; $('#pair').hidden = false; $('#pin').focus(); }
$('#pairForm').onsubmit = async e => {
  e.preventDefault();
  $('#pairErr').textContent = '';
  try {
    const { token: t } = await api('/api/pair', { pin: $('#pin').value });
    token = t; localStorage.setItem('pdToken', t);
    start();
  } catch (err) { $('#pairErr').textContent = err.message; }
};

// ---------- deck ----------
async function start() {
  $('#pair').hidden = true;
  try { cfg = await api('/api/config'); } catch { return; }
  $('#deck').hidden = false;
  render();
  if (es) es.close();
  es = new EventSource('/api/events?token=' + encodeURIComponent(token));
  es.onopen = () => $('#dot').classList.add('on');
  es.onerror = () => $('#dot').classList.remove('on');
  es.onmessage = async ev => {
    const prev = live.page;
    live = JSON.parse(ev.data);
    if (!editing) { try { cfg = await api('/api/config'); } catch {} }
    if (live.page !== prev || !editing) render();
    else renderStatus();
  };
}

function currentPage() {
  const id = pinned || live.page;
  return cfg.pages.find(p => p.id === id) || cfg.pages[0];
}
function renderStatus() {
  const pinnedPage = pinned && cfg.pages.find(p => p.id === pinned);
  $('#appName').textContent = pinnedPage ? `Pinned: ${pinnedPage.name}` : (live.app ? `In front: ${live.app}` : 'Connecting…');
}
function render() {
  renderStatus();
  const page = currentPage();
  const tabs = $('#tabs');
  tabs.innerHTML = '';
  const auto = document.createElement('button');
  auto.textContent = 'Auto';
  auto.className = pinned ? '' : 'on';
  auto.onclick = () => { pinned = null; localStorage.removeItem('pdPinned'); render(); };
  tabs.append(auto);
  for (const p of cfg.pages) {
    const b = document.createElement('button');
    b.textContent = p.name;
    if (pinned === p.id || (!pinned && page && page.id === p.id)) b.className = pinned ? 'on' : '';
    if (!pinned && page && page.id === p.id) b.style.borderColor = '#4b5058';
    b.onclick = () => { pinned = p.id; localStorage.setItem('pdPinned', p.id); render(); };
    tabs.append(b);
  }
  const grid = $('#grid');
  grid.className = editing ? 'editing' : '';
  grid.innerHTML = '';
  if (!page) return;
  page.buttons.forEach((btn, i) => {
    const t = document.createElement('button');
    t.className = 'tile ' + (btn.color || 'slate');
    t.innerHTML = `<span class="ic"></span><span class="lb"></span>`;
    t.querySelector('.ic').textContent = btn.icon || '•';
    t.querySelector('.lb').textContent = btn.label;
    t.onpointerdown = () => t.classList.add('down');
    t.onpointerup = t.onpointerleave = t.onpointercancel = () => t.classList.remove('down');
    t.onclick = () => editing ? openEditor(page, i) : press(t, btn);
    grid.append(t);
  });
  if (editing) {
    const add = document.createElement('button');
    add.className = 'tile add';
    add.innerHTML = '<span class="ic">＋</span><span class="lb">Add button</span>';
    add.onclick = () => openEditor(page, -1);
    grid.append(add);
  }
}

async function press(tile, btn) {
  if (navigator.vibrate) navigator.vibrate(12);
  try { await api('/api/press', { do: btn.do }); }
  catch (e) {
    if (navigator.vibrate) navigator.vibrate([40, 40, 40]);
    tile.classList.add('fail'); setTimeout(() => tile.classList.remove('fail'), 600);
    console.warn(e);
  }
}

$('#editBtn').onclick = async () => {
  editing = !editing;
  $('#editBtn').classList.toggle('active', editing);
  $('#editBtn').textContent = editing ? 'Done' : 'Edit';
  if (!editing) { try { cfg = await api('/api/config'); } catch {} }
  render();
};
$('#fullBtn').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
};

// ---------- editor ----------
function openEditor(page, index) {
  edit = { page, index };
  const b = index >= 0 ? page.buttons[index] : { label: '', icon: '', color: 'slate', do: '' };
  $('#edTitle').textContent = index >= 0 ? 'Edit button' : `New button on ${page.name}`;
  $('#edLabel').value = b.label; $('#edIcon').value = b.icon || ''; $('#edColor').value = b.color || 'slate'; $('#edDo').value = b.do;
  $('#edErr').textContent = '';
  for (const id of ['#edDelete', '#edLeft', '#edRight']) $(id).hidden = index < 0;
  $('#editor').showModal();
}
async function saveCfg() {
  await api('/api/config', cfg);
  render();
}
$('#editForm').onsubmit = async e => {
  e.preventDefault();
  const b = { label: $('#edLabel').value.trim(), icon: $('#edIcon').value.trim(), color: $('#edColor').value, do: $('#edDo').value.trim() };
  const { error } = await api('/api/check', { do: b.do });
  if (error) { $('#edErr').textContent = error; return; }
  if (edit.index >= 0) edit.page.buttons[edit.index] = b; else edit.page.buttons.push(b);
  try { await saveCfg(); $('#editor').close(); } catch (err) { $('#edErr').textContent = err.message; }
};
$('#edCancel').onclick = () => $('#editor').close();
$('#edDelete').onclick = async () => {
  if (!confirm('Delete this button?')) return;
  edit.page.buttons.splice(edit.index, 1);
  await saveCfg(); $('#editor').close();
};
function move(delta) {
  const list = edit.page.buttons, i = edit.index, j = i + delta;
  if (j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  edit.index = j;
  saveCfg();
}
$('#edLeft').onclick = () => move(-1);
$('#edRight').onclick = () => move(1);

if (token) start(); else showPair();
