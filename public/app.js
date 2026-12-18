// Phone Deck — phone side
const COLORS = ['slate', 'blue', 'green', 'orange', 'red', 'purple'];
let token = localStorage.getItem('pdToken');
let cfg = null;
let live = { app: '', page: null };
let pinned = localStorage.getItem('pdPinned') || null; // null = follow the PC
let path = [];          // folder indexes inside the current page
let shownPage = null;   // id of the page on screen, to reset path when it changes
let editing = false;
let edit = null;        // { list, index }  index -1 = new
let pageEdit = null;    // page object or null for new
let es = null;
const settings = {
  cols: Number(localStorage.getItem('pdCols')) || 3,
  wake: localStorage.getItem('pdWake') === '1',
  haptic: localStorage.getItem('pdHaptic') !== '0',
};

const $ = s => document.querySelector(s);
const haptic = p => { if (settings.haptic && navigator.vibrate) navigator.vibrate(p); };
const uid = () => 'p' + Math.random().toString(36).slice(2, 8);
const anyDialogOpen = () => [...document.querySelectorAll('dialog')].some(d => d.open);

async function api(p, body) {
  const r = await fetch(p, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-token': token || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && p !== '/api/pair') { localStorage.removeItem('pdToken'); token = null; showPair(); }
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

// ---------- toast ----------
let toastTimer;
function toast(msg, undo) {
  $('#toastMsg').textContent = msg;
  $('#toastUndo').hidden = !undo;
  $('#toastUndo').onclick = () => { $('#toast').hidden = true; undo(); };
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, undo ? 6000 : 2800);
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

// ---------- connection ----------
async function start() {
  $('#pair').hidden = true;
  try { cfg = await api('/api/config'); } catch { return; }
  $('#deck').hidden = false;
  render();
  if (es) es.close();
  es = new EventSource('/api/events?token=' + encodeURIComponent(token));
  es.onopen = () => setOnline(true);
  es.onerror = () => setOnline(false);
  es.onmessage = async ev => {
    setOnline(true);
    live = JSON.parse(ev.data);
    if (!editing && !anyDialogOpen()) { try { cfg = await api('/api/config'); } catch {} }
    if (!anyDialogOpen()) render(); else renderStatus();
  };
}
function setOnline(on) {
  $('#dot').classList.toggle('on', on);
  $('#offline').hidden = on;
  $('#grid').classList.toggle('off', !on);
}

// ---------- model helpers ----------
function currentPage() {
  const id = pinned || live.page;
  return cfg.pages.find(p => p.id === id) || cfg.pages[0];
}
function listAt(page, at) {
  let list = page.buttons;
  for (const i of at) {
    const f = list[i];
    if (!f || !f.folder) return null;
    list = f.buttons;
  }
  return list;
}
function folderNames(page, at) {
  const names = []; let list = page.buttons;
  for (const i of at) { names.push(list[i].label); list = list[i].buttons; }
  return names;
}
async function saveCfg() {
  try { await api('/api/config', cfg); }
  catch (e) { toast('Not saved: ' + e.message); try { cfg = await api('/api/config'); } catch {} }
  render();
}

// ---------- render ----------
function renderStatus() {
  const pinnedPage = pinned && cfg.pages.find(p => p.id === pinned);
  $('#appName').textContent = pinnedPage ? `Pinned: ${pinnedPage.name}` : (live.app ? `In front: ${live.app}` : 'Connecting…');
}

function renderTabs(page) {
  const tabs = $('#tabs');
  tabs.innerHTML = '';
  const mk = (text, cls, onTap, onLong) => {
    const b = document.createElement('button');
    b.textContent = text; b.className = cls;
    bindPress(b, { onTap, onLong });
    tabs.append(b);
    return b;
  };
  mk('Auto', pinned ? '' : 'on', () => { pinned = null; localStorage.removeItem('pdPinned'); path = []; render(); });
  for (const p of cfg.pages) {
    const isOn = page && page.id === p.id;
    const cls = (pinned && isOn ? 'on' : '') + (!pinned && isOn ? ' auto' : '');
    mk(p.name, cls,
      () => editing ? openPageEditor(p) : pin(p.id),
      () => openPageEditor(p));
  }
  if (editing) mk('＋ Page', 'add', () => openPageEditor(null));
  const active = tabs.querySelector('.on, .auto');
  if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function pin(id) { pinned = id; localStorage.setItem('pdPinned', id); path = []; render(); }

function render() {
  renderStatus();
  const page = currentPage();
  if (!page) return;
  if (shownPage !== page.id) { path = []; shownPage = page.id; }
  let list = listAt(page, path);
  if (!list) { path = []; list = page.buttons; }
  renderTabs(page);

  const crumb = $('#crumb');
  crumb.hidden = !path.length;
  crumb.innerHTML = '';
  if (path.length) {
    const names = [page.name, ...folderNames(page, path)];
    names.forEach((n, i) => {
      const s = document.createElement(i < names.length - 1 ? 'button' : 'span');
      s.textContent = n;
      if (i < names.length - 1) s.onclick = () => { path = path.slice(0, i); render(); };
      crumb.append(s);
      if (i < names.length - 1) crumb.append(Object.assign(document.createElement('i'), { textContent: '›' }));
    });
  }

  const grid = $('#grid');
  grid.classList.toggle('editing', editing);
  grid.style.setProperty('--cols', settings.cols);
  grid.innerHTML = '';
  $('#editHint').hidden = !editing;

  if (path.length) {
    const back = tile({ icon: '◀', label: 'Back', color: 'back' });
    bindPress(back, { onTap: () => { path.pop(); render(); } });
    grid.append(back);
  }
  list.forEach((b, i) => {
    const t = tile(b);
    t.dataset.i = i;
    bindPress(t, {
      onTap: () => {
        if (editing) return openEditor(list, i);
        if (b.folder) { haptic(10); path.push(i); render(); return; }
        press(t, b, page);
      },
      onLong: editing ? null : () => openEditor(list, i),
      drag: editing ? { list, i } : null,
    });
    grid.append(t);
  });
  if (editing) {
    const add = tile({ icon: '＋', label: path.length ? 'Add here' : 'Add button', color: 'add' });
    bindPress(add, { onTap: () => openEditor(list, -1) });
    grid.append(add);
  }
}

function tile(b) {
  const t = document.createElement('button');
  t.className = 'tile ' + (b.color || 'slate') + (b.folder ? ' folder' : '');
  t.innerHTML = '<span class="ic"></span><span class="lb"></span>';
  t.querySelector('.ic').textContent = b.icon || (b.folder ? '📁' : '•');
  t.querySelector('.lb').textContent = b.label;
  if (b.folder) {
    const n = document.createElement('span');
    n.className = 'badge'; n.textContent = (b.buttons || []).length;
    t.append(n);
  }
  return t;
}

async function press(t, b, page) {
  haptic(12);
  t.classList.add('sent');
  setTimeout(() => t.classList.remove('sent'), 250);
  // a folder set to "go back" returns to the page's top after a press
  const parents = path.map((_, k) => listAt(page, path.slice(0, k))[path[k]]);
  if (parents.some(f => f.autoBack)) { path = []; setTimeout(render, 180); }
  try { await api('/api/press', { do: b.do }); }
  catch (e) {
    haptic([40, 40, 40]);
    t.classList.add('fail'); setTimeout(() => t.classList.remove('fail'), 600);
    toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message);
  }
}

// ---------- touch: tap, long press, drag to reorder ----------
function bindPress(el, { onTap, onLong, drag }) {
  let sx, sy, timer, moved, long, dragging, target;
  const clear = () => { clearTimeout(timer); el.classList.remove('down'); };
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    sx = e.clientX; sy = e.clientY; moved = long = dragging = false; target = null;
    el.classList.add('down');
    if (onLong) timer = setTimeout(() => { long = true; clear(); haptic(25); onLong(); }, 480);
    if (drag) el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', e => {
    if (sx === undefined) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!moved && Math.hypot(dx, dy) > 10) { moved = true; clear(); if (drag) { dragging = true; el.classList.add('dragging'); } }
    if (dragging) {
      el.style.transform = `translate(${dx}px, ${dy}px) scale(1.06)`;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const t = under && under.closest('.tile[data-i]');
      if (target && target !== t) target.classList.remove('drop');
      target = t && t !== el ? t : null;
      if (target) target.classList.add('drop');
    }
  });
  const end = cancelled => {
    if (sx === undefined) return;
    clear();
    if (dragging) {
      el.classList.remove('dragging'); el.style.transform = '';
      if (target && !cancelled) {
        target.classList.remove('drop');
        const to = Number(target.dataset.i);
        const [item] = drag.list.splice(drag.i, 1);
        drag.list.splice(to, 0, item);
        haptic(15);
        saveCfg();
      }
    } else if (!cancelled && !moved && !long && onTap) onTap();
    sx = undefined;
  };
  el.addEventListener('pointerup', () => end(false));
  el.addEventListener('pointercancel', () => end(true));
  el.addEventListener('contextmenu', e => e.preventDefault());
}

