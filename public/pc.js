const $ = id => document.getElementById(id);
const ago = ms => {
  if (!ms) return 'before the last update';
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  const m = Math.round(s / 60); if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60); if (h < 48) return h + ' h ago';
  return Math.round(h / 24) + ' days ago';
};
let lastList = '';

async function refresh() {
  try {
    const i = await (await fetch('/api/pcinfo')).json();
    $('qr').src = i.qr; $('qr').hidden = false;
    $('link').textContent = i.link;
    $('nameLink').textContent = i.nameLink;
    $('pin').textContent = i.pin;
    $('app').textContent = i.app || '…';
    $('ver').textContent = 'version ' + i.version;
    $('status').textContent = 'Running · ' + i.phones + (i.phones === 1 ? ' phone paired' : ' phones paired');
    if (i.update) $('update').innerHTML = `<a href="${i.update.url}" target="_blank" rel="noopener">Update to ${i.update.version}</a>`;
    $('update').hidden = !i.update;
    const key = JSON.stringify(i.list.map(p => [p.id, p.name, p.live, Math.round((Date.now() - p.seen) / 60000)]));
    if (key !== lastList) { lastList = key; drawPhones(i.list); }
  } catch { $('status').textContent = 'Not running. Start Phone Deck from the Start menu.'; }
}
function drawPhones(list) {
  const ul = $('phones'); ul.innerHTML = '';
  if (!list.length) { ul.innerHTML = '<li class="empty">No phones yet. Scan the code above.</li>'; return; }
  for (const p of list) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot ${p.live ? 'on' : ''}"></span><span class="who"><b></b><small></small></span><button class="btn danger">Remove</button>`;
    li.querySelector('b').textContent = p.name;
    li.querySelector('small').textContent = (p.live ? 'Connected now' : 'Last used ' + ago(p.seen)) + (p.added ? ' · paired ' + new Date(p.added).toLocaleDateString() : '');
    li.querySelector('button').onclick = async () => {
      if (!confirm(`Remove "${p.name}"? It will need the PIN to connect again.`)) return;
      await fetch('/api/phones/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: p.id }) });
      lastList = ''; refresh();
    };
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
  const say = { off: 'Off. Phones reach this PC only on your Wi‑Fi.', connecting: 'Connecting to the relay…',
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
