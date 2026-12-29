const $ = id => document.getElementById(id);
const ago = ms => {
  if (!ms) return 'before the last update';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 48) return h + ' h ago';
  return Math.round(h / 24) + ' days ago';
};
let lastList = '', word = 'PC', openedAt = Date.now(), nudged = false, lastSetup = '';
// the page says "Mac" on a Mac
function sayMac() {
  if (word === 'Mac') return; word = 'Mac'; document.title = 'Phone Deck on this Mac';
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) if (/\bPC\b/.test(w.currentNode.data)) w.currentNode.data = w.currentNode.data.replace(/\bPC\b/g, 'Mac');
}
function drawReach(i) {
  const live = i.list.some(p => p.live), fresh = i.opened && Date.now() - i.opened < 120000;
  const [cls, text] = !i.online ? ['bad', `This ${word} isn't on a network. Join your Wi‑Fi first.`]
    : live ? ['ok', 'A phone is connected.']
    : fresh ? ['ok', 'A phone opened the page. Now type the PIN on it.']
    : ['muted', 'Waiting for a phone to open the link…'];
  $('reach').className = 'small ' + cls;
  if ($('reach').textContent !== text) $('reach').textContent = text;
  // nobody got through for a while: show what usually stops them, once
  if (!nudged && !live && !fresh && !i.phones && Date.now() - openedAt > 40000) { nudged = true; $('stuck').open = true; }
}
function drawSetup(s) {
  const card = $('setupCard');
  if (!s || (s.keys && s.screen && s.phone && s.pressed) || localStorage.getItem('setupHidden')) { card.hidden = true; return; }
  card.hidden = false;
  const key = JSON.stringify(s); if (key === lastSetup) return; lastSetup = key;
  const rows = [
    [s.keys, 'Let Phone Deck press keys', 'In the list, switch on Phone Deck under Accessibility.', 'keys'],
    [s.screen, 'Let the trackpad show your screen', 'Optional. Switch on Phone Deck under Screen Recording.', 'screen'],
    [s.phone, 'Pair a phone', 'Scan the code below, then type the PIN.'],
    [s.pressed, 'Press a button', 'Tap Play or Volume on the phone and see it work here.'],
  ];
  const first = rows.findIndex(r => !r[0] && r[3] !== 'screen');
  $('setup').innerHTML = '';
  rows.forEach(([done, title, how, allow], n) => {
    const li = document.createElement('li'); li.className = done ? 'done' : '';
    li.innerHTML = `<span class="tick" role="img" aria-label="${done ? 'Done' : 'To do'}">${done ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>' : ''}</span><span class="who"><b>${title}</b>${done ? '' : `<small>${how}</small>`}</span>`;
    if (!done && allow) {
      const b = document.createElement('button'); b.className = 'btn' + (n === first ? ' primary' : ''); b.textContent = 'Open settings';
      b.onclick = () => fetch('/api/mac/allow', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ what: allow }) });
      li.append(b);
    }
    $('setup').append(li);
  });
}
$('setupHide').onclick = () => { localStorage.setItem('setupHidden', '1'); $('setupCard').hidden = true; };