// swipe left/right on the grid to change page
(() => {
  const grid = $('#grid');
  let sx, sy;
  grid.addEventListener('pointerdown', e => { sx = e.clientX; sy = e.clientY; });
  grid.addEventListener('pointerup', e => {
    if (sx === undefined || editing) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    sx = undefined;
    if (Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
    const page = currentPage();
    const i = cfg.pages.indexOf(page);
    const next = cfg.pages[(i + (dx < 0 ? 1 : -1) + cfg.pages.length) % cfg.pages.length];
    haptic(8);
    pin(next.id);
  });
})();

// ---------- header ----------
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

// ---------- button editor ----------
for (const c of COLORS) {
  const l = document.createElement('label');
  l.innerHTML = `<input type="radio" name="color" value="${c}"><span class="${c}" title="${c}"></span>`;
  $('#edColors').append(l);
}
const kind = () => document.querySelector('input[name=kind]:checked').value;
function showKind() {
  const f = kind() === 'folder';
  $('#actionBox').hidden = f; $('#folderBox').hidden = !f;
  $('#edDo').required = !f;
}
document.querySelectorAll('input[name=kind]').forEach(r => r.onchange = showKind);

function placesIn(page, exclude) {
  // every list a button can live in: the page top and each folder (not inside the one being edited)
  const out = [{ name: page.name + ' (top)', list: page.buttons }];
  const walk = (list, prefix) => list.forEach(b => {
    if (!b.folder || b === exclude) return;
    out.push({ name: prefix + b.label, list: b.buttons });
    walk(b.buttons, prefix + b.label + ' › ');
  });
  walk(page.buttons, '');
  return out;
}

function openEditor(list, index) {
  const page = currentPage();
  edit = { list, index, page };
  const b = index >= 0 ? list[index] : { label: '', icon: '', color: 'slate', do: '' };
  $('#edTitle').textContent = index >= 0 ? (b.folder ? 'Edit folder' : 'Edit button') : 'New';
  document.querySelector(`input[name=kind][value=${b.folder ? 'folder' : 'button'}]`).checked = true;
  // a folder with things in it can't turn into a button
  document.querySelectorAll('input[name=kind]').forEach(r => { r.disabled = !!(b.folder && b.buttons && b.buttons.length); });
  $('#edLabel').value = b.label; $('#edIcon').value = b.icon || '';
  (document.querySelector(`input[name=color][value=${b.color || 'slate'}]`) || document.querySelector('input[name=color]')).checked = true;
  $('#edDo').value = b.do || '';
  $('#edAutoBack').checked = !!b.autoBack;
  const places = placesIn(page, index >= 0 ? b : null);
  edit.places = places;
  $('#edWhere').innerHTML = '';
  places.forEach((pl, k) => {
    const o = document.createElement('option');
    o.value = k; o.textContent = pl.name; o.selected = pl.list === list;
    $('#edWhere').append(o);
  });
  $('#moveRow').hidden = places.length < 2;
  $('#edErr').textContent = '';
  $('#edDelete').hidden = index < 0;
  $('#edRecord').textContent = '⏺ Record keys from the PC keyboard';
  showKind();
  $('#editor').showModal();
}

$('#edRecord').onclick = async () => {
  const btn = $('#edRecord');
  btn.disabled = true;
  btn.textContent = 'Press the keys on your PC keyboard now…';
  $('#edErr').textContent = '';
  try {
    const { combo } = await api('/api/record', {});
    if (combo) { $('#edDo').value = combo; haptic(20); if (!$('#edLabel').value) $('#edLabel').focus(); }
    else $('#edErr').textContent = 'Nothing recorded. Try again and press the keys within 8 seconds.';
  } catch (e) { $('#edErr').textContent = e.message; }
  btn.disabled = false;
  btn.textContent = '⏺ Record again';
};

$('#editForm').onsubmit = async e => {
  e.preventDefault();
  const isFolder = kind() === 'folder';
  const old = edit.index >= 0 ? edit.list[edit.index] : null;
  const b = {
    label: $('#edLabel').value.trim(),
    icon: $('#edIcon').value.trim(),
    color: document.querySelector('input[name=color]:checked').value,
  };
  if (isFolder) { b.folder = true; b.autoBack = $('#edAutoBack').checked; b.buttons = (old && old.buttons) || []; }
  else {
    b.do = $('#edDo').value.trim();
    const { error } = await api('/api/check', { do: b.do });
    if (error) { $('#edErr').textContent = error; return; }
  }
  const dest = edit.places[Number($('#edWhere').value)].list;
  if (old) {
    if (dest === edit.list) edit.list[edit.index] = b;
    else { edit.list.splice(edit.index, 1); dest.push(b); toast(`Moved to ${edit.places[Number($('#edWhere').value)].name}`); }
  } else dest.push(b);
  $('#editor').close();
  await saveCfg();
};
$('#edCancel').onclick = () => $('#editor').close();
$('#edDelete').onclick = async () => {
  const { list, index } = edit;
  const [gone] = list.splice(index, 1);
  $('#editor').close();
  await saveCfg();
  haptic(20);
  toast(`Deleted “${gone.label}”`, async () => { list.splice(index, 0, gone); await saveCfg(); });
};

// ---------- page editor ----------
function openPageEditor(p) {
  pageEdit = p;
  $('#pgTitle').textContent = p ? 'Edit page' : 'New page';
  $('#pgName').value = p ? p.name : '';
  $('#pgApps').value = p ? (p.apps || []).join(', ') : '';
  $('#pgUseApp').hidden = !live.app;
  $('#pgUseApp').textContent = `＋ Add the app in front now: ${live.app}`;
  $('#pgDelete').hidden = !p || cfg.pages.length < 2;
  $('#pgErr').textContent = '';
  $('#pageEd').showModal();
}
$('#pgUseApp').onclick = () => {
  const apps = $('#pgApps').value.split(',').map(s => s.trim()).filter(Boolean);
  if (!apps.includes(live.app)) apps.push(live.app);
  $('#pgApps').value = apps.join(', ');
};
$('#pageForm').onsubmit = async e => {
  e.preventDefault();
  const name = $('#pgName').value.trim();
  const apps = $('#pgApps').value.split(',').map(s => s.trim()).filter(Boolean);
  if (pageEdit) { pageEdit.name = name; pageEdit.apps = apps; }
  else { const p = { id: uid(), name, apps, buttons: [] }; cfg.pages.push(p); pinned = p.id; localStorage.setItem('pdPinned', p.id); }
  $('#pageEd').close();
  await saveCfg();
};
$('#pgCancel').onclick = () => $('#pageEd').close();
$('#pgDelete').onclick = async () => {
  const i = cfg.pages.indexOf(pageEdit);
  const [gone] = cfg.pages.splice(i, 1);
  if (pinned === gone.id) { pinned = null; localStorage.removeItem('pdPinned'); }
  $('#pageEd').close();
  await saveCfg();
  toast(`Deleted page “${gone.name}”`, async () => { cfg.pages.splice(i, 0, gone); await saveCfg(); });
};

// ---------- settings ----------
$('#setBtn').onclick = () => {
  document.querySelector(`input[name=cols][value="${settings.cols}"]`).checked = true;
  $('#setWake').checked = settings.wake;
  $('#setHaptic').checked = settings.haptic;
  $('#settings').showModal();
};
document.querySelectorAll('input[name=cols]').forEach(r => r.onchange = () => {
  settings.cols = Number(r.value); localStorage.setItem('pdCols', r.value); render();
});
$('#setHaptic').onchange = e => { settings.haptic = e.target.checked; localStorage.setItem('pdHaptic', e.target.checked ? '1' : '0'); haptic(15); };
$('#setWake').onchange = e => { settings.wake = e.target.checked; localStorage.setItem('pdWake', e.target.checked ? '1' : '0'); keepAwake(settings.wake); };
$('#setUnpair').onclick = () => {
  if (!confirm('Unpair this phone? You will need a new PIN from the PC.')) return;
  localStorage.removeItem('pdToken'); token = null; $('#settings').close(); showPair();
};

// Keep the screen on. The proper API needs HTTPS, so on plain http we play a tiny silent video.
let wakeVideo = null, wakeLock = null;
async function keepAwake(on) {
  if (!on) { if (wakeVideo) wakeVideo.pause(); if (wakeLock) { wakeLock.release(); wakeLock = null; } return; }
  if (navigator.wakeLock && window.isSecureContext) {
    try { wakeLock = await navigator.wakeLock.request('screen'); return; } catch {}
  }
  if (!wakeVideo) {
    const c = document.createElement('canvas'); c.width = c.height = 2;
    const ctx = c.getContext('2d'); let n = 0;
    setInterval(() => { ctx.fillStyle = n++ % 2 ? '#111214' : '#121315'; ctx.fillRect(0, 0, 2, 2); }, 1000);
    wakeVideo = document.createElement('video');
    wakeVideo.muted = true; wakeVideo.playsInline = true; wakeVideo.loop = true;
    wakeVideo.srcObject = c.captureStream(2);
    wakeVideo.className = 'wake';
    document.body.append(wakeVideo);
  }
  wakeVideo.play().catch(() => {});
}
if (settings.wake) document.addEventListener('pointerdown', () => keepAwake(true), { once: true });
document.addEventListener('visibilitychange', () => { if (!document.hidden && settings.wake) keepAwake(true); });

if (token) start(); else showPair();