async function refresh() {
  try {
    const i = await (await fetch('/api/pcinfo')).json();
    if (i.os === 'mac') sayMac();
    if (!$('fw').textContent) $('fw').textContent = i.os === 'mac' ? 'If macOS asks about incoming connections, choose Allow.' : 'If Windows asks about Node.js, allow it on private networks.';
    drawReach(i); drawSetup(i.setup);
    $('qr').src = i.qr; $('qr').hidden = false;
    $('link').textContent = i.link;
    $('nameLink').textContent = i.nameLink;
    $('pin').textContent = i.pin;
    $('app').textContent = i.app || '…';
    $('ver').textContent = 'version ' + i.version;
    $('status').textContent = 'Running · ' + i.phones + (i.phones === 1 ? ' phone paired' : ' phones paired');
    if (i.update) $('update').innerHTML = `<a href="${i.update.url}" target="_blank" rel="noopener">Update to ${i.update.version}</a>`;
    $('update').hidden = !i.update;
    const key = JSON.stringify(i.list.map(p => [p.id, p.name, p.live, p.about, p.twin, Math.round((Date.now() - p.seen) / 60000)]));
    if (key !== lastList && !document.querySelector('#phones input')) { lastList = key; drawPhones(i.list); }
  } catch { $('status').textContent = word === 'Mac' ? 'Not running. Open Phone Deck from Applications.' : 'Not running. Start Phone Deck from the Start menu.'; }
}
function drawPhones(list) {
  const ul = $('phones'); ul.innerHTML = '';
  if (!list.length) { ul.innerHTML = '<li class="empty">No phones yet. Scan the code above.</li>'; return; }
  for (const p of list) {
    const li = document.createElement('li'), a = p.about || {}, tablet = Math.min(a.w || 0, a.h || 0) >= 600 || a.os === 'iPad', big = a.os === 'Windows' || a.os === 'Mac';
    li.innerHTML = `<span class="dev ${p.live ? 'on' : ''}"><svg viewBox="0 0 24 24" aria-hidden="true">${big ? '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>' : tablet ? '<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M11 18h2"/>' : '<rect x="6.5" y="2" width="11" height="20" rx="2.5"/><path d="M11 18.5h2"/>'}</svg></span><span class="who"><b></b><small></small><small class="twin" hidden></small></span><span class="acts"></span>`;
    li.querySelector('b').textContent = p.name;
    const what = [a.model, a.app ? 'Home screen app' : a.browser, a.away ? 'over the internet' : ''].filter(Boolean);
    li.querySelector('small').textContent = [p.live ? 'Connected now' : 'Last used ' + ago(p.seen), ...what, p.added ? 'paired ' + new Date(p.added).toLocaleDateString() : ''].filter(Boolean).join(' · ');
    if (p.twin) { const t = li.querySelector('.twin'); t.hidden = false; t.textContent = `Looks like the same phone as “${p.twin}”`; }
    const send = (path, body) => fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: p.id, ...body }) });
    const act = (text, cls, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = text; b.setAttribute('aria-label', `${text} ${p.name}`); b.onclick = () => fn(b); li.querySelector('.acts').append(b); return b; };
    if (p.live) act('Find', '', async b => { b.textContent = (await (await send('/api/phones/find')).json()).ok ? 'Look for it' : 'Not there'; setTimeout(() => { b.textContent = 'Find'; }, 4000); }).title = 'That phone buzzes and shows its name';
    act('Rename', 'ghost', () => {
      const f = document.createElement('form'); f.className = 'who name'; f.innerHTML = '<input maxlength="40" aria-label="Name"><button class="btn primary">Save</button><button class="btn ghost" type="button">Cancel</button>';
      const inp = f.querySelector('input'), end = () => { f.remove(); lastList = ''; refresh(); }; inp.value = p.name;
      f.onsubmit = async e => { e.preventDefault(); if (inp.value.trim()) await send('/api/phones/name', { name: inp.value }); end(); };
      f.lastElementChild.onclick = end; inp.onkeydown = e => { if (e.key === 'Escape') end(); };
      li.querySelector('.who').replaceWith(f); li.querySelector('.acts').remove(); inp.select();
    });
    act('Remove', 'danger', async () => {
      if (!confirm(`Remove "${p.name}"? It will need the PIN to connect again.`)) return;
      await send('/api/phones/remove'); lastList = ''; refresh();
    });
    ul.append(li);
  }
}

// OBS settings
(async () => {
  try { const o = await (await fetch('/api/obs')).json(); $('obsUrl').value = o.url || ''; $('obsPw').placeholder = o.hasPassword ? '(saved)' : 'from OBS'; } catch {}
})();
$('obsForm').onsubmit = async e => {
  e.preventDefault();
  $('obsMsg').className = 'muted small'; $('obsMsg').textContent = 'Testing…';
  const body = { url: $('obsUrl').value.trim() };
  if ($('obsPw').value) body.password = $('obsPw').value;
  const r = await (await fetch('/api/obs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  $('obsMsg').className = 'small ' + (r.ok ? 'ok' : 'bad');
  $('obsMsg').textContent = r.ok ? `Connected to OBS ${r.version}. Scenes: ${r.scenes.join(', ') || 'none'}` : 'Could not connect: ' + r.error;
  if (r.ok) { $('obsPw').value = ''; $('obsPw').placeholder = '(saved)'; }
};

// restore a backup
$('restore').onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  $('restoreMsg').className = 'muted small';
  try {
    const data = JSON.parse(await f.text());
    if (!confirm('Replace all pages and buttons with this file? Download a backup first if you want to keep the current ones.')) return;
    const r = await (await fetch('/api/restore', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) })).json();
    $('restoreMsg').className = 'small ' + (r.ok ? 'ok' : 'bad');
    $('restoreMsg').textContent = r.ok ? `Restored ${r.pages} pages. Phones update by themselves.` : r.error;
  } catch { $('restoreMsg').className = 'small bad'; $('restoreMsg').textContent = "That file isn't a Phone Deck layout."; }
  e.target.value = '';
};

refresh();
setInterval(refresh, 3000);

// use away from home
async function drawAway(r) {
  try { r = r || await (await fetch('/api/remote')).json(); } catch { return; }
  $('awayOn').checked = r.on;
  const say = { off: `Off. Phones reach this ${word} only on your Wi‑Fi.`, connecting: 'Connecting to the relay…',
    connected: 'On. Paired phones can connect from anywhere: on the phone, Settings, then “Connect over the internet”.',
    unreachable: "On, but the relay can't be reached right now. Trying again by itself.", disconnected: 'On, reconnecting to the relay…' };
  $('awayMsg').className = 'small ' + (r.state === 'connected' ? 'ok' : r.on && r.state !== 'connecting' ? 'bad' : 'muted');
  $('awayMsg').textContent = say[r.state] || r.state;
}
$('awayOn').onchange = async e => {
  const r = await (await fetch('/api/remote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on: e.target.checked }) })).json();
  drawAway(r);
};
drawAway(); setInterval(() => drawAway(), 3000);
