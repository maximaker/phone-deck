// Phone Deck — phone side
const COLORS = ['slate', 'blue', 'green', 'orange', 'red', 'purple'];
let token = localStorage.getItem('pdToken');
let cfg = null;
let live = { app: '', page: null };
let pinned = '__home'; // the deck opens on Home; null = follow the PC, or a page id
let path = [];          // folder indexes inside the current page
let shownPage = null;   // id of the page on screen, to reset path when it changes
let editing = false;
let edit = null;        // { list, index }  index -1 = new
let pageEdit = null;    // page object or null for new
let es = null;
const settings = {
  speed: Number(localStorage.getItem('pdSpeed')) || 1,            // of the trackpad's pointer
  natural: localStorage.getItem('pdNatural') !== '0',             // scrolling: the page follows the fingers, as on the phone
  cols: Number(localStorage.getItem('pdCols')) || 3,
  rows: Number(localStorage.getItem('pdRows')) || 5,
  wake: localStorage.getItem('pdWake') === '1',
  haptic: localStorage.getItem('pdHaptic') !== '0',
  fade: localStorage.getItem('pdFade') !== '0',
  meet: localStorage.getItem('pdMeet') !== '0',
  claude: localStorage.getItem('pdClaude') !== '0',               // buzz when a Claude Code session waits for you
  claudeDone: localStorage.getItem('pdClaudeDone') === '1',
  labels: localStorage.getItem('pdLabels') !== '0',
};

const $ = s => document.querySelector(s);
// Icons: a Lucide name ("heart") draws a line icon; anything else (an emoji) is shown as text.
const isIconName = v => /^[a-z0-9-]+$/.test(v || "");
// Lucide's lines, drawn finer. Each icon is fetched once and kept.
const fineIcons = {};
const fineIcon = n => fineIcons[n] || (fineIcons[n] = fetch(`/icons/${n}.svg`).then(r => { if (!r.ok) throw 0; return r.text(); })
  .then(x => `url("data:image/svg+xml,${encodeURIComponent(x.replace('stroke-width="2"', 'stroke-width="1.5"'))}")`)
  .catch(() => { delete fineIcons[n]; return `url(/icons/${n}.svg)`; }));
function setIcon(el, v, fallback) {
  v = v || fallback || "circle";
  el.classList.toggle("lu", isIconName(v));
  el._icon = v;
  if (isIconName(v)) { el.textContent = ""; fineIcon(v).then(u => { if (el._icon === v) el.style.setProperty("--i", u); }); }
  else { el.textContent = v; el.style.removeProperty("--i"); }
}
document.querySelectorAll('.ic.lu[style*="/icons/"]').forEach(el => { const n = el.getAttribute('style').match(/icons\/([a-z0-9-]+)\.svg/); if (n) setIcon(el, n[1]); });
// a logo that is white with nothing behind it (checked once per picture; the light look turns it black)
const pale = new Map();
function isPale(im) {
  if (pale.has(im.src)) return pale.get(im.src);
  let yes = false;
  try {
    const c = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }), x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(im, 0, 0, 24, 24);
    const d = x.getImageData(0, 0, 24, 24).data; let ink = 0, white = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 100) { ink++; if (Math.min(d[i], d[i + 1], d[i + 2]) > 215) white++; }
    yes = ink > 0 && ink < 460 && white > ink * .92;
  } catch {}
  pale.set(im.src, yes); return yes;
}
const haptic = p => { if (settings.haptic && navigator.vibrate) navigator.vibrate(p); };
const uid = () => 'p' + Math.random().toString(36).slice(2, 8);
const anyDialogOpen = () => [...document.querySelectorAll('dialog')].some(d => d.open && !d._leaving);

async function api(p, body, again) {
  const used = token;
  const r = await fetch(p, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', 'x-token': token || '' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && p !== '/api/pair') { if (!again && await otherToken(used)) return api(p, body, true); losePairing(used); }
  if (!r.ok) throw new Error(data.error || r.statusText);
  return data;
}

// Refused. Computers reached over the internet share one address, so this may simply be another computer's turn:
// use the pairing we have for the one that answers. Only when that fails too is this pairing gone, and only this one.
async function otherToken(used) {
  if (token && token !== used) return true;                     // sorted out by another request meanwhile
  const h = await (await fetch('/api/hello', { cache: 'no-store' })).json();   // no answer: an error, not a lost pairing
  const p = pcs()[h.id]; if (!p || !p.token || p.token === used) return false;
  const moved = hello && hello.id !== h.id && !$('#deck').hidden;
  hello = h; localStorage.setItem('pdHello', JSON.stringify(h)); token = p.token; localStorage.setItem('pdToken', token);
  if (moved) location.reload();
  return true;
}
function losePairing(used) {
  if (localStorage.getItem('pdToken') === used) localStorage.removeItem('pdToken');
  const all = pcs(); for (const p of Object.values(all)) if (p.token && p.token === used) p.token = ''; savePCs(all);
  token = null; showPair();
}

// ---------- toast ----------
let toastTimer;
function toast(msg, undo, action = 'Undo') {
  const pad = $('#pad'), home = pad && pad.open ? pad : document.body;   // an open dialog covers the page, so messages go inside it
  if ($('#toast').parentNode !== home) home.append($('#toast'));
  $('#toastMsg').textContent = msg;
  $('#toastUndo').hidden = !undo; $('#toastUndo').textContent = action;
  $('#toastUndo').onclick = () => { $('#toast').hidden = true; undo(); };
  $('#toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, undo ? 6000 : 2800);
}

// ---------- console: dials, wheel and keys over the same pages ----------
// It lives in a frame of its own, made when opened and dropped when closed, so it costs nothing while unused.
// Tablets start on it until someone picks the buttons; phones get its pocket version.
const tablet = matchMedia('(pointer: coarse)').matches && Math.min(window.screen.width, window.screen.height) >= 600;
function showConsole(on, remember = true) {
  let f = $('#console');
  if (remember) localStorage.setItem('pdView', on ? 'console' : 'buttons');
  if (location.hash === '#console' && !on && remember) history.replaceState(null, '', location.pathname);
  document.body.classList.toggle('console', on);
  if (on && !f) { f = document.createElement('iframe'); f.id = 'console'; f.title = 'Console'; f.allow = 'fullscreen'; f.src = '/console.html'; document.body.append(f); }
  if (!on && f) f.remove();
}
function closeConsole() { showConsole(false); render(); wake(); }

// ---------- pairing ----------
// what kind of computer: older versions don't say, but a Mac's own name ends in .local
const osOf = p => p.os || (/\.local$/i.test(p.pc || p.name || '') ? 'mac' : 'win');
const nameOf = p => String(p.pc || p.name || 'your PC').replace(/\.local$/i, '');
const osIcon = os => `<svg class="os" viewBox="0 0 24 24" role="img" aria-label="${os === 'mac' ? 'Mac' : 'Windows'}"><path fill="currentColor" d="${os === 'mac'
  ? 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701'
  : 'M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z'}"/></svg>`;
const pcKind = () => hello && osOf(hello) === 'mac' ? 'Mac' : 'PC';   // the word for the computer this page is on
async function paintPair() {
  try {
    const h = await (await fetch('/api/hello', { cache: 'no-store' })).json(); if (h.app !== 'phone-deck') return;
    $('#pairWhat').innerHTML = osIcon(osOf(h)) + '<b></b>'; $('#pairWhat b').textContent = nameOf(h); $('#pairWhat').hidden = false;
    $('#pairKind').textContent = osOf(h) === 'mac' ? 'Mac' : 'PC';
  } catch {}
}
function showPair() { paintPair(); showConsole(false, false); if (es) es.close(); $('#deck').hidden = true; $('#pair').hidden = false; $('#pairSwitch').hidden = Object.keys(pcs()).filter(id => !hello || id !== hello.id).length < 1; $('#pin').focus(); }
$('#pairForm').onsubmit = async e => {
  e.preventDefault();
  $('#pairErr').textContent = '';
  try {
    const { token: t } = await api('/api/pair', { pin: $('#pin').value, key: myKey(), about: await aboutMe() });
    token = t; localStorage.setItem('pdToken', t);
    start();
  } catch (err) { $('#pairErr').textContent = err.message; }
};

// ---------- connection ----------
async function start() {
  $('#pair').hidden = true;
  try { cfg = await api('/api/config'); }
  catch (e) {
    if (!token) return;               // 401: the pairing screen is already up
    setOnline(false);                 // PC not reachable: show the status card and keep trying
    clearTimeout(conn.retry); conn.retry = setTimeout(start, 4000);
    return;
  }
  $('#deck').hidden = false;
  if (localStorage.getItem('pdView') === 'console' || location.hash === '#console' || (!localStorage.getItem('pdView') && tablet)) showConsole(true, false);
  render();
  listen();
  sayHello();
}
// A window with administrator rights is in front: nothing the phone sends arrives. Say so, with the way out.
let lockSkip = '';
function showLocked() {
  const el = $('#locked'), on = !!live.locked && lockSkip !== live.app, pad = $('#pad');
  if (!live.locked) lockSkip = '';
  const home = pad.open ? pad : document.body;
  if (el.parentNode !== home) home.append(el);
  $('#lockTitle').textContent = `${/^taskmgr$/i.test(live.app || '') ? 'Task Manager' : live.app || 'A window'} is blocking the phone`;
  if (on && el.hidden) haptic([30, 60, 30]);
  el.hidden = !on;
}
$('#lockLater').onclick = () => { lockSkip = live.app; showLocked(); };
$('#lockGo').onclick = async () => {
  haptic(12);
  try { await api('/api/unlock', {}); } catch (e) { toast(e.message); }
  setTimeout(() => { if (live.locked) toast('Windows kept it in front. Close it on the PC.'); }, 2500);
};
// who this is, for the list of paired phones on the PC. The browser only tells the model over the internet link (https).
const myKey = () => { let k = localStorage.getItem('pdKey'); if (!k) { k = [...crypto.getRandomValues(new Uint8Array(12))].map(x => x.toString(16).padStart(2, '0')).join(''); localStorage.setItem('pdKey', k); } return k; };
async function introduce() {
  api('/api/me', { about: await aboutMe() }).catch(() => {});
}
async function aboutMe() {
  let hi = {}; try { hi = await navigator.userAgentData.getHighEntropyValues(['model', 'platformVersion']); } catch {}
  if (hi.model) localStorage.setItem('pdModel', JSON.stringify([hi.model, hi.platformVersion || '']));   // travels along to the Wi-Fi address, where the browser won't say
  const [model, osv] = JSON.parse(localStorage.getItem('pdModel') || '["",""]');
  return { key: myKey(), app: installed(), model, osv, touch: navigator.maxTouchPoints || 0, w: Math.min(screen.width, screen.height), h: Math.max(screen.width, screen.height) };
}
// Find, pressed on the PC: this phone buzzes and shows its name
function showFound(name) {
  const d = $('#found'); $('#foundName').textContent = name;
  if (!d.open) d.showModal();
  if (navigator.vibrate) navigator.vibrate([180, 90, 180, 90, 320]);
  clearTimeout(showFound.t); showFound.t = setTimeout(() => d.close(), 10000);
}
$('#foundOk').onclick = () => $('#found').close();
function listen() {
  if (es) es.close();
  es = new EventSource('/api/events?token=' + encodeURIComponent(token));
  es.onopen = () => { setOnline(true); introduce(); };
  es.addEventListener('find', e => showFound(JSON.parse(e.data).name));
  es.onerror = () => {
    setOnline(false);
    // the browser retries by itself, except when the connection was refused outright
    if (es.readyState === 2) { clearTimeout(conn.retry); conn.retry = setTimeout(async () => { await api('/api/me').catch(() => {}); if (token) listen(); }, 3000); }   // refused: find the right pairing first
  };
  es.onmessage = async ev => {
    setOnline(true);
    const was = live && live.app;
    live = JSON.parse(ev.data);
    if (live.ui) { if (!uiMine) uiMine = live.ui; else if (live.ui !== uiMine) uiOld = true; }
    if (live.awake) live.awake.end = live.awake.left ? Date.now() + live.awake.left * 1000 : 0;
    followCall();
    showLocked();
    showNote(live.note);
    followClaude();
    if (was && live.app && was !== live.app) tourSaw('switch');
    if (!editing && !sizing && !swiping() && !anyDialogOpen()) { try { cfg = await api('/api/config'); } catch {} }
    if (!anyDialogOpen() && !swiping()) render(); else renderStatus();
  };
}

// After an update the PC may send buttons this page can't draw yet. Load the new page, but never under someone's finger.
let uiMine = '', uiOld = false, touchedAt = 0;
for (const e of ['pointerdown', 'pointermove', 'keydown']) document.addEventListener(e, () => { touchedAt = Date.now(); }, { capture: true, passive: true });
let picking = false;   // choosing or sending files: the picker hides the page, and a reload would lose them
const freshen = () => { if (uiOld && !picking && conn.online !== false && !editing && !sizing && !sliding && !anyDialogOpen() && !document.querySelector('#console') && (document.hidden || Date.now() - touchedAt > 4000)) { uiOld = false; location.reload(); } };
setInterval(freshen, 1000);
document.addEventListener('visibilitychange', freshen);

// ---------- when the PC can't be reached: say what's going on, what to try, and look for it ----------
// The phone remembers who its PC is (an id, the PC's name and last address). If the PC comes back
// under another address, "Find my PC" asks the PC's name first, then every address on this Wi-Fi,
// and moves this page to the one that answers with the same id.
const conn = { online: null, since: 0, timer: null, tick: null, retry: null, finding: false };
let hello = JSON.parse(localStorage.getItem('pdHello') || 'null');
const PORT = location.port || '80';
const isIP = h => /^\d+\.\d+\.\d+\.\d+$/.test(h);

async function sayHello() {
  try {
    const h = await (await fetch('/api/hello', { cache: 'no-store' })).json();
    if (h.app !== 'phone-deck') return;
    hello = h; localStorage.setItem('pdHello', JSON.stringify(h));
    // the PC's away-from-home link, if it allows that; kept so the phone can use it when it's out
    const me = await api('/api/me').catch(() => null);
    if (me) {   // it knows us, so this pairing really belongs to this computer
      rememberPC();
      const all = pcs(); const mine = all[hello.id];
      if (mine) { if (me.away) mine.away = me.away; else delete mine.away; savePCs(all); }
    }
    offerName();
    drawAway();
    checkNear();
    setTimeout(tour, 1200);
    setTimeout(suggest, 4000);
  } catch {}
}
const viaRelay = () => { const m = hello && pcs()[hello.id]; return !!(m && m.away && new URL(m.away).origin === location.origin); };
function drawAway() {
  const m = hello && pcs()[hello.id];
  const away = viaRelay();
  $('#awayBtn').hidden = !(m && (away ? m.base : m.away));
  $('#awayBtn').textContent = away ? 'Back to home Wi‑Fi' : 'Connect over the internet';
  $('#olAway').hidden = away || !(m && m.away);
  $('#olFind').hidden = away; // finding by Wi‑Fi means nothing away from home
}
function goAway() {
  const m = hello && pcs()[hello.id]; if (!m) return;
  if (viaRelay()) moveTo(m.base, 'Back on your Wi‑Fi'); else if (m.away) moveTo(m.away, 'Connecting over the internet');
}
// Pick the faster route by itself: home Wi-Fi when the phone is home, the relay when it isn't.
// Not inside the installed app: it lives on the relay's https address and can't open the Wi-Fi one without leaving.
const installed = () => matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
const autoOk = () => !installed() && Date.now() - (Number(localStorage.getItem('pdAuto')) || 0) > 60000;
async function checkNear() {
  if (!viaRelay() || !autoOk() || document.hidden) return;
  const m = pcs()[hello.id]; if (!m || !m.base) return;
  try {
    const r = await (await fetch('/relay/near', { cache: 'no-store' })).json();
    if (r.near) { localStorage.setItem('pdAuto', Date.now()); moveTo(m.base, 'You’re home: switching to Wi‑Fi, it’s faster'); }
  } catch {}
}
function maybeGoAway() {
  const m = hello && pcs()[hello.id];
  if (viaRelay() || !m || !m.away || !autoOk() || navigator.onLine === false || conn.online !== false) return;
  localStorage.setItem('pdAuto', Date.now()); moveTo(m.away, 'Not on your home Wi‑Fi: connecting over the internet');
}
setInterval(checkNear, 30000);
document.addEventListener('visibilitychange', checkNear);
// back from the lock screen: reconnect now instead of waiting for the browser's own retry
document.addEventListener('visibilitychange', () => { if (!document.hidden && conn.online === false && token && !$('#deck').hidden) { clearTimeout(conn.retry); listen(); } });
$('#awayBtn').onclick = () => { haptic(10); goAway(); };
$('#olAway').onclick = () => { haptic(10); goAway(); };
// ---------- several PCs ----------
// Each PC serves its own copy of this app, so switching PCs means opening the other PC's address.
// The list of PCs and each one's pairing travel along (see moveTo / takeCarry).
const pcs = () => JSON.parse(localStorage.getItem('pdPCs') || '{}');
const savePCs = all => localStorage.setItem('pdPCs', JSON.stringify(all));
const gonePCs = () => JSON.parse(localStorage.getItem('pdGone') || '{}');
function forgetPC(id) { const all = pcs(); delete all[id]; savePCs(all); localStorage.setItem('pdGone', JSON.stringify({ ...gonePCs(), [id]: Date.now() })); }
// Each address has its own list. When one arrives from another address, put the two together: the entry used last wins,
// nothing is dropped, except computers forgotten on purpose since.
function mergePCs(theirs, theirGone) {
  const all = pcs(), gone = gonePCs();
  for (const [id, at] of Object.entries(theirGone || {})) gone[id] = Math.max(gone[id] || 0, at);
  for (const [id, p] of Object.entries(theirs || {})) {
    const o = all[id]; if (!o) { all[id] = p; continue; }
    const [last, first] = (p.at || 0) >= (o.at || 0) ? [p, o] : [o, p];
    all[id] = { ...first, ...last, token: last.token || first.token || '', away: last.away || first.away, base: last.base || first.base };
  }
  for (const [id, at] of Object.entries(gone)) if (all[id] && (all[id].at || 0) <= at) delete all[id]; else if (all[id]) delete gone[id];
  savePCs(all); localStorage.setItem('pdGone', JSON.stringify(gone));
}
function rememberPC() {
  if (!hello || !token) return;
  const all = pcs();
  const old = all[hello.id] || {};
  const away = old.away && new URL(old.away).origin === location.origin;   // through the relay: keep the home address
  all[hello.id] = { ...old, name: nameOf(hello), os: osOf(hello), base: away ? old.base : location.origin, token, at: Date.now() };
  savePCs(all);
  $('#pcSwitch').hidden = Object.keys(all).length < 2;
}
async function switchPC(id, base) {
  const all = pcs();
  const over = viaRelay();
  if (over && all[id]) {
    // away from home the other PC's Wi-Fi address leads nowhere: use its internet link
    if (all[id].away) base = all[id].away;
    else {
      const r = await fetch('/relay/near', { cache: 'no-store' }).then(r => r.json()).catch(() => ({}));
      if (!r.near) return toast(`Open ${all[id].name} once on your home Wi‑Fi, with “Use away from home” on, to reach it from here`);
    }
  }
  const keep = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('pd')) keep[k] = localStorage.getItem(k); }
  delete keep.pdHello; delete keep.pdPinned; delete keep.pdNameAsked;
  if (all[id] && all[id].token) keep.pdToken = all[id].token; else delete keep.pdToken;   // that address may still have its own
  // PCs on the relay share one address, so one storage: say which PC this is now, or the old one's details stay
  if (over && all[id]) keep.pdHello = JSON.stringify({ id, pc: all[id].name });
  location.href = base + '/#carry=' + encodeURIComponent(JSON.stringify(keep));
}
// any Phone Deck on this Wi-Fi (not only ours): used by "Find other PCs"
async function scanAll(onHit, onProgress) {
  const here = location.hostname;
  const last = isIP(here) ? here : hello && hello.ip;
  if (!last) return;
  const net = last.split('.').slice(0, 3).join('.');
  const all = []; for (let i = 1; i < 255; i++) all.push(`${net}.${i}`);
  let checked = 0;
  const worker = async () => {
    while (all.length) {
      const ip = all.shift();
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 1500);
      try {
        const h = await (await fetch(`http://${ip}:${PORT}/api/hello`, { signal: ctl.signal, cache: 'no-store' })).json();
        if (h && h.app === 'phone-deck') onHit(h, `http://${ip}:${PORT}`);
      } catch {} finally { clearTimeout(t); }
      onProgress(++checked / 254);
    }
  };
  await Promise.all(Array.from({ length: 24 }, worker));
}
// a computer paired before we kept its kind: ask it once
const askedKind = new Set();
async function askKind(p, found) {
  if (askedKind.has(p.id)) return; askedKind.add(p.id);
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2000);
  try {
    const h = await (await fetch(p.base + '/api/hello', { signal: ctl.signal, cache: 'no-store' })).json();
    const all = pcs(); if (h.id !== p.id || !all[p.id]) return;
    all[p.id].os = osOf(h); all[p.id].name = nameOf(h); localStorage.setItem('pdPCs', JSON.stringify(all)); drawPCs(found);
  } catch {} finally { clearTimeout(t); }
}
function drawPCs(found = {}) {
  const ul = $('#pcList'); ul.innerHTML = '';
  const all = pcs();
  const rows = Object.entries(all).map(([id, p]) => ({ id, ...p, known: true }));
  for (const p of rows) if (!p.os && p.base && !viaRelay()) askKind(p, found);
  for (const [id, f] of Object.entries(found)) if (!all[id]) rows.push({ id, ...f, known: false });
  for (const p of rows) {
    const here = hello && p.id === hello.id;
    const li = document.createElement('li');
    li.innerHTML = osIcon(osOf(p)) + '<span class="pcname"><b></b><small></small></span>';
    li.querySelector('b').textContent = nameOf(p);
    li.querySelector('small').textContent = here ? 'This one' : p.known && !p.token ? 'Needs its PIN again' : p.known ? 'Paired' : 'Found on this Wi‑Fi · needs its PIN';
    if (!here) {
      const go = document.createElement('button');
      go.type = 'button'; go.className = 'btn ' + (p.known ? 'ghost' : 'primary');
      go.textContent = p.known ? 'Switch' : 'Connect';
      go.onclick = () => switchPC(p.id, p.base);
      li.append(go);
      if (p.known) {
        const x = document.createElement('button');
        x.type = 'button'; x.className = 'btn ghost icon'; x.setAttribute('aria-label', 'Forget ' + p.name); x.textContent = '×';
        x.onclick = () => { forgetPC(p.id); drawPCs(found); };
        li.append(x);
      }
    }
    ul.append(li);
  }
  // the PC switcher in the top bar only shows when there is somewhere to switch to
  $('#pcSwitch').hidden = Object.keys(all).length < 2;
}
$('#pcFind').onclick = async () => {
  const btn = $('#pcFind'); if (btn.disabled) return;
  btn.disabled = true; const found = {};
  await scanAll((h, base) => { if (!hello || h.id !== hello.id) { found[h.id] = { name: nameOf(h), os: osOf(h), base }; drawPCs(found); } },
    p => { btn.textContent = `Looking… ${Math.round(p * 100)}%`; });
  btn.disabled = false; btn.textContent = 'Find other computers';
  if (!Object.keys(found).length) toast('No other computer with Phone Deck on this Wi‑Fi');
};

function setOnline(on) {
  if (on) { way.at = 0; way.net = way.up = null; }
  $('#dot').classList.toggle('on', on);
  if (on) { $('#grid').classList.remove('off'); document.body.dataset.conn = 'ok'; }
  if (on) localStorage.setItem('pdSeen', Date.now());
  if (on === conn.online) return;
  conn.online = on;
  clearTimeout(conn.timer); clearInterval(conn.tick);
  if (on) {
    $('#offline').hidden = true; conn.finding = false; conn.note = '';
    return;
  }
  conn.since = Date.now();
  // waking the phone always drops the connection for a moment: say nothing for 3.5 s, then a quiet
  // "Reconnecting…" line, and only after 10 s the full card with what to check
  conn.timer = setTimeout(() => {
    document.body.classList.remove('idle');
    document.body.dataset.conn = 'weak';
    $('#grid').classList.add('off');
    paintOffline(false);
    $('#offline').hidden = false;
    conn.timer = setTimeout(() => { document.body.dataset.conn = 'off'; paintOffline(true); maybeGoAway(); }, 6500);
  }, 3500);
  conn.tick = setInterval(() => { if (!conn.finding) paintOffline(!$('#olMore').hidden); }, 1000);
}
function ago(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return s + ' s';
  const m = Math.round(s / 60);
  return m < 60 ? m + ' min' : Math.round(m / 60) + ' h';
}
// which part of the way works: phone, network, computer. The relay knows whether the computer is on and online,
// so with "Use away from home" on we can tell "it's off" from "this phone is on another network".
const way = { at: 0, busy: false, net: null, up: null };   // net: could we reach the relay; up: is the computer connected to it
async function checkWay() {
  const m = hello && pcs()[hello.id];
  if (way.busy || !m || !m.away || Date.now() - way.at < 4000) return;
  way.busy = true; const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 4000);
  try {
    const u = new URL(m.away), r = await (await fetch(u.origin + '/relay/up?id=' + u.pathname.split('/').pop(), { signal: ctl.signal, cache: 'no-store' })).json();
    way.net = true; way.up = typeof r.up === 'boolean' ? r.up : null;
  } catch { way.net = false; way.up = null; }
  finally { clearTimeout(t); way.busy = false; way.at = Date.now(); }
}
const WAY_ICON = {
  phone: '<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/>',
  relay: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9"/>',
  wifi: '<path d="M12 20h.01"/><path d="M2 8.82a15 15 0 0 1 20 0"/><path d="M5 12.859a10 10 0 0 1 14 0"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/>',
};
const MARK = { ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', bad: '<path d="M7 7l10 10M17 7L7 17"/>', what: '<path d="M7 12h10"/>' };
function drawWay() {
  const off = navigator.onLine === false, over = viaRelay();
  const rows = [
    ['phone', 'This phone', off ? 'bad' : 'ok', off ? 'Offline' : 'Working'],
    over ? ['relay', 'Relay', off ? 'what' : way.net === false ? 'bad' : way.net ? 'ok' : 'what', off ? 'Can’t check' : way.net === false ? 'No answer' : way.net ? 'Working' : 'Checking…']
      : ['wifi', 'Wi‑Fi link', !off && way.up ? 'bad' : 'what', !off && way.up ? 'Not getting through' : 'Can’t tell'],
    ['pc', hello ? nameOf(hello) : 'Your PC', off ? 'what' : way.up ? 'ok' : over && way.net !== true ? 'what' : 'bad', off || (over && way.net !== true) ? 'Can’t check' : way.up ? 'On and online' : way.up === false ? 'Off or offline' : 'No answer'],
  ];
  const key = JSON.stringify(rows), ol = $('#olPath'); if (ol.dataset.key === key) return; ol.dataset.key = key;
  ol.innerHTML = rows.map(([icon, , state]) => `<li class="${state}"><span class="node">${icon === 'pc' ? osIcon(hello ? osOf(hello) : 'win') : `<svg viewBox="0 0 24 24" aria-hidden="true">${WAY_ICON[icon]}</svg>`}<i><svg viewBox="0 0 24 24" aria-hidden="true">${MARK[state]}</svg></i></span><b></b><small></small></li>`).join('');
  rows.forEach(([, name, , text], i) => { ol.children[i].querySelector('b').textContent = name; ol.children[i].querySelector('small').textContent = text; });
}
function paintOffline(full) {
  const phoneOff = navigator.onLine === false;
  const seen = Number(localStorage.getItem('pdSeen')) || 0;
  $('#offline').classList.toggle('full', full);
  $('#olMore').hidden = !full;
  $('#olTitle').textContent = phoneOff ? 'Your phone is offline' : full ? `Can't reach your ${pcKind()}` : `Reconnecting to your ${pcKind()}…`;
  $('#olSub').textContent = phoneOff ? 'Turn on Wi‑Fi on the phone.'
    : (seen ? `Last connected ${ago(Date.now() - seen)} ago · ` : '') + 'Trying again by itself';
  if (!full) return;
  checkWay(); drawWay();
  const pc = hello && hello.pc ? `“${nameOf(hello)}”` : 'your PC', mac = pcKind() === 'Mac';
  $('#olFind').textContent = `Find my ${pcKind()}`;
  if (viaRelay()) {
    $('#olSteps').innerHTML = [`Is ${pc} on and awake, and connected to the internet?`, 'Is “Use away from home” still on? It’s on the ' + pcKind() + '’s Phone Deck page.']
      .map(t => `<li>${t}</li>`).join('');
    if (!conn.finding) $('#olNote').textContent = conn.note || '';
    return;
  }
  // the computer is fine and only this network is in the way: say just that
  const lost = way.up === true && !phoneOff, hasAway = !!(hello && pcs()[hello.id] && pcs()[hello.id].away);
  $('#olAway').hidden = !hasAway || way.up === false;   // the computer isn't on the relay either: that way is closed too
  $('#olAway').classList.toggle('primary', lost); $('#olAway').classList.toggle('ghost', !lost);
  $('#olRetry').classList.toggle('primary', !lost); $('#olRetry').classList.toggle('ghost', lost);
  $('#olSteps').innerHTML = lost ? `<li>Join the same Wi‑Fi as ${pc}. Mobile data, guest networks and VPNs don't reach it.</li>` : [
    ...[`Is this phone on the same Wi‑Fi as ${pc}? Not mobile data, a guest network or a VPN.`,
      `Is ${pc} on and awake? A sleeping ${pcKind()} can't hear the phone.`][way.up === false ? 'reverse' : 'slice'](),
    mac ? 'Is Phone Deck running? Look for its icon in the menu bar, at the top right.' : 'Is Phone Deck running? Look for its icon in the tray by the clock.',
  ].map(t => `<li>${t}</li>`).join('');
  if (!conn.finding) $('#olNote').textContent = conn.note || (lost || way.up === false ? '' : hasAway ? 'On another network? “Connect over the internet” works from anywhere.'
    : `If your router gave the ${pcKind()} a new address, “Find my ${pcKind()}” moves this page to it. To connect from any network, turn on “Use away from home” on the ${pcKind()}’s Phone Deck page.`);
}
$('#olRetry').onclick = () => {
  haptic(10);
  $('#olTitle').textContent = 'Trying now…';
  clearTimeout(conn.retry);
  if ($('#deck').hidden) start(); else listen();
};
$('#olFind').onclick = findPC;
addEventListener('online', () => { if (conn.online === false) { paintOffline(!$('#olMore').hidden); $('#olRetry').click(); } });
addEventListener('offline', () => { if (conn.online !== false) setOnline(false); });

// ask one address "are you my PC?"; answers within ms on a home network
async function probe(base, ms = 1500) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const h = await (await fetch(base + '/api/hello', { signal: ctl.signal, cache: 'no-store' })).json();
    return h && h.app === 'phone-deck' && (!hello || h.id === hello.id) ? h : null;
  } catch { return null; } finally { clearTimeout(t); }
}
function moveTo(base, how) {
  $('#olTitle').textContent = 'Found your PC';
  $('#olSub').textContent = how;
  // carry the pairing and this phone's settings to the new address (each address keeps its own storage)
  const keep = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('pd')) keep[k] = localStorage.getItem(k); }
  keep.pdMoved = '1';
  setTimeout(() => { location.href = base + '/#carry=' + encodeURIComponent(JSON.stringify(keep)); }, 600);
}
async function findPC() {
  if (conn.finding) return;
  conn.finding = true; haptic(10);
  $('#olFind').disabled = $('#olRetry').disabled = true;
  const done = msg => { conn.note = msg; conn.finding = false; $('#olFind').disabled = $('#olRetry').disabled = false; if (msg) $('#olNote').textContent = msg; };
  const here = location.hostname;
  // 1. by name: survives any change of address
  const name = hello && hello.name;
  if (name && name !== here) {
    $('#olNote').textContent = `Looking for ${name}…`;
    const h = await probe(`http://${name}:${PORT}`, 2500);
    if (h) return moveTo(`http://${name}:${PORT}`, `Found it by name: ${name}`);
  }
  // 2. every address on this Wi-Fi (the last one the PC had tells us which network)
  const last = isIP(here) ? here : hello && hello.ip;
  if (!last || !isIP(last)) return done("Couldn't find your PC by name. Pair again: on the PC, open Phone Deck from the tray and scan the QR code.");
  const net = last.split('.').slice(0, 3).join('.');
  const all = []; for (let i = 1; i < 255; i++) if (`${net}.${i}` !== here) all.push(`${net}.${i}`);
  let checked = 0, found = null;
  const worker = async () => {
    while (all.length && !found) {
      const ip = all.shift();
      const h = await probe(`http://${ip}:${PORT}`);
      checked++;
      if (h && !found) found = ip;
      $('#olNote').textContent = `Looking on this Wi‑Fi… ${Math.round(checked / 2.53)}%`;
    }
  };
  await Promise.all(Array.from({ length: 24 }, worker));
  if (found) return moveTo(`http://${found}:${PORT}`, `It's now at ${found}`);
  done(navigator.onLine === false ? 'The phone is offline. Turn on Wi‑Fi and try again.'
    : "Couldn't find your PC on this Wi‑Fi. Check the three things above, then tap Try again.");
}

// arriving from another address: take the pairing and settings along
(function takeCarry() {
  const m = location.hash.match(/^#carry=(.+)$/);
  if (!m) return;
  try {
    const { pdPCs, pdGone, ...data } = JSON.parse(decodeURIComponent(m[1]));
    for (const [k, v] of Object.entries(data)) if (k.startsWith('pd')) localStorage.setItem(k, v);
    mergePCs(JSON.parse(pdPCs || '{}'), JSON.parse(pdGone || '{}'));
  } catch {}
  history.replaceState(null, '', location.pathname);
  token = localStorage.getItem('pdToken') || null;
  if (!token) localStorage.removeItem('pdToken');
  hello = JSON.parse(localStorage.getItem('pdHello') || 'null');
})();

// When this page was opened by number (e.g. 192.168.1.23) and the PC also answers by name,
// offer the name once: a home-screen shortcut made from the name keeps working when the number changes.
async function offerName() {
  if (localStorage.getItem('pdMoved') === '1') {
    localStorage.removeItem('pdMoved');
    if (viaRelay()) return showTip(`Connected over the internet. To keep Phone Deck on your phone, open the browser menu and choose “Install app”. It works from anywhere.`);
    if (!isIP(location.hostname)) return showTip(`Now connected by name (${location.hostname}). If you use a home-screen shortcut, add this page again so the shortcut keeps working when the PC's address changes.`);
    return;
  }
  if (!isIP(location.hostname) || !hello || !hello.name || localStorage.getItem('pdNameAsked')) return;
  const base = `http://${hello.name}:${PORT}`;
  if (!(await probe(base, 2500))) return;      // this phone can't use names on this network: stay on the number
  localStorage.setItem('pdNameAsked', '1');
  showTip(`Use your PC's name (${hello.name}) instead of its number, so the deck still finds it if the address changes?`, 'Switch', () => moveTo(base, 'Switching to the name'));
}
function showTip(text, action, fn) {
  $('#tipClose').onclick = () => { $('#tip').hidden = true; };
  $('#tipText').textContent = text;
  $('#tipGo').hidden = !action; if (action) { $('#tipGo').textContent = action; $('#tipGo').onclick = () => { $('#tip').hidden = true; fn(); }; }
  $('#tip').hidden = false;
}
$('#tipClose').onclick = () => { $('#tip').hidden = true; };

// ---------- model helpers ----------
// Home: the apps used most on the PC, ranked by the PC. Tap one to open it there (or bring it forward).
const HOME = '__home';
let homeApps = null, homeTools = [], homeAt = 0;
// Some programs report a file name, a version or nothing: make it something to read
function appLabel(a) {
  let n = ((a.name || '').trim() || a.app).replace(/\.(root|exe|app)$/i, '').replace(/\s+v?\d+(\.\d+)+$/, '').replace(/(\S\s+\S.*)\s+Host$/, '$1');
  if (!/\s/.test(n)) { n = n.replace(/\./g, ' '); if (n.length > 12) n = n.replace(/([a-z])([A-Z])/g, '$1 $2'); }
  return n[0].toUpperCase() + n.slice(1);
}
function homePage() {
  const buttons = (homeApps || []).map(a => ({ id: 'app:' + a.app, label: appLabel(a), img: a.icon, icon: 'app-window', color: 'slate', launch: a.app }));
  if (homeApps) buttons.push({ id: 'trackpad', label: 'Trackpad', icon: 'mouse-pointer-2', color: 'blue', pad: true }, { id: 'console', label: 'Console', icon: 'sliders-vertical', color: 'purple', fn: 'console' });
  if (homeApps && live.claude) buttons.push({ id: 'claude', label: 'Claude', kind: 'status', source: 'claude', color: 'slate' });
  if (homeApps) buttons.push({ id: 'share', label: 'Phone ⇄ PC', icon: 'arrow-left-right', color: 'purple', folder: true, buttons: [
    { id: 'voice', label: 'Talk to type', icon: 'mic', color: 'purple', fn: 'voice' },
    { id: 'clip-send', label: 'Send clipboard', icon: 'clipboard-paste', color: 'blue', fn: 'clipSend' },
    { id: 'clip-get', label: 'Get PC clipboard', icon: 'clipboard-copy', color: 'blue', fn: 'clipGet' },
    { id: 'drop', label: 'Send files', icon: 'file-up', color: 'green', fn: 'drop' },
  ] });
  if (homeApps && homeTools.length) buttons.push({ id: 'pc-tools', label: 'PC', icon: 'power', color: 'slate', folder: true, buttons: [
    { id: 'pc-stats', label: 'PC stats', kind: 'status', source: 'stats', color: 'slate' }, { id: 'pc-awake', label: 'Keep awake', kind: 'status', source: 'awake', color: 'slate' },
    ...(homeTools.some(t => /^pc:/.test(t.do)) ? [['dark', 'Dark mode'], ['quiet', 'Do not disturb'], ['sound', 'Sound output']].map(([source, label]) => ({ id: 'pc-' + source, label, kind: 'status', source, color: 'slate' })) : [])].concat(homeTools.map(t => ({ id: 'tool:' + t.label, ...t }))) });
  for (const f of buttons) if (f.folder) f.buttons = arranged(f.id, f.buttons);
  return { id: HOME, name: 'Home', buttons };
}
// The deck makes Home's folders itself, so what is yours is kept beside them: the order and the sizes, by button.
// Buttons a later version adds go last, and ones it drops are skipped.
function arranged(id, list) {
  const mine = cfg && cfg.arrange && cfg.arrange[id]; if (!Array.isArray(mine)) return list;
  const at = new Map(mine.map(([key, size], n) => [key, { n, size }])), place = b => at.has(b.id) ? at.get(b.id).n : 1e6;
  return list.map(b => { const a = at.get(b.id); return a && a.size ? { ...b, size: a.size } : b; }).sort((a, b) => place(a) - place(b));
}
async function loadHome(force) {
  if (!force && homeApps && Date.now() - homeAt < 30000) return;
  homeAt = Date.now();
  try { const r = await api('/api/apps'); homeApps = r.apps; homeTools = r.tools || []; } catch { homeApps = homeApps || []; }
  if (pinned === HOME && !anyDialogOpen() && !swiping()) render();
}
async function launch(t, b) {
  haptic(12); t.classList.add('sent'); setTimeout(() => t.classList.remove('sent'), 250);
  try {
    await api('/api/launch', { app: b.launch });
    pinned = null; localStorage.removeItem('pdPinned'); path = []; enterDir = 'in'; // follow the app that just came forward
    tourSaw('launch');
    setTimeout(render, 350);
  } catch (e) {
    haptic([40, 40, 40]); t.classList.add('fail'); setTimeout(() => t.classList.remove('fail'), 600);
    toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message);
  }
}
async function hideFromHome(b) {
  if (!confirm(`Take ${b.label} off Home?`)) return;
  try { await api('/api/apps/hide', { app: b.launch }); await loadHome(true); render(); } catch (e) { toast(e.message); }
}
// ---------- meeting mode: while a call is on, a page with one big microphone key and the app's own keys ----------
const CALL = '__call';
let callSeen = 0, callFrom = HOME;
function callPage() {
  const c = live.call;
  return { id: CALL, name: `${c.name} call`, buttons: [
    { id: 'call-mic', label: 'Microphone', kind: 'status', source: 'mic', color: 'slate', size: dims().cols > 2 ? '3x2' : '2x2' },
    // the app has a mute of its own, which can't be read: say whose it is, so it isn't taken for the big key
    ...c.buttons.map((b, i) => ({ id: 'call' + i, ...b, call: true, ...(/^mute$/i.test(b.label) ? { label: `Mute in ${c.name.replace('Google ', '')}`, color: 'slate' } : {}) })),
  ] };
}
function followCall() {
  const c = live.call;
  if (c && c.at !== callSeen) {
    callSeen = c.at;
    if (!settings.meet || editing || sizing || swiping() || anyDialogOpen() || $('#console')) return;
    if (pinned !== CALL) callFrom = pinned;
    pinned = CALL; path = []; enterDir = 'in';
    $('#clock').hidden = true; wake();
  } else if (!c && pinned === CALL) { pinned = callFrom; path = []; enterDir = 'out'; }
}
function currentPage() {
  if (sizing && sizing.page) return sizing.page;   // Home is made afresh each time; while something moves on it, it has to stay the same
  if (pinned === CALL) { if (live.call) return callPage(); pinned = callFrom; }
  if (pinned === HOME) { loadHome(); return homePage(); }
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
  $('#appName').textContent = pinned === HOME ? 'Home' : pinned === CALL ? `In a ${live.call ? live.call.name : ''} call` : pinnedPage ? `Pinned: ${pinnedPage.name}` : (live.app ? `In front: ${live.app}` : 'Connecting…');
}

let tabShown = '', tabSig = '', tabCfg = null;
function renderTabs(page) {
  const tabs = $('#tabs'), at = tabs.scrollLeft;
  // rebuilt only when something in it changed: replacing the tab under a finger would stop the swipe
  const sig = [pinned, page && page.id, !!live.call, editing, ...cfg.pages.map(p => p.id + p.name)].join('|');
  if (sig === tabSig && cfg === tabCfg) return;
  tabSig = sig; tabCfg = cfg;
  tabs.innerHTML = '';
  const mk = (text, cls, onTap, onLong) => {
    const b = document.createElement('button');
    b.textContent = text; b.className = cls;
    bindPress(b, { onTap, onLong });
    tabs.append(b);
    return b;
  };
  mk('Home', pinned === HOME ? 'on' : '', () => { pin(HOME); loadHome(true); });
  if (live.call) mk('Call', pinned === CALL ? 'on' : '', () => { if (pinned !== CALL) callFrom = pinned; pinned = CALL; path = []; render(); });
  mk('Auto', pinned ? '' : 'on', () => { pinned = null; localStorage.removeItem('pdPinned'); path = []; render(); });
  mk('Console', '', () => showConsole(true));
  for (const p of cfg.pages) {
    const isOn = page && page.id === p.id;
    const cls = (pinned && isOn ? 'on' : '') + (!pinned && isOn ? ' auto' : '');
    mk(p.name, cls,
      () => editing ? openPageEditor(p) : pin(p.id),
      () => openPageEditor(p));
  }
  if (editing) mk('＋ Page', 'add', () => openPageEditor(null));
  const active = tabs.querySelector('.on, .auto');
  // stay where the finger left it; only a change of page brings its tab into view
  tabs.scrollLeft = at;
  const now = active ? active.textContent : '';
  if (active && now !== tabShown) tabs.scrollLeft = active.offsetLeft - (tabs.clientWidth - active.offsetWidth) / 2;
  tabShown = now;
}
function pin(id) { pinned = id; localStorage.setItem('pdPinned', id); path = []; render(); }

// items: { b, i, wide } in list order, or { add }. Gives screens of placed items: each gets r, c, w, h.
function pack(items, cols, rows, withBack) {
  const sizeOf = it => {
    if (it.add) return [1, 1];
    if (it.wide) return [cols, 1];
    const [w, h] = (it.b.size || '1x1').split('x').map(Number);
    return [Math.min(w || 1, cols), Math.min(h || 1, rows)];
  };
  const screens = [];
  let cur, occ;
  const fits = (r, c, w, h) => { if (r + h > rows || c + w > cols) return false; for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (occ[y][x]) return false; return true; };
  const put = (it, r, c, w, h) => { for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) occ[y][x] = true; Object.assign(it, { r, c, w, h }); cur.push(it); };
  const spot = (w, h) => { for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (fits(r, c, w, h)) return [r, c]; return null; };
  const newScreen = () => { cur = []; screens.push(cur); occ = Array.from({ length: rows }, () => Array(cols).fill(false)); if (withBack) put({ back: true }, 0, 0, 1, 1); };
  newScreen();
  for (const it of items) {
    const [w, h] = sizeOf(it);
    let at = spot(w, h);
    if (!at) { newScreen(); at = spot(w, h) || [0, 0]; }
    put(it, at[0], at[1], w, h);
  }
  return screens;
}
function render() {
  if (!cfg) return;
  renderStatus();
  renderNp();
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
  grid.style.setProperty('--cols', dims().cols);
  grid.style.setProperty('--rows', dims().rows);
  delete grid.append;
  grid.innerHTML = '';
  $('#editHint').hidden = !editing;
  levelViews = [];

  // Pack the items into fixed screens of cols x rows. Each item has a size (1x1, 2x1, 1x2, 2x2);
  // sliders and dials take a whole row. Items go in list order into the first free spot of the
  // current screen; when one does not fit, a new screen starts.
  const { cols, rows } = dims();
  const items = list.map((b, i) => ({ b, i, wide: b.kind === 'slider' || b.kind === 'dial' }));
  const isHome = page.id === HOME, isFixed = isHome || page.id === CALL;   // pages the deck makes itself can't be edited
  const inHomeFolder = isHome && path.length > 0;   // but the buttons in Home's folders can be moved and resized
  const hold = i => (isFixed ? inHomeFolder : !editing) ? () => startSizing(list, i, tapAt, inHomeFolder ? page : null) : null;
  if (editing && !isFixed) items.push({ add: true });
  const screens = pack(items, cols, rows, path.length > 0);
  // a hole at the end of a row goes to the button before it (not while editing, where the holes are places to drop)
  if (!editing && !sizing && !isFixed) for (const sc of screens) {
    const taken = (r, c) => sc.some(it => r >= it.r && r < it.r + it.h && c >= it.c && c < it.c + it.w);
    for (const it of sc) if (!it.back) while (it.c + it.w < cols && Array.from({ length: it.h }, (_, k) => it.r + k).every(r => !taken(r, it.c + it.w))) it.w++;
  }
  const where = page.id + '/' + path.join('.');
  if (where !== screenOf) { screenOf = where; screen = 0; }
  screenCount = screens.length;
  screenItems = screens.map(sc => sc.filter(it => !it.back && !it.add).map(it => it.i));
  // rows nothing uses are given to the others, so the buttons get bigger (while editing, the whole grid shows)
  gridRows = editing ? rows : Math.max(1, ...screens.flat().map(it => it.r + it.h));
  grid.style.setProperty('--rows', gridRows);
  screen = Math.min(screen, screenCount - 1);
  if (sizing) { const k = screens.findIndex(sc => sc.some(it => it.i === sizing.i && !it.back && !it.add)); if (k >= 0) { screen = k; const { r, c, w, h } = screens[k].find(it => it.i === sizing.i && !it.back && !it.add); sizing.at = { s: k, r, c, w, h }; } }   // it can move to another screen as it grows

  const place = (el, it) => { it.el = el; el.style.gridColumn = `${it.c + 1} / span ${it.w}`; el.style.gridRow = `${it.r + 1} / span ${it.h}`; if (it.w > 1 || it.h > 1) el.classList.add('big'); if (it.w > 2 && it.h === 1 && !/ (live|wide) /.test(el.className + ' ')) el.classList.add('across'); el.style.setProperty('--i', it.r + it.c); return el; };
  // while laying out this screen, everything appended to the grid goes onto its packed cells
  let curIt;
  grid.append = el => Element.prototype.append.call(grid, place(el, curIt));
  for (const it of screens[screen]) {
    curIt = it;
    if (it.back) {
      const back = tile({ icon: 'arrow-left', label: 'Back', color: 'back' });
      bindPress(back, { onTap: () => { enterDir = 'out'; path.pop(); render(); } });
      grid.append(back); continue;
    }
    if (it.add) {
      const add = tile({ icon: 'plus', label: path.length ? 'Add here' : 'Add button', color: 'add' });
      bindPress(add, { onTap: () => openEditor(list, -1) });
      grid.append(add); continue;
    }
    const { b, i } = it;
    if (b.pad) {
      const t = tile(b);
      bindPress(t, { onTap: openPad });
      grid.append(t); continue;
    }
    if (b.fn) {
      const t = tile(b); t.dataset.i = i;
      bindPress(t, { onTap: () => { haptic(10); CLIENT[b.fn](t); }, onLong: hold(i) });
      grid.append(t); continue;
    }
    if (b.launch) {
      const t = tile(b);
      bindPress(t, { onTap: () => launch(t, b), onLong: () => hideFromHome(b) });
      grid.append(t); continue;
    }
    if (b.kind === 'slider') { grid.append(sliderTile(b, list, i)); continue; }
    if (b.kind === 'dial') { grid.append(dialTile(b, list, i)); continue; }
    const t = b.kind === 'status' ? statusTile(b) : tile(b);
    t.dataset.i = i;
    if (editing && !isFixed) {
      const rz = document.createElement('button');
      rz.className = 'rz'; rz.setAttribute('aria-label', 'Change size');
      rz.addEventListener('pointerdown', e => e.stopPropagation());
      rz.onclick = e => { e.stopPropagation(); startSizing(list, i); };
      t.append(rz);
    }
    bindPress(t, {
      onTap: () => {
        if (editing && !isFixed) return openEditor(list, i);
        if (b.folder) { haptic(10); enterDir = 'in'; path.push(i); render(); return; }
        if (b.kind === 'toggle') return pressToggle(t, b);
        if (b.kind === 'status') return pressStatus(t, b);
        press(t, b, page);
      },
      onLong: hold(i),
      drag: editing && !isFixed ? { list, i } : null,
    });
    grid.append(t);
  }

  delete grid.append;
  joinKeys(screens[screen], cols, gridRows);
  if (isHome && !list.length) {
    const note = document.createElement('p');
    note.className = 'homeEmpty';
    note.textContent = homeApps ? 'Use your PC for a while. The apps you use most will show up here.' : 'Loading your apps…';
    grid.append(note);
  }
  // staggered entrance whenever a different set of buttons comes on screen (not on every refresh)
  const shownKey = [where, screen, editing, dims().cols, dims().rows].join('|');
  if (shownKey !== lastShown) {
    lastShown = shownKey;
    grid.dataset.dir = enterDir; enterDir = 'fade';
    grid.classList.remove('enter'); void grid.offsetWidth; grid.classList.add('enter'); enterAt = Date.now();
  } else if (sizing || Date.now() - enterAt > 1000) grid.classList.remove('enter');
  fitGrid();
  // in and out of a folder: the buttons spread from (or gather around) the one that was tapped
  if (grid.classList.contains('enter') && /^(in|out)$/.test(grid.dataset.dir) && tapAt && Date.now() - tapAt.t < 900) {
    const g = grid.getBoundingClientRect(), k = grid.dataset.dir === 'in' ? .55 : -.12;
    grid.style.transformOrigin = `${tapAt.x - g.left}px ${tapAt.y - g.top}px`;
    for (const el of grid.children) {
      const dx = tapAt.x - g.left - (el.offsetLeft - grid.offsetLeft + el.offsetWidth / 2), dy = tapAt.y - g.top - (el.offsetTop - grid.offsetTop + el.offsetHeight / 2);
      el.style.setProperty('--fx', (dx * k).toFixed(0) + 'px'); el.style.setProperty('--fy', (dy * k).toFixed(0) + 'px');
      el.style.setProperty('--i', (Math.hypot(dx, dy) / 110).toFixed(2));
    }
  }
  $('#pageName').textContent = path.length ? folderNames(page, path).at(-1) : page.name;
  const dots = $('#dots');
  dots.hidden = screenCount < 2;
  // kept from one drawing to the next, so the mark can slide from the old place to the new one
  while (dots.children.length > screenCount) dots.lastChild.remove();
  while (dots.children.length < screenCount) { const d = document.createElement('button'), k = dots.children.length; d.onclick = () => { if (k === screen) return; enterDir = k > screen ? 'r' : 'l'; screen = k; haptic(6); render(); }; dots.append(d); }
  [...dots.children].forEach((d, k) => { d.className = k === screen ? 'on' : ''; d.setAttribute('aria-label', `Screen ${k + 1} of ${screenCount}`); });
  dots.style.setProperty('--at', screen); dots.style.setProperty('--n', screenCount);
  refreshLevels();
  if (sizing) placeSizer();
}

// For the light look: keys next to each other form one keypad, round only where nothing adjoins; screens keep a little distance.
function joinKeys(items, cols, rows) {
  const at = new Map(), isKey = it => it && !it.wide && !it.add && !(it.b && it.b.kind === 'status' && (!/^(awake|dark|quiet|sound|mic)$/.test(it.b.source) || it.b.id === 'call-mic'));
  for (const it of items) for (let r = it.r; r < it.r + it.h; r++) for (let c = it.c; c < it.c + it.w; c++) at.set(r + ',' + c, it);
  const key = (r, c) => isKey(at.get(r + ',' + c)), near = new Set();
  for (const it of items) if (it.el && !isKey(it)) {   // the lines where a screen meets a key
    const { r, c, w, h } = it;
    for (let x = c; x < c + w; x++) { if (key(r - 1, x)) near.add('t' + r); if (key(r + h, x)) near.add('b' + (r + h - 1)); }
    for (let y = r; y < r + h; y++) { if (key(y, c - 1)) near.add('l' + c); if (key(y, c + w)) near.add('r' + (c + w - 1)); }
  }
  for (const it of items) {
    if (!it.el) continue;
    if (!isKey(it)) it.el.classList.toggle('level', it.h === 1 && items.some(o => o !== it && o.r <= it.r && o.r + o.h > it.r && isKey(o)));
    const { r, c } = it, b = r + it.h - 1, e = c + it.w - 1;
    if (isKey(it)) {
      const corner = (y, x, dy, dx) => key(y + dy, x) || key(y, x + dx) ? '4px' : '16px';
      it.el.style.setProperty('--kr', [corner(r, c, -1, -1), corner(r, e, -1, 1), corner(b, e, 1, 1), corner(b, c, 1, -1)].join(' '));
    } else {
      // everything along one line keeps the same distance, so neighbouring screens stay level
      const gap = (side, line, inside) => !inside ? '-1px' : near.has(side + line) ? '8px' : '5px';
      it.el.style.setProperty('--mg', [gap('t', r, r > 0), gap('r', e, e < cols - 1), gap('b', b, b < rows - 1), gap('l', c, c > 0)].join(' '));
    }
  }
}

// ---------- arrange: hold a button, then drag it to move it, or its corner to resize it. The others make room. ----------
let sizing = null;      // { list, i, before: the order and size it had, drag }
let screenItems = [];   // which buttons (by index) are on each screen of the page
const sizeOfB = b => (b.size || '1x1').split('x').map(Number);
const isWide = b => b.kind === 'slider' || b.kind === 'dial';
const slotOf = t => { const g = $('#grid'), r = g.getBoundingClientRect(); return { x: r.left + t.offsetLeft - g.offsetLeft, y: r.top + t.offsetTop - g.offsetTop, w: t.offsetWidth, h: t.offsetHeight }; };
const tilesNow = () => [...document.querySelectorAll('#grid > .tile[data-i]')];
// from: the finger that is still down after the hold, so one movement can hold and move
// page: for a folder on Home, the page it is on
function startSizing(list, i, from, page) {
  if (sizing) return;
  sizing = { list, i, before: list.slice(), was: list[i].size, page, folder: page ? listAt(page, path.slice(0, -1))[path.at(-1)].id : null };
  $('#szEdit').textContent = page ? 'Reset' : 'Edit'; $('#szEdit').hidden = !!page && !(cfg.arrange || {})[sizing.folder];
  $('#sizer').hidden = false; $('#szGrip').hidden = $('#szNow').hidden = isWide(list[i]); document.body.classList.add('sizing');
  enterDir = 'fade'; wake(); render();
  if (from && sizing) { try { $('#sizer').setPointerCapture(from.id); grab(from.x, from.y); } catch {} }   // already lifted: nothing to follow
}
function stopSizing() {
  if (!sizing) return;
  const { list, before, was, i, folder } = sizing;
  szEnd();
  sizing = null; $('#sizer').hidden = true; document.body.classList.remove('sizing');
  if (list[i] && (list[i].size !== was || list.some((b, k) => b !== before[k]))) {
    if (folder) cfg.arrange = { ...cfg.arrange, [folder]: list.map(b => b.size ? [b.id, b.size] : [b.id]) };
    saveCfg();
  } else render();
}
function placeSizer() {
  const t = $(`#grid > .tile[data-i="${sizing.i}"]`);
  if (!t) return stopSizing();
  t.classList.add('sized');
  const s = slotOf(t), d = sizing.drag, box = $('#szBox').style, moving = d && d.moving;
  // on the move, the frame and the button follow the finger; its place in the grid waits below
  const x = moving ? d.fx : s.x, y = moving ? d.fy : s.y;
  t.style.transform = moving ? `translate(${x - s.x}px, ${y - s.y}px)` : '';
  box.left = x + 'px'; box.top = y + 'px'; box.width = s.w + 'px'; box.height = s.h + 'px';
  $('#szNow').textContent = sizeOfB(sizing.list[sizing.i]).join(' × ');
  // the dot goes to a corner that has room: on the left for a button at the right edge, on top for one at the bottom
  if (!d || !d.corner) {
    const { cols, rows } = dims(), a = sizing.at;
    sizing.left = (a.c > 0 || !!sizing.left) && (a.c + a.w >= cols || innerWidth - s.x - s.w < 40);
    sizing.top = (a.r > 0 || !!sizing.top) && (a.r + a.h >= rows || innerHeight - s.y - s.h < 60);
    $('#szGrip').className = (sizing.left ? 'l ' : '') + (sizing.top ? 't' : '');
  }
  // the bar sits under the button, or above it when there's no room
  const bar = $('#szBar'), bw = bar.offsetWidth, bh = bar.offsetHeight, below = s.y + s.h + 22, gap = sizing.top ? 28 : 14;
  bar.style.left = Math.max(12, Math.min(innerWidth - bw - 12, s.x + s.w / 2 - bw / 2)) + 'px';
  bar.style.top = (below + bh + 12 <= innerHeight ? below : s.y - bh - gap >= 8 ? s.y - bh - gap : innerHeight - bh - 16) + 'px';
}
// change the order or a size, and let the buttons that end up elsewhere glide there
function rearrange(change) {
  const { list } = sizing, was = new Map(tilesNow().map(t => [list[t.dataset.i], slotOf(t)])), on = screen;
  change(); haptic(10); render();
  if (!sizing || screen !== on || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const t of tilesNow()) {
    const a = was.get(list[t.dataset.i]), b = slotOf(t);
    if (!a || +t.dataset.i === sizing.i || (Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1)) continue;
    t.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
}
function slotTo(j) {
  if (j === sizing.i) return;
  rearrange(() => { const [b] = sizing.list.splice(sizing.i, 1); sizing.list.splice(j, 0, b); sizing.i = j; });
}
function grab(x, y) {
  const t = $(`#grid > .tile[data-i="${sizing.i}"]`), s = slotOf(t);
  sizing.drag = { x, y, gx: x - s.x, gy: y - s.y, moving: false };
}
$('#sizer').addEventListener('pointerdown', e => {
  if (e.target.closest('#szBar')) return;
  if (!e.target.closest('#szGrip, #szBox')) { stopSizing(); return; }
  if (!sizing || sizing.drag) return;
  $('#sizer').setPointerCapture(e.pointerId);
  if (!e.target.closest('#szGrip')) { grab(e.clientX, e.clientY); return; }
  const cs = getComputedStyle($('#grid')), px = n => parseFloat(cs.getPropertyValue(n)) || 100;
  sizing.drag = { corner: true, x: e.clientX, y: e.clientY, at: sizing.at, base: sizing.list.slice(), i: sizing.i, cw: px('--colw') + gridGap(), ch: px('--rowh') + gridGap() };
  $('#szBox').classList.add('held'); haptic(8);
});
$('#sizer').addEventListener('pointermove', e => {
  const d = sizing && sizing.drag; if (!d) return;
  if (d.corner) return pullCorner(e, d);
  if (!d.moving) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8) return;
    d.moving = true; $('#szBox').classList.add('held', 'moving'); $('#sizer').classList.add('moving');
  }
  d.fx = e.clientX - d.gx; d.fy = e.clientY - d.gy; d.px = e.clientX; d.py = e.clientY;
  placeSizer(); if (sizing) findPlace(d); if (sizing) atEdge(d);
});
// The corner opposite the dot stays where it is. Buttons are placed in list order, so growing to the left or
// upwards also means coming earlier in the list: every place in the list is tried, and the best one is used.
function pullCorner(e, d) {
  const { list } = sizing, b = d.base[d.i], { cols, rows } = dims(), a = d.at, fit = (n, max) => Math.max(1, Math.min(max, n));
  const dx = Math.round((e.clientX - d.x) / d.cw), dy = Math.round((e.clientY - d.y) / d.ch);
  const w = sizing.left ? fit(a.w - dx, a.c + a.w) : fit(a.w + dx, cols - a.c);
  const h = Math.min(4, sizing.top ? fit(a.h - dy, a.r + a.h) : fit(a.h + dy, rows - a.r));
  const next = `${w}x${h}`;
  if (next === (b.size || '1x1')) return;
  rearrange(() => {
    if (next === '1x1') delete b.size; else b.size = next;
    const c = sizing.left ? a.c + a.w - w : a.c, r = sizing.top ? a.r + a.h - h : a.r, rest = d.base.filter(x => x !== b);
    let best = null;
    const tryOrder = (order, moved) => {
      const at = order.indexOf(b), screens = pack(order.map((x, i) => ({ b: x, i, wide: isWide(x) })), cols, rows, path.length > 0);
      const n = screens.findIndex(sc => sc.some(it => it.i === at && !it.back)), it = screens[n].find(it => it.i === at && !it.back);
      const off = Math.abs(n - a.s) * 1000 + (Math.abs(it.r - r) + Math.abs(it.c - c)) * 10 + moved + Math.abs(at - d.i) / 100;
      if (!best || off < best.off) best = { off, order, j: at };
      return n === a.s && it.r === r ? c - it.c : 0;   // how many columns too far left
    };
    for (let j = 0; j <= rest.length; j++) {
      let order = [...rest.slice(0, j), b, ...rest.slice(j)], gap = tryOrder(order, 0);
      // too far left: small buttons that come later step in beside it, and hold it at its edge
      for (let n = 1; gap > 0 && n < cols; n++) {
        const at = order.indexOf(b), k = order.findIndex((x, i) => i > at && !isWide(x) && sizeOfB(x)[0] <= gap && sizeOfB(x)[1] <= h);
        if (k < 0) break;
        order = order.slice(); const [x] = order.splice(k, 1); order.splice(at, 0, x);
        gap = tryOrder(order, n);
      }
    }
    list.splice(0, list.length, ...best.order); sizing.i = best.j;
  });
}
// the finger is over another button: take its place. Over the free space at the end: go last on this screen
function findPlace(d) {
  const { list, i } = sizing, inside = s => d.px >= s.x && d.px <= s.x + s.w && d.py >= s.y && d.py <= s.y + s.h;
  let hit = null, end = 0;
  for (const t of tilesNow()) {
    const s = slotOf(t), k = +t.dataset.i; end = Math.max(end, s.y);
    if (inside(s)) { if (k === i) { d.last = null; return; } hit = k; }
  }
  if (hit === null) { const last = Math.max(...screenItems[screen]); if (d.py > end && last > i) slotTo(last); return; }
  if (list[hit] === d.last) return;   // it swapped with this one already: wait until the finger has left it
  d.last = list[hit]; slotTo(hit);
}
// held at the side of the phone: on to the next or previous screen
function atEdge(d) {
  const side = d.px > innerWidth - 22 ? 1 : d.px < 22 ? -1 : 0;
  if (side === d.side) return;
  d.side = side; clearTimeout(d.flip);
  if (!side || !screenItems[screen + side]) return;
  d.flip = setTimeout(() => {
    if (!sizing || sizing.drag !== d) return;
    const to = screenItems[screen + side]; if (!to) return;
    d.last = null; d.side = 0; enterDir = side > 0 ? 'r' : 'l';
    slotTo(side > 0 ? to[0] : to[to.length - 1]);
    if (sizing) atEdge(d);
  }, 600);
}
function szEnd() {
  $('#szBox').classList.remove('held', 'moving'); $('#sizer').classList.remove('moving');
  const d = sizing && sizing.drag; if (!d) return;
  clearTimeout(d.flip); delete sizing.drag;
  if (d.moving) haptic(12);
  if (d.moving || d.corner) placeSizer();   // back onto its place; the dot may now belong at another corner
}
$('#sizer').addEventListener('pointerup', szEnd); $('#sizer').addEventListener('pointercancel', szEnd);
$('#sizer').addEventListener('contextmenu', e => e.preventDefault());
$('#szDone').onclick = () => { haptic(8); stopSizing(); };
$('#szEdit').onclick = () => {
  const { list, i, folder } = sizing;
  if (!folder) { stopSizing(); openEditor(list, i); return; }
  const old = cfg.arrange; szEnd(); sizing = null; $('#sizer').hidden = true; document.body.classList.remove('sizing');
  cfg.arrange = { ...old }; delete cfg.arrange[folder]; haptic(8); saveCfg();
  toast('Back to the original order', () => { cfg.arrange = old; saveCfg(); });
};

// ---------- sliders ----------
let levelViews = [];      // { target, show } for sliders on screen
let lastShown = '', enterDir = 'fade', enterAt = 0; // entrance: l, r, in, out, fade
let screen = 0, screenCount = 1, screenOf = null; // which screen of the page is showing
let sliding = false;      // don't overwrite a slider while a finger is on it
const SLIDER_ICON = { volume: 'volume-2', brightness: 'sun' };
const sliderIcon = b => b.icon || SLIDER_ICON[b.target] || 'sliders-horizontal';
const notAvail = b => b.target === 'song' ? 'Nothing on' : b.target === 'brightness' ? 'Not available on this screen' : b.target.startsWith('app:') ? `${b.target.slice(4)} isn't playing` : 'Not available';

async function refreshLevels() {
  if (sliding || document.hidden) return;
  const targets = [...new Set(levelViews.map(v => v.target))];
  for (const target of targets) {
    try {
      const r = await api('/api/level?target=' + encodeURIComponent(target));
      levelViews.filter(v => v.target === target).forEach(v => v.show(r));
    } catch {}
  }
}
setInterval(refreshLevels, 4000);
document.addEventListener('visibilitychange', refreshLevels);
setInterval(() => { if (!sliding) document.querySelectorAll('.tile.slider').forEach(t => t._song && t._song()); }, 1000);

function sliderTile(b, list, i) {
  const t = document.createElement('div');
  t.className = 'tile wide slider ' + (b.color || 'slate');
  t.dataset.i = i;
  t.innerHTML = '<button class="sl-ic" type="button"></button><div class="sl-main"><div class="sl-top"><span class="lb"></span><span class="val">…</span></div><input type="range" min="0" max="100" step="1"></div>';
  const ic = t.querySelector('.sl-ic'), range = t.querySelector('input'), val = t.querySelector('.val');
  ic.innerHTML = '<span class="ic"></span>';
  const icInner = ic.firstChild;
  setIcon(icInner, sliderIcon(b));
  ic.setAttribute('aria-label', b.target === 'brightness' ? b.label : 'Mute ' + b.label);
  t.querySelector('.lb').textContent = b.label;
  range.setAttribute('aria-label', b.label);
  const mark = x => t.style.setProperty('--px', x);
  const paint = v => { // whole marks only: about 7px apart, spaced so the last one ends at the right edge
    const w = range.clientWidth, n = Math.round(w / 7);
    if (!n) { range.style.setProperty('--p', v + '%'); mark('-20px'); return; }
    const pitch = w / (n - 4 / 7);
    range.style.setProperty('--pitch', pitch + 'px');
    range.style.setProperty('--p', Math.max(1, Math.round(v / 100 * n)) * pitch + 'px');
    mark((Math.max(1, Math.round(v / 100 * n)) - 1) * pitch + 1 + 'px');
  };
  const show = r => {
    if (b.target === 'song') return showSong(r);
    const na = r.value < 0;
    t.classList.toggle('na', na);
    t.classList.toggle('muted', !!r.muted);
    if (b.target === 'volume' && !b.icon) setIcon(icInner, r.muted ? 'volume-x' : r.value < 34 ? 'volume-1' : 'volume-2');
    range.disabled = na || editing;
    if (na) { val.textContent = notAvail(b); paint(0); return; }
    if (!sliding) range.value = r.value;
    paint(r.value);
    val.textContent = r.muted ? 'Muted' : r.value + '%';
  };
  // the song: the slider is the track, and the number is the time
  const showSong = r => {
    const np = (live.status && live.status.np) || {}, len = np.title && np.len, at = r && r.drag !== undefined ? r.drag / 100 * len : npNow(np);
    t.classList.toggle('na', !len); range.disabled = !len || editing;
    setIcon(icInner, b.icon || (np.playing ? 'pause' : 'play'));
    if (!len) { val.textContent = np.title ? 'No length' : 'Nothing on'; paint(0); return; }
    const v = 100 * at / len;
    if (!sliding) range.value = v;
    paint(v); val.textContent = `${clock2(Math.floor(at))} / ${clock2(Math.round(len))}`;
  };
  if (b.target === 'song') { t._song = showSong; ic.setAttribute('aria-label', 'Play or pause'); range.step = '0.2'; }
  levelViews.push({ target: b.target, show });

  if (editing) {
    range.disabled = true;
    bindPress(t, { onTap: () => openEditor(list, i), drag: { list, i } });
    return t;
  }
  let lastSent = 0, timer, lastBuzz = -1;
  const send = v => api('/api/level', { target: b.target, value: v }).catch(e => toast(e.message));
  range.addEventListener('pointerdown', () => { sliding = true; });
  range.addEventListener('input', () => {
    const v = Number(range.value);
    if (b.target === 'song') { showSong({ drag: v }); return; }   // the music jumps once, when you let go
    show({ value: v, muted: false });
    const step = Math.floor(v / 10);
    if (step !== lastBuzz) { lastBuzz = step; haptic(4); }
    clearTimeout(timer);
    const wait = 70 - (Date.now() - lastSent);
    if (wait <= 0) { lastSent = Date.now(); send(v); }
    else timer = setTimeout(() => { lastSent = Date.now(); send(v); }, wait);
  });
  range.addEventListener('change', () => { clearTimeout(timer); send(Number(range.value)); sliding = false; });
  range.addEventListener('pointerup', () => setTimeout(() => { sliding = false; }, 400));
  bindPress(ic, {
    onTap: async () => {
      if (b.target === 'brightness') return;
      haptic(10);
      if (b.target === 'song') { try { await api('/api/press', { do: 'playpause' }); const np = live.status && live.status.np; if (np && np.title) { np.pos = npNow(np); np.at = Date.now(); np.playing = !np.playing; showSong(); } } catch (e) { toast(e.message); } return; }
      try { show(await api('/api/level', { target: b.target, mute: true })); } catch (e) { toast(e.message); }
    },
    onLong: () => startSizing(list, i, tapAt),
  });
  return t;
}

// ---------- dials: drag left/right, each notch sends one key ----------
const NOTCH = 24; // px of finger travel per step
function dialTile(b, list, i) {
  const t = document.createElement('div');
  t.className = 'tile wide dial ' + (b.color || 'slate');
  t.dataset.i = i;
  t.innerHTML = '<span class="dl-ic"><span class="ic"></span></span><div class="sl-main"><div class="sl-top"><span class="lb"></span><span class="dl-arrows"><span class="dl-arrow"><span class="ic lu"></span></span><span class="dl-arrow"><span class="ic lu"></span></span></span></div><div class="dl-rule"><div class="dl-ticks"></div></div></div>';
  t.querySelectorAll('.dl-arrow .ic').forEach((a, k) => setIcon(a, k ? 'chevron-right' : 'chevron-left'));
  setIcon(t.querySelector('.dl-ic .ic'), b.icon, 'move-horizontal');
  t.querySelector('.lb').textContent = b.label;
  t.setAttribute('role', 'group');
  t.setAttribute('aria-label', `${b.label}: drag or tap left and right`);
  if (editing) { bindPress(t, { onTap: () => openEditor(list, i), drag: { list, i } }); return t; }

  const ticks = t.querySelector('.dl-ticks');
  let chain = Promise.resolve(), queued = 0, offset = 0;
  const step = dir => {
    if (queued > 12) return; // don't pile up if the PC is slow
    queued++;
    haptic(5);
    t.classList.remove('nudge-l', 'nudge-r'); void t.offsetWidth; t.classList.add(dir > 0 ? 'nudge-r' : 'nudge-l');
    chain = chain.then(() => api('/api/press', { do: dir > 0 ? b.right : b.left })).catch(e => toast(e.message)).finally(() => { queued--; });
  };
  let sx, lastX, acc, moved, longTimer;
  t.addEventListener('pointerdown', e => {
    sx = lastX = e.clientX; acc = 0; moved = false;
    t.setPointerCapture(e.pointerId);
    t.classList.add('active');
    longTimer = setTimeout(() => { sx = undefined; t.classList.remove('active'); haptic(25); startSizing(list, i, { x: lastX, y: e.clientY, id: e.pointerId }); }, 600);
  });
  t.addEventListener('pointermove', e => {
    if (sx === undefined) return;
    const d = e.clientX - lastX; lastX = e.clientX;
    if (Math.abs(e.clientX - sx) > 6) { moved = true; clearTimeout(longTimer); t.classList.add('turning'); }
    acc += d; offset += d;
    ticks.style.setProperty('--o', offset + 'px');
    while (acc >= NOTCH) { acc -= NOTCH; step(1); }
    while (acc <= -NOTCH) { acc += NOTCH; step(-1); }
  });
  const end = cancelled => {
    if (sx === undefined) return;
    clearTimeout(longTimer);
    t.classList.remove('active', 'turning');
    if (!moved && !cancelled) {
      const r = t.getBoundingClientRect();
      const dir = sx - r.left > r.width / 2 ? 1 : -1;
      offset += dir * NOTCH; ticks.style.setProperty('--o', offset + 'px');   // the ruler takes the step too
      step(dir);
    }
    sx = undefined;
  };
  t.addEventListener('pointerup', () => end(false));
  t.addEventListener('pointercancel', () => end(true));
  t.addEventListener('contextmenu', e => e.preventDefault());
  return t;
}

function tile(b) {
  const t = document.createElement('button');
  const on = b.kind === 'toggle' && !!(live.toggles || {})[b.id];
  t.className = 'tile ' + (b.color || 'slate') + (b.folder ? ' folder' : '') + (b.kind === 'toggle' ? ' toggle' + (on ? ' on' : '') : '');
  t.innerHTML = '<span class="ic"></span><span class="lb"></span>';
  if (b.kind === 'toggle') {
    t.setAttribute('aria-pressed', on);
    t.insertAdjacentHTML('beforeend', '<span class="led" aria-hidden="true"></span>');
  }
  if (b.img) { t.classList.add('appicon'); const im = new Image(); im.onerror = () => { im.remove(); t.classList.remove('appicon'); setIcon(t.querySelector('.ic'), b.icon, 'circle'); }; im.onload = () => im.classList.toggle('pale', isPale(im)); im.src = b.img; im.alt = ''; t.querySelector('.ic').append(im); }
  else setIcon(t.querySelector('.ic'), b.icon, b.folder ? 'folder' : 'circle');
  t.setAttribute('aria-label', b.label); // keeps its name when labels are hidden
  t.querySelector('.lb').textContent = b.label;
  if (b.folder) {
    const n = document.createElement('span');
    n.className = 'badge'; n.textContent = (b.buttons || []).length;
    t.append(n);
  }
  return t;
}

// A live button shows something that changes: the time, a countdown, what's playing, the mic.
const timers = JSON.parse(localStorage.getItem('pdTimers') || '{}'); // label -> end time (ms)
function statusText(b) {
  const st = live.status || {};
  if (b.source === 'clock') {
    const d = new Date(), tz = b.zone ? { timeZone: b.zone } : {};
    const day = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', ...tz });
    return { big: d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', ...tz }), small: b.zone ? `${b.label}${day === d.toLocaleDateString([], { weekday: 'short', day: 'numeric' }) ? '' : ' · ' + day}` : day };
  }
  if (b.source === 'timer') {
    const mins = Number(b.minutes) || 5;
    const end = timers[b.label];
    if (!end) return { big: `${mins}:00`, small: 'Start', pct: 0 };
    const left = Math.max(0, Math.round((end - Date.now()) / 1000));
    if (!left) return { big: '0:00', small: 'Done', done: true, pct: 100 };
    return { big: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, small: 'Stop', run: true, pct: left / (mins * 60) * 100 };
  }
  if (b.source === 'pomodoro') return pomoText(b);
  if (b.source === 'weather') {
    const w = sky[placeKey(b)];
    if (!w) return { big: '…', small: b.label, idle: true };
    return { big: w.t + '°', small: `${w.today.hi}° / ${w.today.lo}°` };
  }
  if (b.source === 'dark' || b.source === 'quiet' || b.source === 'sound') {
    const names = { dark: 'Dark mode', quiet: 'Do not disturb', sound: 'Sound output' };
    if (!sw) return { big: '…', small: names[b.source], name: names[b.source], idle: true };
    if (b.source === 'sound') { const o = (sw.sounds || []).find(x => x.on); return { big: o ? o.name : 'None', small: names.sound, name: o ? o.name.replace(/(\S) (Speakers|Headphones|Headset)$/, '$1') : 'No sound output', idle: !o }; }
    const v = sw[b.source];
    if (v === undefined) return { big: '–', small: names[b.source], name: 'Not on this PC', idle: true };
    return { big: v ? 'On' : 'Off', small: names[b.source], name: b.source === 'dark' ? (v ? 'Dark mode' : 'Light mode') : v ? 'Quiet' : 'Alerts on', on: v };
  }
  if (b.source === 'batteries') {
    if (!batts) return { big: '…', small: 'Batteries', idle: true };
    const list = b.show ? batts.filter(x => x.name === b.show) : batts.slice(0, 4);
    if (!list.length) return { big: '–', small: b.show || 'No accessories', idle: true };
    if (list.length === 1) { const x = list[0]; return { big: x.pct + '%', small: x.name, pct: x.pct, hot: x.on && x.pct <= 15, idle: !x.on }; }
    return { rows: list.map(x => [x.name, x.pct + '%', x.pct, x.on ? x.pct <= 15 : 'away']) };
  }
  if (b.source === 'claude') {
    const all = (live.claude && live.claude.sessions) || [], n = st => all.filter(s => s.st === st).length, wait = n('wait') || ((live.claude && live.claude.asks) || []).length, work = n('work');
    if (!all.length && !wait) return { big: '–', small: 'Claude', name: 'Claude is closed', idle: true };
    return { big: String(wait || work), small: wait ? 'need you' : 'working', name: wait ? (wait === 1 ? '1 needs you' : wait + ' need you') : work ? work + ' working' : 'Claude is idle', on: !!wait };
  }
  if (b.source === 'awake') {
    const a = live.awake;
    if (!a) return { big: 'Off', small: 'Keep awake', name: 'Keep awake' };
    return { big: a.end ? mins2(Math.max(1, Math.ceil((a.end - Date.now()) / 60000))) : 'Awake', small: a.end ? 'Awake for' : 'Until you tap', name: a.end ? mins2(Math.max(1, Math.ceil((a.end - Date.now()) / 60000))) + ' left' : 'Awake', on: true };
  }
  if (b.source === 'temp') {
    if (!heat) return { big: '…', small: 'Temperature', idle: true };
    const all = HEAT.filter(k => heat[k.id]);
    if (!all.length) return { big: '–', small: 'No sensor', idle: true };
    // without its own sensor, a part shows the PC's overall temperature, and says so
    const top = all.reduce((a, k) => heat[k.id] > heat[a.id] ? k : a);
    const one = (b.show === 'pc' && top) || all.find(k => k.id === b.show) || (b.show && all.find(k => k.id === 'pc')) || (all.length === 1 && all[0]);
    if (one) return { big: heat[one.id] + '°', small: one.name, level: heatLevel(one), pct: heatPct(heat[one.id]) };
    if (b.show) return { big: '–', small: 'No sensor', idle: true };
    const t = heatTrace[all[0].id] || [];
    return { rows: [...all.map(k => [k.short, heat[k.id] + '°', heatPct(heat[k.id]), heatLevel(k)]), ['Trend', t.length > 1 ? `${Math.min(...t)}–${Math.max(...t)}°` : '', undefined, false, t]] };
  }
  if (b.source === 'stats') {
    const s = stats;
    if (!s) return { big: '…', small: 'PC stats', idle: true };
    if (b.show === 'mem') return { big: s.mem + '%', small: 'Memory', hot: s.mem >= 90, pct: s.mem };
    if (b.show === 'net') return { big: '↓ ' + rate(s.down), small: '↑ ' + rate(s.up) };
    if (b.show === 'batt') return s.batt < 0 ? { big: 'None', small: 'No battery', idle: true } : { big: s.batt + '%', small: s.ac ? 'Plugged in' : 'Battery', hot: s.batt <= 15 && !s.ac, pct: s.batt };
    if (b.show === 'cpu') return { big: s.cpu + '%', small: 'Processor', hot: s.cpu >= 90, pct: s.cpu };
    return { rows: [['CPU', s.cpu + '%', s.cpu, s.cpu >= 90], ['Mem', s.mem + '%', s.mem, s.mem >= 90], ['Net', rate(s.down)], ...(s.batt < 0 ? [] : [['Batt', s.batt + '%', s.batt, s.batt <= 15 && !s.ac]])] };
  }
  if (b.source === 'nowplaying') {
    const np = st.np || {};
    if (!np.title) return { big: 'Nothing on', small: 'Tap to play', idle: true };
    return { big: np.title, small: (np.artist || '') + (np.playing ? '' : ' · paused'), idle: !np.playing };
  }
  if (b.source === 'mic') {
    const m = st.mic;
    if (!m || m.level < 0) return { big: 'Mic', small: '…', name: 'Mic', idle: true };
    return { big: m.muted ? 'Muted' : 'Live', small: 'Microphone', name: m.muted ? 'Muted' : 'Mic on', on: !m.muted, live: !m.muted && !!live.call };
  }
  return { big: '–', small: b.label || 'Reload the page', idle: true };   // from a newer version than this page
}
const mins2 = m => m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ' ' + (m % 60) : ''}` : `${m} min`;
const gb = n => (n / 2 ** 30).toFixed(n >= 100 * 2 ** 30 ? 0 : 1);
const rate = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + ' MB/s' : Math.round(n / 1e3) + ' KB/s';

// Temperatures: like the stats, read only while they are on screen. A gauge runs from 30 to 100 degrees.
// White is normal, amber is warmer than a laptop usually gets, red is close to its limit.
const HEAT = [{ id: 'cpu', name: 'Processor', short: 'CPU', warm: 75, hot: 90 }, { id: 'gpu', name: 'Graphics', short: 'GPU', warm: 65, hot: 85 }, { id: 'ssd', name: 'SSD', short: 'SSD', warm: 50, hot: 65 }, { id: 'pc', name: 'PC', short: 'PC', warm: 75, hot: 90 }];
const heatLevel = k => heat[k.id] >= k.hot ? 'hot' : heat[k.id] >= k.warm ? 'warm' : '';
const heatPct = t => Math.max(2, Math.min(100, (t - 30) / 70 * 100));
let heat = null, heatBusy = false;
const heatTrace = {};   // the last 40 readings of each: about three minutes
async function readHeat() {
  if (heatBusy || document.hidden || !token || conn.online === false || !document.querySelector('.tile.live[data-src=temp]')) return;
  heatBusy = true;
  try {
    heat = await api('/api/temps');
    for (const k of HEAT) if (heat[k.id]) { const t = heatTrace[k.id] = heatTrace[k.id] || []; t.push(heat[k.id]); if (t.length > 40) t.shift(); }
    document.querySelectorAll('.tile.live[data-src=temp]').forEach(paintStatus);
  } catch {} finally { heatBusy = false; }
}
setInterval(readHeat, 4000);

// Weather: the server asks Open-Meteo at most every 15 minutes, and only for places on a button.
const SKY = [[[0], 'Clear', 'sun', 'moon'], [[1], 'Mostly clear', 'sun', 'moon'], [[2], 'Partly cloudy', 'cloud-sun', 'cloud-moon'], [[3], 'Cloudy', 'cloud'], [[45, 48], 'Fog', 'cloud-fog'],
  [[51, 53, 55, 56, 57], 'Drizzle', 'cloud-drizzle'], [[61, 80], 'Light rain', 'cloud-rain'], [[63, 81], 'Rain', 'cloud-rain'], [[65, 82], 'Heavy rain', 'cloud-rain-wind'], [[66, 67], 'Freezing rain', 'cloud-hail'],
  [[71, 85], 'Light snow', 'cloud-snow'], [[73, 77], 'Snow', 'cloud-snow'], [[75, 86], 'Heavy snow', 'snowflake'], [[95, 96, 99], 'Storm', 'cloud-lightning']];
const skyOf = code => SKY.find(x => x[0].includes(code)) || [[], 'Weather', 'cloud'];
const placeKey = b => b.place ? `${b.place.lat},${b.place.lon}` : '';
const sky = {};
let sw = null, batts = null;   // switches and accessory batteries, as last read
const shown = src => [...document.querySelectorAll(src.split(' ').map(x => `.tile.live[data-src=${x}]`).join(','))];
// ask for something only while a tile that shows it is on screen
function whileShown(src, ms, read) {
  let busy = false;
  const go = async () => {
    if (busy || document.hidden || !token || conn.online === false) return;
    const tiles = shown(src); if (!tiles.length) return;
    busy = true;
    try { await read(tiles); shown(src).forEach(paintStatus); } catch {} finally { busy = false; }
  };
  setInterval(go, ms);
  return go;
}
const readSky = whileShown('weather', 60000, async tiles => { for (const t of tiles) if (t._b.place) sky[placeKey(t._b)] = await api(`/api/weather?lat=${t._b.place.lat}&lon=${t._b.place.lon}`); });
const readSwitches = whileShown('dark quiet sound', 4000, async () => { sw = await api('/api/switches'); });
const readBatts = whileShown('batteries', 30000, async () => { batts = await api('/api/batteries'); });
const readMeter = whileShown('level', 300, async tiles => { const m = await api('/api/meter'); tiles.forEach(t => { t._m = m; }); });
const readNew = () => { readSky(); readSwitches(); readBatts(); readMeter(); };
document.addEventListener('visibilitychange', readNew);
function paintWeather(t) {
  const w = sky[placeKey(t._b)]; if (!w || t._sky === w) return;
  t._sky = w;
  const [, text, day, night] = skyOf(w.code);
  setIcon(t.querySelector('.ic'), t._b.icon || (w.day ? day : night || day));
  let d = t.querySelector('.wx'); if (!d) { d = document.createElement('span'); d.className = 'wx'; t.append(d); }
  t.classList.add('seen');
  d.innerHTML = '<span class="ic"></span><em></em><span class="d"><b></b><i></i><i></i></span>' + traceSvg(heatLine(w.hours.flatMap((v, i) => i < w.hours.length - 1 ? [0, 1, 2].map(k => v + (w.hours[i + 1] - v) * k / 3) : [v])), w.hours.length * 3 - 2, [0, 9]);
  setIcon(d.querySelector('.ic'), t._b.icon || (w.day ? day : night || day)); d.querySelector('em').textContent = w.t + '°'; d.querySelector('b').textContent = text;
  [t._b.place.name, `${w.today.hi}° / ${w.today.lo}°`].forEach((x, i) => { d.querySelectorAll('i')[i].textContent = x; });
  t.setAttribute('aria-label', `${t._b.place.name}: ${w.t}°, ${text}, ${w.today.hi}° to ${w.today.lo}°`);
}
// the sound coming out and the mic: the mic side moves only while an app on the PC is listening, Phone Deck never opens it
function paintMeter(t) {
  const m = t._m || { out: 0, mic: 0 }, lv = t.querySelector('.lv');
  if (!lv.querySelector('.vu')) lv.innerHTML = '<span class="vu"><i>Sound</i><u></u></span><span class="vu"><i>Mic</i><u></u></span>';
  // whole marks only, one every 7px; the square root lets quiet sounds show too
  [m.out, m.mic].forEach((v, i) => { const u = lv.querySelectorAll('.vu u')[i]; u.style.setProperty('--on', Math.round(Math.sqrt(Math.max(0, v) / 100) * u.clientWidth / 7) * 7 + 'px'); });
}
// a photo frame: one picture at a time, a new one every 20 seconds, the same one on every tile that shows them
const photoNow = list => list[Math.floor(Date.now() / 20000) % list.length];
function paintPhoto(t) {
  const list = t._b.photos || [], url = list.length ? photoNow(list) : '';
  t.classList.toggle('empty', !url);
  if (t._photo === url) return;
  t._photo = url; if (!url) return;
  const im = new Image(); im.className = 'cov'; im.alt = '';
  im.onload = () => { if (t._photo !== url) return; const old = [...t.querySelectorAll('.cov')]; t.prepend(im); old.forEach(o => { t.insertBefore(im, o.nextSibling); setTimeout(() => o.remove(), 900); }); };
  im.src = url;
}
// a short list to pick from
function choose(title, items, onPick) {
  $('#chTitle').textContent = title; const box = $('#chList'); box.innerHTML = '';
  for (const it of items) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pick' + (it.on ? ' on' : ''); b.setAttribute('aria-pressed', !!it.on);
    b.innerHTML = '<span class="ic"></span><span><b></b></span>'; setIcon(b.querySelector('.ic'), it.icon); b.querySelector('b').textContent = it.name;
    b.onclick = () => { $('#choose').close(); onPick(it); };
    box.append(b);
  }
  $('#choose').showModal();
}
const soundIcon = n => /head|ear|bud|airpod|liberty|wh-|enco/i.test(n || '') ? 'headphones' : /hdmi|display|tv|monitor|nvidia|amd/i.test(n || '') ? 'monitor' : 'speaker';

// PC stats: asked for only while a tile with them is on screen
let stats = null, statsBusy = false;
// the last 80 seconds of downloads, as a line; the scale is a square root, so quiet traffic still shows
const netTrace = Array(40).fill(0);
const netLine = () => { const top = Math.sqrt(Math.max(1e5, ...netTrace)); return netTrace.map(v => Math.sqrt(v) / top); };
// temperatures fill the height with at least 12 degrees, so a steady one stays a calm line
const heatLine = t => { const lo = Math.min(...t), hi = Math.max(...t), span = Math.max(12, hi - lo), from = (lo + hi - span) / 2; return t.map(v => (v - from) / span); };
function traceSvg(vals = netLine(), n = 40, mark) {   // values from 0 to 1, newest last, on a line with room for n; mark: the stretch that matters now, [from, to]
  const pts = vals.map((v, i) => `${((n - vals.length + i) / (n - 1) * 100).toFixed(1)} ${(38 - v * 34).toFixed(1)}`);
  if (pts.length === 1) pts.push(pts[0]);
  const line = 'M' + pts.join('L'), x = p => +p.split(' ')[0];
  let now = '';
  if (mark && pts.length > mark[1] - mark[0]) {
    const part = pts.slice(mark[0], mark[1] + 1), a = x(part[0]), b = x(part.at(-1)), beam = v => `M${v} 0V40M${v - 1.4} 0H${v + 1.4}M${v - 1.4} 40H${v + 1.4}`;
    now = `<path class="nowf" d="M${part.join('L')}L${b} 40L${a} 40Z"/><path class="nowl" d="M${part.join('L')}"/><path class="beam" d="${beam(a)}${beam(b)}"/>`;
  }
  return `<svg class="trace" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="${line}L100 40L${pts[0].split(' ')[0]} 40Z"/><path class="line" d="${line}"/>${now}</svg>`;
}
async function readStats() {
  if (statsBusy || document.hidden || !token || conn.online === false || !document.querySelector('.tile.live[data-src=stats]')) return;
  statsBusy = true;
  try { stats = await api('/api/stats'); netTrace.push(stats.down || 0); if (netTrace.length > 40) netTrace.shift(); document.querySelectorAll('.tile.live[data-src=stats]').forEach(paintStatus); } catch {} finally { statsBusy = false; }
}
setInterval(readStats, 2000);

// Pomodoro: four rounds of work and a break, the last break three times as long, then it stops.
// Kept as a start time on this phone, so it is right again after the phone was locked.
const pomos = JSON.parse(localStorage.getItem('pdPomos') || '{}');   // label -> { start, work, rest, paused? }
const savePomos = () => localStorage.setItem('pdPomos', JSON.stringify(pomos));
const clock2 = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
function pomoAt(p) {
  let t = Math.max(0, Math.round(((p.paused || Date.now()) - p.start) / 1000));
  for (let i = 0; i < 8; i++) {
    const work = i % 2 === 0, len = 60 * (work ? p.work : i === 7 ? p.rest * 3 : p.rest);
    if (t < len) return { i, work, round: (i >> 1) + 1, left: len - t, len };
    t -= len;
  }
  return { i: 8, done: true };
}
function pomoText(b) {
  const p = pomos[b.label];
  if (!p) return { big: clock2((Number(b.minutes) || 25) * 60), small: 'Start focus', pct: 0 };
  const a = pomoAt(p);
  if (a.done) return { big: 'Done', small: '4 rounds', done: true, pct: 100 };
  return { big: clock2(a.left), run: true, pct: a.left / a.len * 100, small: p.paused ? 'Paused' : a.work ? `Focus ${a.round} of 4` : a.i === 7 ? 'Long break' : 'Break', rest: !a.work, idle: !!p.paused };
}
function pressPomo(b) {
  const p = pomos[b.label];
  if (!p) pomos[b.label] = { start: Date.now(), work: Number(b.minutes) || 25, rest: Number(b.rest) || 5 };
  else if (pomoAt(p).done) delete pomos[b.label];
  else if (p.paused) { p.start += Date.now() - p.paused; delete p.paused; }
  else { p.paused = Date.now(); toast('Paused. Tap again to go on.', () => { delete pomos[b.label]; savePomos(); render(); }, 'Reset'); }
  savePomos();
}
// say when a round ends, whichever page is showing
const pomoWas = {};
setInterval(() => {
  for (const [label, p] of Object.entries(pomos)) {
    const a = pomoAt(p), was = pomoWas[label]; pomoWas[label] = { i: a.i, at: Date.now() };
    if (!was || was.i === a.i || p.paused || Date.now() - was.at > 60000) continue;   // the phone was asleep: old news
    haptic([200, 100, 200, 100, 200]);
    toast(a.done ? 'Four rounds done. Well earned.' : a.work ? `Back to it: round ${a.round} of 4` : a.i === 7 ? `Long break: ${p.rest * 3} min` : `Break: ${p.rest} min`);
  }
}, 1000);

// Large numbers are drawn as dots, 5 by 7 per digit. The dots stay; only the ones that differ switch, so digits turn into each other.
const DOTS = { 0: '01110 10001 10001 10001 10001 10001 01110', 1: '00100 01100 00100 00100 00100 00100 01110', 2: '01110 10001 00001 00110 01000 10000 11111', 3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010', 5: '11111 10000 11110 00001 00001 10001 01110', 6: '01110 10000 10000 11110 10001 10001 01110', 7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110', 9: '01110 10001 10001 01111 00001 00001 01110', ':': '0 0 1 0 1 0 0', '%': '11001 11001 00010 00100 01000 10011 10011', '°': '010 101 010 000 000 000 000' };
for (const k in DOTS) DOTS[k] = DOTS[k].split(' ');
function dotText(box, text) {
  if (box._text === text) return;
  box._text = text;
  const glyphs = [...text].map(ch => DOTS[ch]), shape = text.replace(/\d/g, '0');
  if (box._shape !== shape) {
    box._shape = shape;
    let x = 0, dots = '';
    glyphs.forEach(g => { g.forEach((row, y) => { for (let i = 0; i < row.length; i++) dots += `<circle cx="${x + i + .5}" cy="${y + .5}" r=".41"/>`; }); x += g[0].length + 1; });
    box.innerHTML = `<svg viewBox="0 0 ${x - 1} 7" aria-hidden="true">${dots}</svg>`;
    box.style.setProperty('--cols', x - 1);
    box._dots = [...box.querySelectorAll('circle')];
  }
  const on = glyphs.map(g => g.join('')).join('');
  box._dots.forEach((d, i) => d.classList.toggle('on', on[i] === '1'));
}
// what's playing without a cover: rings of dots that breathe with the music
const DISC = '<svg class="disc" viewBox="0 0 100 100" aria-hidden="true">' + [0, 1, 2, 3, 4, 5].map(i => {
  const n = 12 + i * 7, r = 13 + i * 6.6;
  return `<g style="--k:${i}">` + Array.from({ length: n }, (_, j) => `<circle cx="${(50 + r * Math.sin(j / n * 2 * Math.PI)).toFixed(1)}" cy="${(50 - r * Math.cos(j / n * 2 * Math.PI)).toFixed(1)}" r="1.15"/>`).join('') + '</g>';
}).join('') + '<circle class="eye" cx="50" cy="50" r="3.2"/></svg>';

function statusTile(b) {
  const t = document.createElement('button');
  t.className = 'tile live ' + (b.color || 'slate') + ' src-' + b.source;
  t.dataset.src = b.source;
  t.innerHTML = '<span class="ic"></span><span class="lv"><span class="ring"><b></b></span><small></small></span>';
  setIcon(t.querySelector('.ic'), b.icon, { clock: 'clock', timer: 'timer', pomodoro: 'brain', nowplaying: 'music', mic: 'mic', awake: 'coffee', stats: { mem: 'memory-stick', net: 'arrow-down-up', batt: 'battery-medium' }[b.show] || 'cpu' }[b.source] || 'circle');
  if (b.source === 'stats' && (!b.show || b.show === 'all')) t.classList.add('multi');
  if (b.source === 'temp') setIcon(t.querySelector('.ic'), b.icon, 'thermometer');
  const own = { weather: 'cloud-sun', dark: 'moon', quiet: 'bell', sound: 'speaker', batteries: 'battery-medium', level: 'audio-lines', photos: 'image', claude: 'bot' }[b.source];
  if (own) { setIcon(t.querySelector('.ic'), b.icon, own); setTimeout(readNew, 0); }
  if (b.id === 'call-mic') t.classList.add('callmic');
  if (b.source === 'nowplaying') t.insertAdjacentHTML('afterbegin', DISC);
  t.setAttribute('aria-label', b.label);
  t._b = b;
  paintStatus(t);
  return t;
}
function paintStatus(t) {
  if (t._b.source === 'level') return paintMeter(t);
  if (t._b.source === 'photos') return paintPhoto(t);
  const v = statusText(t._b);
  if (t._b.source === 'temp' || t._b.source === 'batteries') t.classList.toggle('multi', !!v.rows);
  if (v.rows) {
    const lv = t.querySelector('.lv');
    lv.innerHTML = '';
    for (const [name, text, pct, hot, line] of v.rows) {
      const row = document.createElement('span'); row.className = 'st' + (hot ? ' ' + (hot === true ? 'hot' : hot) : '') + (pct >= 100 ? ' full' : '') + (line ? ' trend' : '');
      row.append(Object.assign(document.createElement('i'), { textContent: name }), Object.assign(document.createElement('em'), { textContent: text }));
      if (pct !== undefined) { const bar = document.createElement('u'); bar.style.setProperty('--p', pct); row.append(bar); }
      if (name === 'Net') row.insertAdjacentHTML('beforeend', traceSvg());
      if (line && line.length) row.insertAdjacentHTML('beforeend', traceSvg(heatLine(line)));
      lv.append(row);
    }
    t.classList.remove('idle');
    return;
  }
  if (!t.querySelector('.lv b')) t.querySelector('.lv').innerHTML = '<span class="ring"><b></b></span><small></small>';
  t.querySelector('b').textContent = v.big;
  const plain = !!v.name && t._b.id !== 'call-mic';
  t.classList.toggle('plain', plain);
  t.querySelector('small').textContent = plain ? v.name : v.small;
  t.classList.toggle('ringed', v.pct !== undefined);
  if (v.pct !== undefined) { t.style.setProperty('--v', v.pct.toFixed(1)); t.style.setProperty('--n', v.pct > 0 ? Math.max(1, Math.round(v.pct / 20)) : 0); t.classList.toggle('full', v.pct >= 100); }
  t.classList.toggle('run', !!v.run);
  if (t._b.source === 'clock' || v.pct !== undefined) {
    const ok = [...v.big].every(ch => DOTS[ch]);
    t.classList.toggle('dotted', ok);
    if (ok) { let m = t.querySelector('.dm'); if (!m) { m = document.createElement('span'); m.className = 'dm'; t.querySelector('.ring').append(m); } dotText(m, v.big); }
  }
  if (t._b.source === 'nowplaying') {
    paintCover(t);
    const np = (live.status && live.status.np) || {}, len = np.title && np.len;
    t.classList.toggle('timed', !!len); t.classList.toggle('playing', !!(np.title && np.playing));
    if (len) { let u = t.querySelector('.npp'); if (!u) { u = document.createElement('u'); u.className = 'npp'; t.append(u); } u.style.setProperty('--v', (npNow(np) / len * 100).toFixed(2)); }
  }
  if (t._b.source === 'clock') {
    let u = t.querySelector('.secs'); if (!u) { u = document.createElement('u'); u.className = 'secs'; t.append(u); }
    u.style.setProperty('--v', new Date().getSeconds() + 1);
  }
  if (t._b.source === 'stats' && t._b.show === 'net') { const old = t.querySelector('.trace'); if (old) old.remove(); t.classList.add('net'); t.insertAdjacentHTML('beforeend', traceSvg(netLine(), 40, [29, 39])); }
  t.classList.toggle('idle', !!v.idle);
  t.classList.toggle('done', !!v.done);
  t.classList.toggle('on', !!v.on);
  t.classList.toggle('hot', !!v.hot || v.level === 'hot');
  t.classList.toggle('warm', v.level === 'warm');
  t.classList.toggle('rest', !!v.rest);
  if (t._b.source === 'weather') paintWeather(t);
  if (!t._b.icon && sw) {
    if (t._b.source === 'dark') setIcon(t.querySelector('.ic'), v.on === false ? 'sun' : 'moon');
    if (t._b.source === 'quiet') setIcon(t.querySelector('.ic'), v.on ? 'bell-off' : 'bell');
    if (t._b.source === 'sound') setIcon(t.querySelector('.ic'), soundIcon(v.name));
  }
  if (/^(dark|quiet|sound)$/.test(t._b.source)) t.setAttribute('aria-label', `${v.small}: ${v.big}`);
  if (t._b.source === 'mic') {
    // red while people can hear you; muted is the calm one
    t.classList.toggle('muted', !v.on && !v.idle); t.classList.toggle('hearing', !!v.live);
    if (!t._b.icon) setIcon(t.querySelector('.ic'), v.on || v.idle ? 'mic' : 'mic-off');
    t.setAttribute('aria-label', `Microphone, ${v.big}`);
  }
}
setInterval(() => document.querySelectorAll('.tile.live').forEach(t => {
  const was = t.classList.contains('done');
  paintStatus(t);
  if (!was && t.classList.contains('done')) haptic([200, 100, 200, 100, 200]);
}), 1000);
async function pressStatus(t, b) {
  haptic(12);
  t.classList.add('sent'); setTimeout(() => t.classList.remove('sent'), 250);
  if (b.source === 'timer') {
    if (timers[b.label]) delete timers[b.label]; else timers[b.label] = Date.now() + (Number(b.minutes) || 5) * 60000;
    localStorage.setItem('pdTimers', JSON.stringify(timers));
  } else if (b.source === 'pomodoro') pressPomo(b);
  else if (b.source === 'claude') openClaude();
  else if (b.source === 'temp') {
    const all = HEAT.filter(k => heat && heat[k.id] && (heatTrace[k.id] || []).length);
    toast(all.length ? all.map(k => `${k.name} ${heat[k.id]}°${{ hot: ' (too hot)', warm: ' (warm)' }[heatLevel(k)] || ''}, up to ${Math.max(...heatTrace[k.id])}°`).join(' · ') : 'This PC doesn’t share its temperatures.');
  }
  else if (b.source === 'stats') {
    toast('Open Task Manager on the PC?', () => api('/api/monitor', {}).catch(e => toast(e.message)), 'Open');
  } else if (b.source === 'awake') {
    try {
      const r = await api('/api/awake', { on: !live.awake, minutes: b.minutes || 0 });
      live.awake = r.awake; if (r.awake) r.awake.end = r.awake.left ? Date.now() + r.awake.left * 1000 : 0;
    } catch (e) { toast(e.message); }
  } else if (b.source === 'weather') {
    const w = sky[placeKey(b)];
    toast(w ? `${b.place.name}: ${skyOf(w.code)[1].toLowerCase()}, feels like ${w.feels}°, wind ${w.wind} km/h. ${w.today.wet ? `${w.today.wet}% chance of rain or snow today. ` : ''}Tomorrow ${w.next.hi}° / ${w.next.lo}°, ${skyOf(w.next.code)[1].toLowerCase()}.` : 'No weather yet. Is the PC online?');
  } else if (b.source === 'dark' || b.source === 'quiet') {
    const on = !(sw && sw[b.source]);
    try { await api('/api/press', { do: `pc:${b.source} ${on ? 'on' : 'off'}` }); sw = { ...sw, [b.source]: on }; } catch (e) { toast(e.message); }
  } else if (b.source === 'sound') {
    const list = (sw && sw.sounds) || [];
    const use = async o => { try { await api('/api/press', { do: 'pc:sound ' + o.id }); sw = { ...sw, sounds: list.map(x => ({ ...x, on: x.id === o.id })) }; toast('Sound: ' + o.name); shown('sound').forEach(paintStatus); } catch (e) { toast(e.message); } };
    if (list.length < 2) toast(list.length ? `${list[0].name} is the only output right now.` : 'No sound output found.');
    else if (list.length === 2) await use(list.find(x => !x.on) || list[0]);
    else choose('Play sound on', list.map(x => ({ ...x, icon: soundIcon(x.name) })), use);
  } else if (b.source === 'batteries') {
    toast(batts && batts.length ? batts.map(x => `${x.name} ${x.pct}%${x.on ? '' : ' (last known)'}`).join(' · ') : 'No Bluetooth accessory shares its battery with this PC.');
  } else if (b.source === 'level') {
    toast('The mic side moves only while an app on the PC is using the mic.');
  } else if (b.source === 'nowplaying') {
    try { await api('/api/press', { do: 'playpause' }); } catch (e) { toast(e.message); }
  } else if (b.source === 'mic') {
    try { const r = await api('/api/level', { target: 'mic', mute: true }); (live.status || (live.status = {})).mic = { level: r.value, muted: r.muted }; } catch (e) { toast(e.message); }
  }
  paintStatus(t);
}

async function press(t, b, page) {
  if (b.ask && !confirm(b.ask)) return;
  haptic(12);
  t.classList.add('sent');
  setTimeout(() => t.classList.remove('sent'), 250);
  // a folder set to "go back" returns to the page's top after a press
  const parents = path.map((_, k) => listAt(page, path.slice(0, k))[path[k]]);
  if (parents.some(f => f.autoBack)) { path = []; setTimeout(render, 180); }
  try {
    await api('/api/press', { do: b.do, call: b.call });
    // the PC has done it: a small tick on the tile, and a double pulse when a whole macro finished
    if (String(b.do).includes(';')) haptic([8, 60, 8]);
    t.classList.remove('ok'); void t.offsetWidth; t.classList.add('ok');
    clearTimeout(t.okTimer); t.okTimer = setTimeout(() => t.classList.remove('ok'), 900);
  }
  catch (e) {
    haptic([40, 40, 40]);
    t.classList.add('fail'); setTimeout(() => t.classList.remove('fail'), 600);
    toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message);
  }
}

async function pressToggle(t, b) {
  const toggles = live.toggles || (live.toggles = {});
  const on = !toggles[b.id];
  toggles[b.id] = on;                       // show it right away
  t.classList.toggle('on', on); t.setAttribute('aria-pressed', on);
  haptic(on ? [10, 30, 10] : 12);
  try { await api('/api/press', { do: on ? b.do : (b.off || b.do), toggle: b.id, on }); }
  catch (e) {
    toggles[b.id] = !on; t.classList.toggle('on', !on); t.setAttribute('aria-pressed', !on);
    haptic([40, 40, 40]);
    toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message);
  }
}

// ---------- touch: tap, long press, drag to reorder ----------
let swiping = () => false;   // a page is on its way under the finger
let tapAt = null;   // where the last touch landed: buttons light up there, and folders open from there
function bindPress(el, { onTap, onLong, drag }) {
  let sx, sy, timer, moved, long, dragging, target, mode;
  let downAt = 0;
  const clear = () => { clearTimeout(timer); const left = 90 - (performance.now() - downAt); if (left > 0) setTimeout(() => el.classList.remove('down'), left); else el.classList.remove('down'); };   // even the quickest tap is seen
  el.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    sx = e.clientX; sy = e.clientY; moved = long = dragging = false; target = null;
    const box = el.getBoundingClientRect();
    el.style.setProperty('--mx', sx - box.left + 'px'); el.style.setProperty('--my', sy - box.top + 'px');
    tapAt = { x: sx, y: sy, t: Date.now(), id: e.pointerId };
    el.classList.add('down'); downAt = performance.now();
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
      if (target && target !== t) target.classList.remove('drop', 'merge');
      target = t && t !== el ? t : null;
      if (target) {
        // middle of a button = make a group (or put it in the folder); near the edge = reorder
        const r = target.getBoundingClientRect();
        const fx = (e.clientX - r.left) / r.width, fy = (e.clientY - r.top) / r.height;
        const middle = fx > .25 && fx < .75 && fy > .25 && fy < .75;
        const next = middle && !target.classList.contains('wide') ? 'merge' : 'drop';
        if (next !== mode) haptic(next === 'merge' ? 12 : 4);
        mode = next;
        target.classList.toggle('merge', mode === 'merge');
        target.classList.toggle('drop', mode === 'drop');
      }
    }
  });
  const end = cancelled => {
    if (sx === undefined) return;
    clear();
    if (dragging) {
      el.classList.remove('dragging'); el.style.transform = '';
      if (target) target.classList.remove('drop', 'merge');
      if (target && !cancelled) {
        const to = Number(target.dataset.i);
        if (mode === 'merge') mergeInto(drag.list, drag.i, to);
        else {
          const [item] = drag.list.splice(drag.i, 1);
          drag.list.splice(to, 0, item);
          haptic(15);
          saveCfg();
        }
      }
    } else if (!cancelled && !moved && !long && onTap) onTap();
    sx = undefined;
  };
  el.addEventListener('pointerup', () => end(false));
  el.addEventListener('pointercancel', () => end(true));
  el.addEventListener('contextmenu', e => e.preventDefault());
}

// Drop a button on another: the two become a group (a folder). Drop it on a folder: it goes inside.
function mergeInto(list, from, to) {
  const before = JSON.stringify(list);
  const undo = async () => { list.splice(0, list.length, ...JSON.parse(before)); await saveCfg(); };
  const a = list[from], b = list[to];
  if (b.folder) {
    list.splice(from, 1);
    b.buttons.push(a);
    toast(`Moved into “${b.label}”`, undo);
  } else {
    list[to] = { label: 'Group', icon: 'folder', color: b.color || 'slate', folder: true, autoBack: false, size: b.size, buttons: [b, a] };
    list.splice(from, 1);
    toast('Made a group. Tap it to rename.', undo);
  }
  haptic([12, 40, 12]);
  saveCfg();
}

// Swipe sideways: the page moves with the finger and the next one comes along beside it. Let go past a third, or with a flick, to go there.
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
(() => {
  const grid = $('#grid');
  let sx, sy, id, drag = null, flying = null;
  // where a swipe leads: first between this page's screens, then to the next page; from Home to the first page and back
  const next = dir => {
    const to = screen + dir;
    if (to >= 0 && to < screenCount) return () => { screen = to; };
    const i = cfg.pages.indexOf(currentPage()), go = p => () => { pinned = p; path = []; };
    if (i < 0) return dir > 0 && cfg.pages[0] ? go(cfg.pages[0].id) : null;
    if (i === 0 && dir < 0) return go(HOME);
    return go(cfg.pages[(i + dir + cfg.pages.length) % cfg.pages.length].id);
  };
  const start = dir => {
    const to = next(dir), back = { pinned, path: path.slice(), screen, where: screenOf };
    drag = { dir, w: grid.clientWidth, back };
    if (!to) return;   // nothing that way: the page gives a little and comes back
    const r = grid.getBoundingClientRect(), g = grid.cloneNode(true);   // the page being left, drawn as it was
    [...grid.children].forEach((t, k) => { g.children[k]._b = t._b; });
    g.classList.remove('enter'); g.classList.add('ghost'); g.setAttribute('aria-hidden', 'true');
    g.style.cssText += `;position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;margin:0;pointer-events:none`;
    grid.after(g); drag.ghost = g;
    to(); screenOf = null; const keep = screen; render(); screen = Math.min(keep, screenCount - 1);
    if (dir < 0 && back.pinned !== pinned) screen = screenCount - 1;   // going back lands on that page's last screen
    if (back.pinned === pinned) screen = back.screen + dir; else if (dir > 0) screen = 0;
    render(); grid.classList.remove('enter');
  };
  const place = dx => {
    if (!drag.ghost) { grid.style.transform = `translateX(${dx * .22}px)`; return; }
    drag.ghost.style.transform = `translateX(${dx}px)`; grid.style.transform = `translateX(${dx + drag.dir * drag.w}px)`;
  };
  const undo = d => { ({ pinned, path, screen } = d.back); screenOf = null; const keep = screen; render(); screen = keep; render(); grid.classList.remove('enter'); };
  const settle = (d, dx, go, v) => {
    const left = Math.abs((go ? -d.dir * d.w : 0) - dx), ms = calm() ? 1 : Math.max(150, Math.min(300, left / Math.max(Math.abs(v), .9) * 1.6)), o = { duration: ms, easing: 'cubic-bezier(.22,1,.36,1)' };
    const at = grid.style.transform, a = grid.animate([{ transform: at }, { transform: d.ghost && !go ? `translateX(${d.dir * d.w}px)` : 'none' }], { ...o, fill: 'forwards' });
    const b = d.ghost && d.ghost.animate([{ transform: d.ghost.style.transform }, { transform: go ? `translateX(${-d.dir * d.w}px)` : 'none' }], { ...o, fill: 'forwards' });
    let done = false;
    const finish = () => {
      if (done) return; done = true; flying = null;
      if (d.ghost && !go) undo(d);
      grid.style.transform = ''; a.cancel(); if (b) b.cancel(); if (d.ghost) d.ghost.remove();
      if (d.ghost && go && pinned !== d.back.pinned) { localStorage.setItem('pdPinned', pinned); if (pinned === HOME) loadHome(true); }
    };
    flying = finish; a.onfinish = finish; setTimeout(finish, ms + 120);
  };
  let trail = [];
  grid.addEventListener('pointerdown', e => {
    if (flying) flying();
    if (drag || !e.isPrimary || e.target.closest('.wide')) { if (!drag) sx = undefined; return; } // sliders and dials use sideways moves themselves
    sx = e.clientX; sy = e.clientY; id = e.pointerId; trail = [];
  });
  grid.addEventListener('pointermove', e => {
    if (sx === undefined || e.pointerId !== id || editing || sizing) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (!drag) {
      if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
      try { grid.setPointerCapture(id); } catch {}
      sx += Math.sign(dx) * 12; start(dx < 0 ? 1 : -1);   // off without a jump
    }
    trail.push([performance.now(), e.clientX]); while (trail.length > 2 && performance.now() - trail[0][0] > 90) trail.shift();
    const now = e.clientX - sx;
    place(Math.sign(now) === -drag.dir || !drag.ghost ? now : now * .22);
  });
  const end = e => {
    if (sx === undefined || e.pointerId !== id) return;
    const dx = e.clientX - sx, dy = e.clientY - sy; sx = undefined;
    if (!drag) { if (e.type === 'pointerup' && !editing && !sizing && Math.abs(dy) > 70 && Math.abs(dx) < 50) showBar(dy > 0); return; }
    const d = drag; drag = null;
    const f = trail[0], l = trail.at(-1), v = trail.length > 1 && performance.now() - l[0] < 80 ? (l[1] - f[1]) / Math.max(8, l[0] - f[0]) : 0;
    const along = -d.dir * dx, go = !!d.ghost && e.type === 'pointerup' && along > 0 && (along > d.w * .33 || (-d.dir * v > .35 && along > 18));
    if (go) haptic(8);
    settle(d, dx, go, v);
  };
  grid.addEventListener('pointerup', end); grid.addEventListener('pointercancel', end);
  swiping = () => !!(drag || flying);
})();

// ---------- header ----------
$('#editBtn').onclick = async () => {
  editing = !editing; showBar(editing);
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
  const k = kind();
  $('#actionBox').hidden = k !== 'button' && k !== 'toggle';
  $('#toggleBox').hidden = k !== 'toggle';
  $('#doLabel').textContent = k === 'toggle' ? 'When turned on' : 'What it does';
  $('#folderBox').hidden = k !== 'folder';
  $('#sliderBox').hidden = k !== 'slider';
  $('#statusBox').hidden = k !== 'status';
  const src = $('#edSource').value;
  $('#timerRow').hidden = k !== 'status' || (src !== 'timer' && src !== 'pomodoro');
  $('#restRow').hidden = k !== 'status' || src !== 'pomodoro';
  $('#awakeRow').hidden = k !== 'status' || src !== 'awake';
  $('#showRow').hidden = k !== 'status' || src !== 'stats';
  $('#heatRow').hidden = k !== 'status' || src !== 'temp';
  $('#zoneRow').hidden = k !== 'status' || src !== 'clock';
  $('#placeBox').hidden = k !== 'status' || src !== 'weather';
  $('#battRow').hidden = k !== 'status' || src !== 'batteries';
  $('#photoBox').hidden = k !== 'status' || src !== 'photos';
  $('#edPic').hidden = k !== 'button' && k !== 'toggle' && k !== 'folder';
  $('#srcHint').textContent = k !== 'status' ? '' : { weather: 'The town’s position goes to Open-Meteo, a free weather service. Nothing else does.', level: 'Two bars: the sound coming out, and the mic while an app is using it.', photos: 'The pictures are kept on your PC.', claude: 'Which Claude Code sessions on the computer are working, and which one waits for you.', batteries: 'Bluetooth headphones, mice and keyboards that tell Windows their battery.', quiet: 'Tap to silence Windows notifications.', sound: 'Tap to switch between speakers and headphones.' }[src] || '';
  $('#srcHint').hidden = !$('#srcHint').textContent;
  $('#dialBox').hidden = k !== 'dial';
  $('#sizeBox').hidden = k === 'slider' || k === 'dial';
  $('#edDo').required = k === 'button' || k === 'toggle';
  $('#edLeft').required = $('#edRight').required = k === 'dial';
  $('#kindHint').textContent = {
    button: 'Tap to send keys, type text or open something.',
    folder: 'Holds more buttons. Tap it to open.',
    toggle: 'Remembers on/off and lights up when on. Can send different keys to turn on and off.',
    slider: 'A full-width slider. Tap its icon to mute.',
    dial: 'A full-width strip: drag left or right, each notch sends a key. Good for zoom, scrolling, seeking, undo/redo.',
    status: 'Shows something live: the time, a countdown, how busy the PC is, what is playing, or whether your mic is muted.',
  }[k];
  showTarget();
}
function showTarget() {
  const app = $('#edTarget').value === 'app';
  $('#appRow').hidden = !app;
  $('#edApp').required = app && kind() === 'slider';
  $('#edUseApp').hidden = !live.app;
  $('#edUseApp').textContent = `Use the app in front now: ${live.app}`;
}
$('#edTarget').onchange = showTarget;
$('#edSource').onchange = () => {
  showKind();
  // a sensible label and icon when they are still empty
  const d = { clock: ['Time', 'clock'], timer: ['Timer', 'timer'], pomodoro: ['Focus', 'brain'], nowplaying: ['Now playing', 'music'], mic: ['Mic', ''], stats: ['PC stats', ''], temp: ['Temperatures', ''], awake: ['Keep awake', 'coffee'], weather: ['Weather', ''], dark: ['Dark mode', ''], quiet: ['Do not disturb', ''], sound: ['Sound output', ''], batteries: ['Batteries', ''], level: ['Levels', ''], photos: ['Photos', ''] }[$('#edSource').value];
  if ($('#edSource').value === 'pomodoro') $('#edMinutes').value = 25; else if ($('#edSource').value === 'timer') $('#edMinutes').value = 5;
  if (!$('#edLabel').value.trim()) $('#edLabel').value = d[0];
  if (!$('#edIcon').value.trim()) { $('#edIcon').value = d[1]; $('#edIcon').dispatchEvent(new Event('input')); }
};
$('#edUseApp').onclick = () => { $('#edApp').value = live.app; };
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
  const k = b.folder ? 'folder' : (b.kind || 'button');
  $('#edOff').value = b.off || '';
  $('#edIsOn').checked = !!(b.id && (live.toggles || {})[b.id]);
  $('#edTitle').textContent = index >= 0 ? 'Edit ' + k : 'New';
  document.querySelector(`input[name=kind][value=${k}]`).checked = true;
  const tg = b.target || 'volume';
  $('#edTarget').value = tg.startsWith('app:') ? 'app' : tg;
  $('#edApp').value = tg.startsWith('app:') ? tg.slice(4) : '';
  $('#edLeft').value = b.left || ''; $('#edRight').value = b.right || '';
  $('#edSource').value = b.source || 'clock'; $('#edMinutes').value = b.minutes || (b.source === 'pomodoro' ? 25 : 5);
  $('#edRest').value = b.rest || 5; $('#edAwake').value = b.source === 'awake' ? String(b.minutes || 0) : '0'; $('#edShow').value = b.source === 'stats' && b.show || 'all'; $('#edHeat').value = b.source === 'temp' && b.show || 'all';
  $('#edZone').value = b.zone ? zoneName(b.zone) : '';
  edPlace = b.place || null; $('#edPlace').value = b.place ? b.place.name : ''; $('#edPlaces').innerHTML = '';
  edPhotos = [...(b.photos || [])]; $('#edOnClock').checked = !!b.clock; drawPhotos();
  edImg = (index >= 0 && b.img) || ''; drawPic();
  const known = [...new Set([...(batts || []).map(x => x.name), ...(b.source === 'batteries' && b.show ? [b.show] : [])])];
  $('#edBatt').replaceChildren(new Option('All of them', ''), ...known.map(n => new Option(n, n))); $('#edBatt').value = b.source === 'batteries' && b.show || '';
  if (!batts) api('/api/batteries').then(l => { batts = l; l.forEach(x => { if (![...$('#edBatt').options].some(o => o.value === x.name)) $('#edBatt').append(new Option(x.name, x.name)); }); }).catch(() => {});
  // a folder with things in it can't turn into a button
  document.querySelectorAll('input[name=kind]').forEach(r => { r.disabled = !!(b.folder && b.buttons && b.buttons.length); });
  // a size dragged by hand may not be one of the four: then none is marked, and it is kept unless one is picked
  document.querySelectorAll('input[name=size]').forEach(r => { r.checked = r.value === (b.size || '1x1'); });
  $('#sizeBox').dataset.own = b.size || '1x1';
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
  document.querySelectorAll('.rec').forEach(r => { r.textContent = 'Record from the PC keyboard'; });
  showKind();
  refreshIconUI();
  loadSteps();
  $('#editor').showModal();
}

// ---------- editor extras: town, time zone, own pictures, ready-made macros ----------
let edPlace = null, edPhotos = [], edImg = '';
const ZONES = Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : [];
const zoneName = z => z.split('/').pop().replace(/_/g, ' ');
$('#zones').append(...ZONES.map(z => new Option(z.split('/')[0].replace(/_/g, ' '), zoneName(z))));
const zoneOf = v => { v = v.trim().toLowerCase(); return v && (ZONES.find(z => zoneName(z).toLowerCase() === v) || ZONES.find(z => z.toLowerCase() === v.replace(/ /g, '_'))); };
$('#edZone').onchange = () => { const z = zoneOf($('#edZone').value); if (z && /^(Time|)$/.test($('#edLabel').value.trim())) $('#edLabel').value = zoneName(z); };
let placeTimer;
$('#edPlace').oninput = () => {
  edPlace = null; clearTimeout(placeTimer); const q = $('#edPlace').value.trim();
  if (q.length < 2) { $('#edPlaces').innerHTML = ''; return; }
  placeTimer = setTimeout(async () => {
    let list = []; try { list = await api('/api/places?q=' + encodeURIComponent(q)); } catch (e) { $('#edErr').textContent = e.message; return; }
    if ($('#edPlace').value.trim() !== q) return;
    $('#edPlaces').replaceChildren(...list.map(p => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pick'; b.innerHTML = '<span><b></b><i></i></span>';
      b.querySelector('b').textContent = p.name; b.querySelector('i').textContent = p.where;
      b.onclick = () => { edPlace = { name: p.name, lat: +p.lat.toFixed(2), lon: +p.lon.toFixed(2) }; $('#edPlace').value = p.name; $('#edPlaces').innerHTML = ''; $('#edErr').textContent = ''; if (/^(Weather|)$/.test($('#edLabel').value.trim())) $('#edLabel').value = p.name; };
      return b;
    }));
    if (!list.length) $('#edPlaces').textContent = 'No town by that name.';
  }, 350);
};
// pictures are made small on the phone, then kept on the PC
async function sendPic(file, max, type) {
  const bmp = await createImageBitmap(file), k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const cv = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  const blob = await new Promise(ok => cv.toBlob(ok, type, .82));
  const r = await fetch('/api/pic', { method: 'POST', headers: { 'x-token': token }, body: blob }), j = await r.json();
  if (!r.ok) throw new Error(j.error); return j.url;
}
function drawPic() {
  $('#edIconPv').parentNode.style.backgroundImage = edImg ? `url("${edImg}")` : ''; $('#edIconPv').style.visibility = edImg ? 'hidden' : '';
  $('#edPicAdd').textContent = edImg ? 'Change the picture' : 'Use your own picture'; $('#edPicDel').hidden = !edImg;
}
$('#edPicAdd').onclick = () => $('#picPick').click();
$('#edPicDel').onclick = () => { edImg = ''; drawPic(); };
$('#picPick').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { edImg = await sendPic(f, 256, 'image/png'); drawPic(); haptic(10); } catch { $('#edErr').textContent = 'That picture couldn’t be used. Try a JPG or PNG.'; } };
function drawPhotos() {
  $('#edThumbs').replaceChildren(...edPhotos.map((u, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'thumb'; b.style.backgroundImage = `url("${u}")`; b.setAttribute('aria-label', `Remove photo ${i + 1}`);
    b.onclick = () => { edPhotos.splice(i, 1); drawPhotos(); }; return b;
  }));
  $('#photoHint').textContent = edPhotos.length ? `${edPhotos.length} photo${edPhotos.length > 1 ? 's' : ''}. Tap one to remove it.` : 'Up to 40 photos, a new one every 20 seconds.';
}
$('#edPhotoAdd').onclick = () => $('#photoPick').click();
$('#photoPick').onchange = async e => {
  const files = [...e.target.files].slice(0, 40 - edPhotos.length); e.target.value = ''; let bad = 0;
  const btn = $('#edPhotoAdd'); btn.disabled = true;
  for (const [i, f] of files.entries()) { btn.textContent = `Sending ${i + 1} of ${files.length}…`; try { edPhotos.push(await sendPic(f, 1400, 'image/jpeg')); drawPhotos(); } catch { bad++; } }
  btn.disabled = false; btn.textContent = 'Add photos';
  if (bad) $('#edErr').textContent = `${bad} photo${bad > 1 ? 's' : ''} couldn’t be added.`;
};
let macroList = null;
$('#macroOpen').onclick = async () => {
  try { macroList = macroList || await api('/api/macros'); } catch (e) { $('#edErr').textContent = e.message; return; }
  const box = $('#macroList'); box.innerHTML = ''; let group = '';
  for (const m of macroList) {
    if (m.group !== group) { group = m.group; box.append(Object.assign(document.createElement('h3'), { className: 'subhead', textContent: group })); }
    const b = document.createElement('button'); b.type = 'button'; b.className = 'pick'; b.innerHTML = '<span class="ic"></span><span><b></b><i></i></span>';
    setIcon(b.querySelector('.ic'), m.icon); b.querySelector('b').textContent = m.label; b.querySelector('i').textContent = m.hint;
    b.onclick = () => {
      $('#edLabel').value = m.label; $('#edIcon').value = m.icon; $('#edIcon').dispatchEvent(new Event('input'));
      $('#edDo').value = m.do; loadSteps(); $('#macros').close(); haptic(10);
      $('#edErr').textContent = ''; if (m.change) $('#kindHint').textContent = m.change;
    };
    box.append(b);
  }
  $('#macros').showModal(); box.scrollTop = 0;
};

// ---------- macro steps: a list editor that writes the same text format into #edDo ----------
// "ctrl+l ; type:github.com ; enter" <-> [{t:keys,v:ctrl+l},{t:type,v:github.com},{t:keys,v:enter}]
const STEP = {
  keys: { label: 'Keys', ph: 'ctrl+shift+t   (or a chord: ctrl+k s)' },
  type: { label: 'Type text', ph: 'Text to type' },
  open: { label: 'Open', ph: 'https://…, a file, or an app' },
  wait: { label: 'Pause', ph: 'milliseconds, e.g. 300' },
  focus: { label: 'Switch to', ph: 'app name (chrome) or part of a window title' },
  run: { label: 'Command', ph: 'a command, e.g. shutdown /h' },
  web: { label: 'Web call', ph: 'https://…   or   POST https://… {"on":true}' },
  pc: { label: 'This PC', ph: 'quiet on · dark off · volume 30 · sound · screen off' },
  obs: { label: 'OBS', ph: 'scene Gameplay · record · stream · mute Mic/Aux' },
};
const parseSteps = str => String(str || '').split(/\s*;\s*/).filter(Boolean).map(x => {
  const m = x.match(/^(type|open|wait|focus|run|web|obs|pc):([\s\S]*)$/);
  return m ? { t: m[1], v: m[2] } : { t: 'keys', v: x.trim() };
});
const joinSteps = list => list.filter(x => String(x.v).trim()).map(x => x.t === 'keys' ? x.v.trim() : x.t + ':' + x.v).join(' ; ');
let steps = [];
function syncDo() { $('#edDo').value = joinSteps(steps); }
function drawSteps(focusLast) {
  const ol = $('#steps'); ol.innerHTML = '';
  steps.forEach((st, i) => {
    const li = document.createElement('li');
    li.className = 'step st-' + st.t;
    li.innerHTML = '<span class="sn"></span><span class="stype"></span><input autocapitalize="off" autocorrect="off" spellcheck="false"><span class="sbtns"><button type="button" class="sup" aria-label="Move up">↑</button><button type="button" class="sdel" aria-label="Remove step">✕</button></span>';
    li.querySelector('.sn').textContent = i + 1;
    li.querySelector('.stype').textContent = STEP[st.t].label;
    const inp = li.querySelector('input');
    inp.value = st.v; inp.placeholder = STEP[st.t].ph;
    if (st.t === 'wait') inp.inputMode = 'numeric';
    if (st.t === 'pc') inp.setAttribute('list', 'pcCmds');
    inp.oninput = () => { st.v = inp.value; syncDo(); };
    li.querySelector('.sup').disabled = i === 0;
    li.querySelector('.sup').onclick = () => { [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]]; syncDo(); drawSteps(); haptic(6); };
    li.querySelector('.sdel').onclick = () => { steps.splice(i, 1); syncDo(); drawSteps(); haptic(6); };
    ol.append(li);
    if (focusLast && i === steps.length - 1) setTimeout(() => inp.focus(), 30);
  });
  ol.hidden = !steps.length;
}
function addStep(t, v = '', focus = true) { steps.push({ t, v }); syncDo(); drawSteps(focus && !v); }
document.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { haptic(6); addStep(b.dataset.add, b.dataset.add === 'wait' ? '300' : ''); });
$('#edDo').addEventListener('input', () => { steps = parseSteps($('#edDo').value); drawSteps(); });
function loadSteps() { steps = parseSteps($('#edDo').value); drawSteps(); }

document.querySelectorAll('.rec').forEach(btn => btn.onclick = async () => {
  const input = document.getElementById(btn.dataset.for);
  document.querySelectorAll('.rec').forEach(r => { r.disabled = true; });
  btn.textContent = 'Press the keys on your PC keyboard now…';
  $('#edErr').textContent = '';
  try {
    const { combo } = await api('/api/record', {});
    if (combo) {
      haptic(20);
      if (input.id === 'edDo') { const last = steps[steps.length - 1]; if (last && last.t === 'keys' && !last.v.trim()) { last.v = combo; syncDo(); drawSteps(); } else addStep('keys', combo); }
      else input.value = combo;
    }
    else $('#edErr').textContent = 'Nothing recorded. Try again and press the keys within 8 seconds.';
  } catch (e) { $('#edErr').textContent = e.message; }
  document.querySelectorAll('.rec').forEach(r => { r.disabled = false; });
  btn.textContent = 'Record again';
});

$('#editForm').onsubmit = async e => {
  e.preventDefault();
  const k = kind();
  const old = edit.index >= 0 ? edit.list[edit.index] : null;
  const b = {
    label: $('#edLabel').value.trim(),
    icon: $('#edIcon').value.trim(),
    color: document.querySelector('input[name=color]:checked').value,
  };
  const size = (document.querySelector('input[name=size]:checked') || { value: $('#sizeBox').dataset.own }).value;
  if (size !== '1x1' && k !== 'slider' && k !== 'dial') b.size = size;
  if (isIconName(b.icon) && ICONS && !ICONS.has(b.icon)) { $('#edErr').textContent = `There is no icon called “${b.icon}”. Pick one from the list.`; return; }
  const checkKeys = async (v, what) => {
    const { error } = await api('/api/check', { do: v });
    if (error) { $('#edErr').textContent = what + error; return false; }
    return true;
  };
  if (k === 'folder') { b.folder = true; b.autoBack = $('#edAutoBack').checked; b.buttons = (old && old.buttons) || []; }
  else if (k === 'slider') {
    b.kind = 'slider';
    b.target = $('#edTarget').value === 'app' ? 'app:' + $('#edApp').value.trim() : $('#edTarget').value;
  } else if (k === 'status') {
    b.kind = 'status'; b.source = $('#edSource').value;
    if (b.source === 'timer') b.minutes = Math.max(1, Math.min(240, Number($('#edMinutes').value) || 5));
    if (b.source === 'pomodoro') { b.minutes = Math.max(1, Math.min(240, Number($('#edMinutes').value) || 25)); b.rest = Math.max(1, Math.min(60, Number($('#edRest').value) || 5)); }
    if (b.source === 'awake' && Number($('#edAwake').value)) b.minutes = Number($('#edAwake').value);
    if (b.source === 'stats' && $('#edShow').value !== 'all') b.show = $('#edShow').value;
    if (b.source === 'temp' && $('#edHeat').value !== 'all') b.show = $('#edHeat').value;
    if (b.source === 'batteries' && $('#edBatt').value) b.show = $('#edBatt').value;
    if (b.source === 'clock' && $('#edZone').value.trim()) { b.zone = zoneOf($('#edZone').value); if (!b.zone) { $('#edErr').textContent = 'Pick the city from the list, or leave it empty for this phone’s time.'; return; } }
    if (b.source === 'weather') { if (!edPlace) { $('#edErr').textContent = 'Type a town and pick it from the list.'; $('#edPlace').focus(); return; } b.place = edPlace; }
    if (b.source === 'photos') { if (!edPhotos.length) { $('#edErr').textContent = 'Add at least one photo.'; return; } b.photos = edPhotos; if ($('#edOnClock').checked) b.clock = true; }
  } else if (k === 'dial') {
    b.kind = 'dial';
    b.left = $('#edLeft').value.trim(); b.right = $('#edRight').value.trim();
    if (!await checkKeys(b.left, 'Left: ') || !await checkKeys(b.right, 'Right: ')) return;
  } else if (k === 'toggle') {
    b.kind = 'toggle';
    b.id = (old && old.id) || uid();
    b.do = $('#edDo').value.trim(); b.off = $('#edOff').value.trim();
    if (!await checkKeys(b.do, 'On: ') || (b.off && !await checkKeys(b.off, 'Off: '))) return;
    const want = $('#edIsOn').checked;
    if (want !== !!(live.toggles || {})[b.id]) { (live.toggles || (live.toggles = {}))[b.id] = want; api('/api/toggle', { toggle: b.id, on: want }).catch(() => {}); }
  } else {
    b.do = $('#edDo').value.trim();
    if (!await checkKeys(b.do, '')) return;
  }
  if (edImg && (k === 'button' || k === 'toggle' || k === 'folder')) b.img = edImg;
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

// ---------- icon picker ----------
let ICONS = null;
fetch("/icons/index.json").then(r => r.json()).then(l => { ICONS = new Set(l); refreshIconUI(); }).catch(() => {});
const COMMON = ["play", "circle-play", "pause", "skip-back", "skip-forward", "volume-2", "mic", "camera", "monitor", "app-window",
  "plus", "x", "check", "search", "link", "globe", "mail", "message-square", "save", "copy", "clipboard", "scissors",
  "undo-2", "redo-2", "refresh-cw", "arrow-left", "arrow-right", "home", "settings", "terminal", "code-xml", "git-branch",
  "folder", "file", "image", "music", "heart", "star", "bell", "lock", "sun", "moon", "zap", "rocket"];
function iconMatches(q) {
  if (!ICONS) return [];
  q = q.toLowerCase().trim();
  const all = [...ICONS];
  const words = q ? [q] : ($("#edLabel").value.toLowerCase().match(/[a-z]{3,}/g) || []);
  const hits = [];
  for (const w of words) {
    for (const n of all) if (n === w || n.startsWith(w + "-") || n.startsWith(w)) hits.push(n);
    for (const n of all) if (n.includes(w)) hits.push(n);
  }
  return [...new Set([...hits, ...(q ? [] : COMMON)])].filter(n => ICONS.has(n)).slice(0, 24);
}
function refreshIconUI() {
  const v = $("#edIcon").value.trim();
  const known = ICONS && ICONS.has(v);
  const pv = $("#edIconPv");
  if (!v) setIcon(pv, kind() === "folder" ? "folder" : "circle");
  else if (known || !isIconName(v)) setIcon(pv, v);
  else { pv.classList.remove("lu"); pv.textContent = "?"; }
  const grid = $("#iconGrid");
  grid.innerHTML = "";
  for (const n of iconMatches(known ? "" : (isIconName(v) ? v : ""))) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "ipick" + (n === v ? " on" : ""); b.title = n; b.setAttribute("aria-label", n);
    b.innerHTML = "<span class=\"ic lu\"></span>";
    setIcon(b.firstChild, n);
    b.onclick = () => { $("#edIcon").value = n; haptic(8); refreshIconUI(); };
    grid.append(b);
  }
}
$("#edIcon").addEventListener("input", refreshIconUI);
$("#edLabel").addEventListener("input", () => { if (!$("#edIcon").value) refreshIconUI(); });

// ---------- page editor ----------
function openPageEditor(p) {
  pageEdit = p;
  $('#pgTitle').textContent = p ? 'Edit page' : 'New page';
  $('#pgName').value = p ? p.name : '';
  $('#pgFromRow').hidden = !!p;
  $('#pgFrom').value = '';
  if (!p && !library) api('/api/library').then(list => {
    library = list;
    for (const [i, x] of list.entries()) $('#pgFrom').add(new Option(`${x.name} (${x.buttons.length} buttons)`, i));
    $('#pgFrom').add(new Option('A page someone shared…', 'shared'));
  }).catch(() => { $('#pgFromRow').hidden = true; });
  $('#pgApps').value = p ? (p.apps || []).join(', ') : '';
  $('#pgUseApp').hidden = !live.app;
  $('#pgUseApp').textContent = `＋ Add the app in front now: ${live.app}`;
  $('#pgDelete').hidden = !p || cfg.pages.length < 2;
  $('#pgShare').hidden = !p; $('#pgSharedRow').hidden = true; $('#pgShared').value = ''; shared = null;
  $('#pgErr').textContent = '';
  $('#pageEd').showModal();
}
let library = null;
$('#pgFrom').onchange = () => {
  $('#pgSharedRow').hidden = $('#pgFrom').value !== 'shared';
  if ($('#pgFrom').value === 'shared') return $('#pgShared').focus();
  const x = library && library[$('#pgFrom').value];
  if (!x) return;
  $('#pgName').value = x.name;
  $('#pgApps').value = x.apps.join(', ');
};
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
  else {
    const x = $('#pgFrom').value === 'shared' ? shared : library && library[$('#pgFrom').value];
    if ($('#pgFrom').value === 'shared' && !shared) { $('#pgErr').textContent = 'Paste a shared link first.'; return; }
    const p = { id: uid(), name, apps, buttons: x ? structuredClone(x.buttons) : [] }; cfg.pages.push(p); pinned = p.id; localStorage.setItem('pdPinned', p.id); }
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

// ---------- sharing a page: a link that carries the page itself ----------
const SHARE_AT = 'https://maximaker.github.io/phone-deck/#p=';
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
// your own pictures stay on your PC, and so do photo frames
const noPics = list => list.filter(b => b.source !== 'photos').map(({ img, ...b }) => b.buttons ? { ...b, buttons: noPics(b.buttons) } : b);
async function packPage(p) {
  const data = new TextEncoder().encode(JSON.stringify({ v: 1, n: p.name, a: p.apps || [], b: noPics(p.buttons) }));
  return b64u(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
}
async function unpackPage(code) {
  const text = await new Response(new Blob([unb64u(code)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  const o = JSON.parse(text);
  if (!o || !Array.isArray(o.b)) throw new Error('bad');
  // someone else's commands never run here unseen: drop "run:" steps from what was shared
  let dropped = 0;
  const clean = list => list.map(b => {
    const c = { ...b, id: uid() };
    delete c.img; delete c.photos;
    if (c.buttons) c.buttons = clean(c.buttons);
    for (const k of ['do', 'off', 'left', 'right']) if (typeof c[k] === 'string') {
      const steps = c[k].split(/\s*;\s*/); const keep = steps.filter(x => !/^run:/i.test(x));
      dropped += steps.length - keep.length; c[k] = keep.join('; ');
    }
    return c;
  });
  return { name: String(o.n || 'Shared page').slice(0, 24), apps: (o.a || []).map(String).slice(0, 10), buttons: clean(o.b), dropped };
}
let shared = null;
$('#pgShared').oninput = async () => {
  shared = null; $('#pgErr').textContent = '';
  const m = $('#pgShared').value.match(/[#&]p=([\w-]+)/) || $('#pgShared').value.trim().match(/^([\w-]{20,})$/);
  if (!m) return;
  try {
    shared = await unpackPage(m[1]);
    $('#pgName').value = shared.name; $('#pgApps').value = shared.apps.join(', ');
    $('#pgErr').textContent = `${shared.buttons.length} buttons ready.` + (shared.dropped ? ` ${shared.dropped} command step${shared.dropped > 1 ? 's were' : ' was'} left out for safety.` : '');
  } catch { $('#pgErr').textContent = 'That link doesn’t hold a page.'; }
};
$('#pgShare').onclick = async () => {
  const p = pageEdit; if (!p) return;
  const url = SHARE_AT + await packPage(p);
  const text = `My “${p.name}” page for Phone Deck`;
  try {
    if (navigator.share) await navigator.share({ title: text, text, url });
    else { await copyHere(url); toast('Link copied. Send it to anyone'); }
  } catch (e) { if (e.name !== 'AbortError') { await copyHere(url).catch(() => {}); toast('Link copied. Send it to anyone'); } }
};

// ---------- suggestions: a ready-made page for an app you use a lot ----------
async function suggest() {
  if (localStorage.getItem('pdTour') !== 'done') return;   // after the first-minute tour
  const no = JSON.parse(localStorage.getItem('pdNoSuggest') || '[]');
  const last = Number(localStorage.getItem('pdSuggestAt')) || 0;
  if (Date.now() - last < 6 * 3600e3) return;   // at most one offer every few hours
  let list; try { list = await api('/api/suggest'); } catch { return; }
  const x = list.find(s => !no.includes(s.name)); if (!x) return;
  localStorage.setItem('pdSuggestAt', Date.now());
  const h = x.minutes >= 90 ? `${Math.round(x.minutes / 60)} hours` : `${x.minutes} minutes`;
  showTip(`You used ${x.name} for ${h} in the last two weeks. Add its ready-made page? Its buttons show up whenever ${x.name} is in front.`, 'Add page', async () => {
    const lib = library || (library = await api('/api/library'));
    const src = lib[x.i]; if (!src) return;
    cfg.pages.push({ id: uid(), name: src.name, apps: src.apps, buttons: structuredClone(src.buttons) });
    await saveCfg(); haptic([8, 60, 8]); toast(`Added the ${src.name} page`);
  });
  $('#tipClose').onclick = () => { $('#tip').hidden = true; no.push(x.name); localStorage.setItem('pdNoSuggest', JSON.stringify(no)); };
}

// ---------- settings ----------
$('#setBtn').onclick = () => {
  showGrid();
  $('#setWake').checked = settings.wake;
  $('#setHaptic').checked = settings.haptic;
  document.querySelector(`input[name=look][value=${localStorage.getItem('pdLook') || 'dark'}]`).checked = document.querySelector(`input[name=style][value=${localStorage.getItem('pdStyle') || 'classic'}]`).checked = true;
  $('#setNatural').checked = settings.natural; $('#setSpeed').value = settings.speed; showSpeed();
  $('#setFade').checked = settings.fade;
  $('#setMeet').checked = settings.meet; $('#setClaude').checked = settings.claude; $('#setClaudeDone').checked = settings.claudeDone;
  $('#setLabels').checked = settings.labels;
  $('#settings').showModal();
};
// grid size: up to 12 by 10 on a big screen, as long as buttons stay about a fingertip wide
const shortSide = () => Math.min(innerWidth, innerHeight);
const GRID_LIMITS = { get cols() { return [2, Math.max(6, Math.min(12, Math.floor((shortSide() - 14) / 62)))]; }, get rows() { return [2, 10]; } };
function showGrid() {
  $('#gCols').textContent = settings.cols; $('#gRows').textContent = settings.rows;
  // a few good sizes, one tap away; the one in use is outlined
  $('#gridSizes').replaceChildren(...(shortSide() >= 600 ? [[4, 5], [5, 7], [6, 8], [8, 6], [10, 8], [12, 10]] : [[3, 4], [3, 5], [4, 5], [4, 6], [4, 8], [5, 8]]).filter(([c]) => c <= GRID_LIMITS.cols[1]).map(([c, r]) => {
    const b = document.createElement('button'), on = c === settings.cols && r === settings.rows; b.type = 'button'; b.className = 'size3' + (on ? ' on' : ''); b.textContent = `${c} × ${r}`; b.setAttribute('aria-pressed', on);
    b.onclick = () => { settings.cols = c; settings.rows = r; localStorage.setItem('pdCols', c); localStorage.setItem('pdRows', r); haptic(8); showGrid(); render(); };
    return b;
  }));
  $('#gridHint').textContent = `${settings.cols * settings.rows} buttons per screen`;
  document.querySelectorAll('.stepper button').forEach(b => {
    const [lo, hi] = GRID_LIMITS[b.dataset.k], v = settings[b.dataset.k] + Number(b.dataset.d);
    b.disabled = v < lo || v > hi;
  });
}
document.querySelectorAll('.stepper button').forEach(b => b.onclick = () => {
  const k = b.dataset.k, [lo, hi] = GRID_LIMITS[k];
  settings[k] = Math.max(lo, Math.min(hi, settings[k] + Number(b.dataset.d)));
  localStorage.setItem(k === 'cols' ? 'pdCols' : 'pdRows', settings[k]);
  haptic(8); showGrid(); render();
});
$('#setHaptic').onchange = e => { settings.haptic = e.target.checked; localStorage.setItem('pdHaptic', e.target.checked ? '1' : '0'); haptic(15); };
document.querySelectorAll('input[name=look], input[name=style]').forEach(r => r.onchange = () => { localStorage.setItem(r.name === 'style' ? 'pdStyle' : 'pdLook', r.value); haptic(8);
  if (document.startViewTransition && !calm()) document.startViewTransition(setLook); else setLook(); });
$('#setNatural').onchange = e => { settings.natural = e.target.checked; localStorage.setItem('pdNatural', e.target.checked ? '1' : '0'); };
const showSpeed = () => { const r = $('#setSpeed'); $('#speedNow').textContent = Number(r.value).toFixed(1) + '×'; r.style.setProperty('--f', (r.value - r.min) / (r.max - r.min)); };
$('#setSpeed').oninput = e => { settings.speed = Number(e.target.value); localStorage.setItem('pdSpeed', e.target.value); showSpeed(); haptic(4); };
$('#setClaude').onchange = e => { settings.claude = e.target.checked; localStorage.setItem('pdClaude', e.target.checked ? '1' : '0'); };
$('#setClaudeDone').onchange = e => { settings.claudeDone = e.target.checked; localStorage.setItem('pdClaudeDone', e.target.checked ? '1' : '0'); };
$('#setMeet').onchange = e => { settings.meet = e.target.checked; localStorage.setItem('pdMeet', e.target.checked ? '1' : '0'); };
$('#setWake').onchange = e => { settings.wake = e.target.checked; localStorage.setItem('pdWake', e.target.checked ? '1' : '0'); keepAwake(settings.wake); };
$('#pcSwitch').onclick = $('#pairSwitch').onclick = () => { drawPCs(); $('#settings').showModal(); $('#pcList').scrollIntoView({ block: 'center' }); };
new MutationObserver(() => { if ($('#settings').open) drawPCs(); }).observe($('#settings'), { attributes: true, attributeFilter: ['open'] });
$('#setUnpair').onclick = () => {
  if (!confirm('Unpair this phone? You will need a new PIN from the PC.')) return;
  api('/api/me', { remove: true }).catch(() => {});   // the PC forgets this phone too
  localStorage.removeItem('pdToken'); token = null;
  if (hello) forgetPC(hello.id);
  $('#settings').close(); showPair();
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

// ---------- now playing: a full card on the music page ----------
const npNow = np => Math.min(np.len || 0, (np.pos || 0) + (np.playing && np.at ? (Date.now() - np.at) / 1000 : 0));
let npArtKey = '';
// the cover of what's playing, fetched once per track; '' when there is none
let cover = { key: '', url: Promise.resolve('') };
function coverUrl() {
  const np = (live.status && live.status.np) || {}, key = np.title && np.art ? np.art + '' : '';
  if (key !== cover.key) {
    cover.url.then(u => { if (u) setTimeout(() => URL.revokeObjectURL(u), 5000); });
    cover = { key, url: !key ? Promise.resolve('') : fetch('/api/np/art?v=' + key, { headers: { 'x-token': token } })
      .then(r => r.ok ? r.blob() : null).then(b => b ? URL.createObjectURL(b) : '').catch(() => '') };
  }
  return cover;
}
function paintCover(t) {
  const c = coverUrl();
  if (t._cover === c.key) return;
  t._cover = c.key;
  c.url.then(u => {
    if (t._cover !== c.key) return;
    let im = t.querySelector('.cov');
    if (!u) { if (im) im.remove(); t.classList.remove('hascover'); return; }
    if (!im) { im = new Image(); im.className = 'cov'; im.alt = ''; t.prepend(im); }
    im.src = u; t.classList.add('hascover');
  });
}
function renderNp() {
  const np = (live.status && live.status.np) || {};
  const page = currentPage();
  const show = !!(np.title && page && !path.length && !editing && /spotify|music|media/i.test(page.id + ' ' + page.name));
  $('#np').hidden = !show;
  if (!show) return;
  $('#npTitle').textContent = np.title;
  $('#npArtist').textContent = np.artist || '';
  $('#np').classList.toggle('paused', !np.playing);
  setIcon($('#npCtl .big .ic'), np.playing ? 'pause' : 'play');
  const c = coverUrl();
  if (c.key !== npArtKey) {
    npArtKey = c.key;
    const box = $('#npArt'); box.innerHTML = '';
    c.url.then(u => { if (!u || npArtKey !== c.key) return; const im = new Image(); im.alt = ''; im.src = u; box.append(im); });
  }
  npBar();
}
let npDragging = () => false;
function npBar() {
  if (npDragging()) return;
  const np = (live.status && live.status.np) || {};
  $('#npBar i').style.width = np.len ? (100 * npNow(np) / np.len).toFixed(1) + '%' : '0';
  $('#npBar').hidden = !np.len;
}
setInterval(() => { if (!$('#np').hidden) npBar(); }, 1000);
// drag the bar to move through the song
{
  const bar = $('#npBar'); let at = null;
  const move = e => { const r = bar.getBoundingClientRect(); at = Math.max(0, Math.min(100, 100 * (e.clientX - r.left) / r.width)); bar.firstElementChild.style.width = at + '%'; };
  bar.addEventListener('pointerdown', e => { e.stopPropagation(); bar.setPointerCapture(e.pointerId); bar.classList.add('drag'); move(e); haptic(5); });
  bar.addEventListener('pointermove', e => { if (at !== null) move(e); });
  const end = async go => {
    if (at === null) return; const v = at; at = null; bar.classList.remove('drag');
    if (go) try { const np = live.status.np; await api('/api/level', { target: 'song', value: v }); np.pos = v / 100 * np.len; np.at = Date.now(); } catch (er) { toast(er.message); }
    npBar();
  };
  bar.addEventListener('pointerup', () => end(true)); bar.addEventListener('pointercancel', () => end(false));
  npDragging = () => at !== null;
}
$('#npCtl').onclick = async e => {
  const b = e.target.closest('.np-b'); if (!b) return;
  haptic(10);
  const np = live.status && live.status.np;
  if (b.dataset.do === 'playpause' && np) { np.playing = !np.playing; np.at = Date.now(); renderNp(); }
  try { await api('/api/press', { do: b.dataset.do }); } catch (er) { toast(er.message); }
};

// ---------- phone ⇄ PC: talk or type, clipboard both ways, photos ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let sayMode = 'type', rec = null;
function openSay(mode, text = '') {
  sayMode = mode;
  $('#sayTitle').textContent = mode === 'clip' ? 'Send to the PC clipboard' : 'Type on the PC';
  $('#sayGo').textContent = mode === 'clip' ? 'Copy on PC' : 'Type on PC';
  $('#sayText').value = text;
  $('#sayMic').hidden = !(SR && isSecureContext);
  $('#sayHint').textContent = mode === 'clip' ? 'Paste here (press and hold), then send.'
    : SR && isSecureContext ? 'Tap Talk and speak, or type. It is typed where the cursor is on the PC.' : 'Tap the mic on your keyboard to speak, or type. It is typed where the cursor is on the PC.';
  $('#say').showModal();
  if (mode === 'type' && SR && isSecureContext) startTalk(); else setTimeout(() => $('#sayText').focus(), 50);
}
function startTalk() {
  if (rec) { rec.stop(); return; }
  rec = new SR(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = true;
  const before = $('#sayText').value ? $('#sayText').value.replace(/\s*$/, ' ') : '';
  rec.onresult = e => { $('#sayText').value = before + [...e.results].map(r => r[0].transcript).join(''); };
  rec.onend = () => { rec = null; $('#sayMic').classList.remove('on'); };
  rec.onerror = e => { if (e.error === 'not-allowed') $('#sayHint').textContent = 'The browser blocked the microphone. Use the mic on your keyboard instead.'; };
  rec.start(); $('#sayMic').classList.add('on'); haptic(10);
}
$('#sayMic').onclick = startTalk;
$('#sayCancel').onclick = () => { if (rec) rec.stop(); $('#say').close(); };
$('#sayForm').onsubmit = async e => {
  e.preventDefault(); if (rec) rec.stop();
  const text = $('#sayText').value; if (!text.trim()) return $('#say').close();
  try {
    await api(sayMode === 'clip' ? '/api/clip' : '/api/type', { text });
    $('#say').close(); haptic([8, 60, 8]);
    toast(sayMode === 'clip' ? 'On the PC clipboard. Paste with Ctrl+V' : 'Typed on the PC');
  } catch (er) { toast(er.message); }
};
function copyHere(text) {
  if (navigator.clipboard && isSecureContext) return navigator.clipboard.writeText(text);
  const ta = Object.assign(document.createElement('textarea'), { value: text }); ta.style.cssText = 'position:fixed;opacity:0';
  document.body.append(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove();
  return ok ? Promise.resolve() : Promise.reject(new Error('copy'));
}
async function shrink(file) {
  // photos are made smaller first: quicker to send, and they fit through the internet relay
  if (!/^image\/(jpeg|png|webp|heic|heif)/.test(file.type)) return { blob: file, name: file.name };
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 3e6 && file.type !== 'image/webp') return { blob: file, name: file.name };
    const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.88));
    return { blob, name: file.name.replace(/\.\w+$/, '') + '.jpg' };
  } catch { return { blob: file, name: file.name }; }
}
const PIECE = 1.5 * 1024 * 1024;   // small enough for the relay, large enough to be quick
// one piece, with its progress (fetch can't tell how much has left the phone)
const postPiece = (url, body, signal, tell) => new Promise((ok, bad) => {
  const x = new XMLHttpRequest(), stop = () => x.abort();
  x.open('POST', url); x.setRequestHeader('x-token', token); x.setRequestHeader('content-type', 'application/octet-stream');
  x.upload.onprogress = e => tell(e.loaded);
  x.onload = () => { let d = {}; try { d = JSON.parse(x.responseText); } catch {} if (x.status < 400) return ok(d); const er = new Error(d.error || 'your PC did not answer'); er.final = x.status < 500; bad(er); };
  x.onerror = () => bad(new Error('can’t reach your PC'));
  x.onabort = () => { const er = new Error('stopped'); er.final = er.stopped = true; bad(er); };
  signal.addEventListener('abort', stop, { once: true }); x.onloadend = () => signal.removeEventListener('abort', stop);
  x.send(body);
});
async function sendFile(blob, name, signal, tell) {
  const of = Math.max(1, Math.ceil(blob.size / PIECE)), id = (uid() + uid() + uid()).toLowerCase();
  let d = {};
  if (of > 700) throw new Error('that file is over 1 GB');
  for (let part = 0; part < of; part++) for (let go = 0; ; go++) {
    if (signal.aborted) { const er = new Error('stopped'); er.stopped = true; throw er; }
    try { d = await postPiece(`/api/drop?name=${encodeURIComponent(name)}&id=${id}&part=${part}&of=${of}`, blob.slice(part * PIECE, (part + 1) * PIECE), signal, n => tell(Math.min(blob.size, part * PIECE + n))); break; }
    catch (er) { if (er.stopped) api('/api/drop?stop=' + id, {}).catch(() => {}); if (er.final || go >= 3) throw er; await new Promise(ok => setTimeout(ok, 700 * (go + 1))); }   // a short gap in the connection: try that piece again
  }
  return d;
}
// ---------- the sending card: what is on its way, how far it is, and where it ended up ----------
const mb = n => n < 1e6 ? Math.max(1, Math.round(n / 1e3)) + ' KB' : (n / 1e6).toFixed(n < 1e7 ? 1 : 0) + ' MB';
const kindIcon = f => /^image\//.test(f.type) ? 'image' : /^video\//.test(f.type) ? 'film' : /^audio\//.test(f.type) ? 'music' : /pdf|text|word|document/.test(f.type) ? 'file-text' : /zip|rar|7z|tar/.test(f.type + f.name) ? 'file-archive' : 'file';
const card = { timer: 0, url: '' };
function showCard(state, { name, sub, btn, onBtn }) {
  const el = $('#send'); clearTimeout(card.timer);
  $('#toast').hidden = true;
  el.className = 'sheet ' + state; el.hidden = false;
  $('#sdName').textContent = name; $('#sdSub').textContent = sub;
  $('#sdBtn').textContent = btn; $('#sdBtn').onclick = () => { haptic(8); onBtn(); };
  if (state !== 'going') card.timer = setTimeout(hideCard, state === 'done' ? 6000 : 12000);
}
function hideCard() { clearTimeout(card.timer); $('#send').hidden = true; }
function cardPic(f) {
  const im = $('#send img'); if (card.url) URL.revokeObjectURL(card.url); card.url = '';
  im.hidden = true; setIcon($('#send .ic'), kindIcon(f));
  if (/^image\//.test(f.type)) { card.url = URL.createObjectURL(f); im.onload = () => { im.hidden = false; }; im.src = card.url; }
}
function cardBar(k) {   // 0 to 1, in whole marks
  const b = $('#sdBar'), n = Math.max(1, Math.floor((b.clientWidth + 4) / 7)), lit = k <= 0 ? 0 : Math.max(1, Math.round(k * n));
  b.style.setProperty('--w', n * 7 - 4 + 'px'); b.style.setProperty('--p', lit * 7 + 'px'); b.setAttribute('aria-valuenow', Math.round(k * 100));
}
async function sendAll(files) {
  picking = 'sending';
  const stop = new AbortController(), many = files.length > 1; let d = {}, photo = false, at = 0;
  try {
    for (; at < files.length; at++) {
      const f = files[at], which = many ? `${at + 1} of ${files.length} · ` : '';
      cardPic(f); showCard('going', { name: f.name, sub: which + 'Getting ready', btn: 'Cancel', onBtn: () => stop.abort() }); cardBar(0);
      const { blob, name } = await shrink(f); photo = /^image\//.test(blob.type || f.type);
      const tell = n => { $('#sdSub').textContent = `${which}${mb(n)} of ${mb(blob.size)}`; cardBar(blob.size ? n / blob.size : 1); };
      tell(0); d = await sendFile(blob, name, stop.signal, tell); tell(blob.size);
    }
    haptic([8, 60, 8]);
    showCard('done', { name: many ? `${files.length} files sent` : d.file, sub: photo && !many ? `${d.folder} · ready to paste` : `In the PC’s ${d.folder}`, btn: 'Show', onBtn: () => { hideCard(); api('/api/drop/show', {}).catch(er => toast(er.message)); } });
  } catch (er) {
    if (er.stopped) { hideCard(); toast(at ? `Stopped. ${at} of ${files.length} sent` : 'Stopped'); return; }
    haptic([40, 40, 40]);
    showCard('failed', { name: files[at].name, sub: er.message[0].toUpperCase() + er.message.slice(1), btn: 'Try again', onBtn: () => sendAll(files.slice(at)) });
  } finally { picking = false; }
}
$('#dropPick').addEventListener('cancel', () => { picking = false; });
// not every browser says when the picker was closed with nothing chosen: a while after coming back, stop waiting for it
document.addEventListener('visibilitychange', () => { if (!document.hidden && picking === true) setTimeout(() => { if (picking === true) picking = false; }, 8000); });
$('#dropPick').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (files.length) await sendAll(files); else picking = false;
};
const CLIENT = { console: () => showConsole(true),
  voice: () => openSay('type'),
  drop: () => { picking = true; $('#dropPick').click(); },
  clipGet: async () => {
    try {
      const { text } = await api('/api/clip');
      if (!text) return toast('The PC clipboard has no text');
      await copyHere(text); haptic([8, 60, 8]);
      toast(`Copied here: “${text.length > 40 ? text.slice(0, 40) + '…' : text}”`);
    } catch (er) { toast(er.message === 'copy' ? 'This browser would not copy it' : er.message); }
  },
  clipSend: async () => {
    if (navigator.clipboard && navigator.clipboard.readText && isSecureContext) {
      try {
        const text = await navigator.clipboard.readText();
        if (text) { await api('/api/clip', { text }); haptic([8, 60, 8]); return toast('On the PC clipboard. Paste with Ctrl+V'); }
      } catch {}
    }
    openSay('clip');   // the browser won't read the clipboard here: paste it by hand
  },
};

// ---------- notes from the PC: a banner, a buzz, and a line on the clock ----------
let lastNote = Number(localStorage.getItem('pdNoteAt')) || 0;
function showNote(n) {
  if (!n || n.at <= lastNote) return;
  const fresh = Date.now() - n.at < 10 * 60000;   // an old note (from before the phone connected) stays quiet
  lastNote = n.at; localStorage.setItem('pdNoteAt', n.at);
  if (fresh) banner(n);
}
let noteGo = null;   // what a tap on the note opens, if anything
function banner(n, go) {
  noteGo = go || null;
  $('#noteTitle').textContent = n.title || 'From your PC';
  $('#noteText').textContent = n.text;
  $('#note').hidden = false; $('#note').classList.remove('go'); void $('#note').offsetWidth; $('#note').classList.add('go');
  haptic([20, 80, 20, 80, 40]);
  clearTimeout(showNote.t); showNote.t = setTimeout(() => { $('#note').hidden = true; }, 8000);
  $('#clNote').textContent = n.text;
}
$('#note').onclick = () => { $('#note').hidden = true; if (noteGo) noteGo(); };

// ---------- Claude Code: what every session is doing, which one waits for you, and answering it ----------
let claudeWas = null, claudeDrawn = '';   // sessions as last seen: id -> [state, since]
const since = ms => { const m = Math.floor((Date.now() - ms) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min` : m < 2880 ? `${Math.floor(m / 60)} h` : `${Math.floor(m / 1440)} days`; };
function followClaude() {
  const c = live.claude || { sessions: [], asks: [] }, now = new Map(c.sessions.map(s => [s.id, s.st]));
  for (const a of c.asks) now.set('ask' + a.id, 'wait');
  if (claudeWas) {
    const was = claudeWas, fresh = c.asks.filter(a => !was.has('ask' + a.id)), waiting = c.sessions.filter(s => s.st === 'wait' && was.get(s.id) !== 'wait');
    const done = c.sessions.filter(s => s.st === 'idle' && /^(work|wait)$/.test(was.get(s.id)));
    const ask = fresh[0], s = ask ? c.sessions.find(x => x.id === ask.sid) : waiting[0];
    if (settings.claude && (ask || s)) {
      banner({ title: s ? s.name : ask.where || 'Claude', text: ask ? 'Claude asks: ' + ask.what[0].toLowerCase() + ask.what.slice(1) : s.ok ? 'Claude needs your OK' : 'Claude is waiting for you' }, openClaude);
    } else if (settings.claudeDone && done[0]) banner({ title: done[0].name, text: 'Claude finished' }, openClaude);
  }
  claudeWas = now;
  if ($('#claude').open) drawClaude();
}
function openClaude() {
  if ($('#claude').open || (anyDialogOpen() && !$('#claude').open)) return;
  claudeDrawn = ''; $('#clAsks').textContent = ''; drawClaude(); $('#clock').hidden = true; wake(); $('#claude').showModal();
}
function drawClaude() {
  const c = live.claude || { sessions: [], asks: [] }, box = $('#clAsks');
  // a card stays the same element while it waits, so nothing moves under your finger
  for (const el of [...box.children]) if (!c.asks.some(a => a.id === el.dataset.id)) el.remove();
  for (const a of c.asks) if (![...box.children].some(el => el.dataset.id === a.id)) box.append(askCard(a, c));
  const mark = JSON.stringify(c.sessions) + c.answers + Math.floor(Date.now() / 60000);
  if (mark === claudeDrawn) return; claudeDrawn = mark;
  const say = s => s.st === 'wait' ? (s.ok ? 'Needs your OK' : 'Waiting for you') : s.st === 'work' ? 'Working' : 'Done';
  $('#clList').replaceChildren(...c.sessions.map(s => {
    const li = document.createElement('li'); li.className = 'cl ' + s.st;
    li.innerHTML = '<i class="dot" aria-hidden="true"></i><span class="pcname"><b></b><small></small></span>';
    li.querySelector('b').textContent = s.name;
    li.querySelector('small').textContent = `${say(s)} · ${since(s.at)}${s.st === 'idle' && since(s.at) !== 'just now' ? ' ago' : ''}`;
    return li;
  }));
  const waits = c.sessions.some(s => s.st === 'wait');
  $('#clHint').textContent = !c.sessions.length ? 'No Claude Code session is open on the computer.' : waits && !c.answers ? 'Answer on the computer. To answer from here, switch it on in Phone Deck’s own page on the computer.' : '';
  $('#clHint').hidden = !$('#clHint').textContent;
  $('#clOpen').hidden = !c.sessions.some(s => s.desk);
}
function askCard(a, c) {
  const el = document.createElement('section'), s = c.sessions.find(x => x.id === a.sid); el.className = 'ask'; el.dataset.id = a.id;
  el.innerHTML = '<h3></h3><p class="who"></p><pre tabindex="0"></pre><p class="hint"></p><div class="two"><button type="button" class="btn ghost no">Deny</button><button type="button" class="btn primary yes">Allow</button></div>';
  el.querySelector('h3').textContent = a.what;
  el.querySelector('.who').textContent = s ? s.name : a.where;
  el.querySelector('pre').textContent = a.text;
  const hint = el.querySelector('.hint'), yes = el.querySelector('.yes'), no = el.querySelector('.no');
  if (a.full) hint.remove(); else { yes.remove(); hint.textContent = 'This is only the beginning. It is too long to check here, so allow it on the computer.'; }
  const both = [yes, no]; both.forEach(b => { b.disabled = true; }); setTimeout(() => both.forEach(b => { b.disabled = false; }), 700);   // not under a finger that was already on its way
  const send = ok => async () => {
    haptic(12); both.forEach(b => { b.disabled = true; });
    try { await api('/api/claude/answer', { id: a.id, ok }); el.remove(); toast(ok ? 'Allowed' : 'Denied'); }
    catch (e) { toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message); both.forEach(b => { b.disabled = false; }); }
  };
  yes.onclick = send(true); no.onclick = send(false);
  return el;
}
setInterval(() => { if ($('#claude').open) drawClaude(); }, 20000);
$('#clOpen').onclick = async () => { haptic(12); try { await api('/api/launch', { app: 'claude' }); $('#claude').close(); } catch (e) { toast(e.message); } };

// ---------- the first minute: show the magic once, step by step ----------
const TOUR = [
  { text: 'Tap an app here. It opens on your PC, or comes to the front.', wait: 'launch' },
  { text: 'Now click another window on your PC. Watch: the buttons here change to match it.', wait: 'switch' },
  { text: 'Swipe sideways for more pages. Press and hold a button to change it, or tap Edit to add your own.', last: true },
];
let tourAt = -1, tourAt0 = 0;
function tour() {
  if (localStorage.getItem('pdTour') || !token || $('#deck').hidden) return;
  pinned = HOME; render();
  tourShow(0);
}
function tourShow(i) {
  tourAt = i; tourAt0 = Date.now();
  const st = TOUR[i];
  $('#coachStep').textContent = `${i + 1} of ${TOUR.length}`;
  $('#coachText').textContent = st.text;
  $('#coachNext').textContent = st.last ? 'Got it' : 'Next';
  $('#coachNext').className = 'btn ' + (st.last ? 'primary' : 'ghost');
  $('#coachSkip').hidden = !!st.last;
  $('#coach').hidden = false;
}
function tourEnd() { tourAt = -1; $('#coach').hidden = true; localStorage.setItem('pdTour', 'done'); }
function tourSaw(what) {
  if (tourAt < 0 || TOUR[tourAt].wait !== what || Date.now() - tourAt0 < 2500) return;   // not the switch the last step caused
  haptic([8, 60, 8]);
  $('#coachText').textContent = what === 'launch' ? 'There it is. ' : 'See? It follows you. ';
  setTimeout(() => tourShow(tourAt + 1), 1400);
}
$('#coachNext').onclick = () => { if (TOUR[tourAt].last) tourEnd(); else tourShow(tourAt + 1); };
$('#coachSkip').onclick = tourEnd;

// ---------- quiet clock: after a minute untouched, the deck becomes a desk clock ----------
function paintClock() {
  if ($('#clock').hidden) return;
  const d = new Date();
  const parts = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).formatToParts(d);
  const main = parts.filter(x => x.type !== 'dayPeriod').map(x => x.value).join('').trim();
  const ampm = parts.find(x => x.type === 'dayPeriod');
  const ct = $('#clTime');
  if (/^[\d:]+$/.test(main)) {   // the same dots as the clock button; they stay in place, so only what changes switches
    let m = ct.querySelector('.dm'); if (!m) { ct.innerHTML = '<span class="dm"></span>'; m = ct.firstChild; }
    dotText(m, main); ct.setAttribute('aria-label', main); ct.querySelector('small')?.remove();
  } else { ct.innerHTML = ''; ct.append(main); }
  if (ampm) $('#clTime').append(Object.assign(document.createElement('small'), { textContent: ampm.value }));
  $('#clDate').textContent = d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
  const np = live.status && live.status.np;
  const find = list => { for (const b of list || []) { if (b.source === 'photos' && b.clock && (b.photos || []).length) return b; const x = b.folder && find(b.buttons); if (x) return x; } };
  let ph; for (const p of (cfg && cfg.pages) || []) if ((ph = find(p.buttons))) break;
  const pic = ph ? `linear-gradient(rgba(0,0,0,.45), rgba(0,0,0,.6)), url("${photoNow(ph.photos)}")` : '';
  if ($('#clock').dataset.pic !== pic) { $('#clock').dataset.pic = pic; $('#clock').style.backgroundImage = pic; }
  $('#clNp').textContent = np && np.title && np.playing ? `♪ ${np.title}${np.artist ? ' · ' + np.artist : ''}` : '';
}
setInterval(paintClock, 1000);
let clockTimer;

// ---------- quiet mode: header, tabs and details fade when nobody touches the screen ----------
$('#setFade').onchange = e => { settings.fade = e.target.checked; localStorage.setItem('pdFade', e.target.checked ? '1' : '0'); wake(); };
let idleTimer;
function wake() {
  document.body.classList.remove('idle');
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    if (settings.fade && !editing && !sizing && !anyDialogOpen() && !$('#deck').hidden && $('#offline').hidden) document.body.classList.add('idle');
  }, 5000);
  clearTimeout(clockTimer);
  clockTimer = setTimeout(() => {
    if (settings.fade && !editing && !sizing && !anyDialogOpen() && !$('#deck').hidden && $('#offline').hidden && !$('#pad').open && !$('#console') && pinned !== CALL) { $('#clock').hidden = false; paintClock(); }
  }, 60000);
}
document.addEventListener('pointerdown', e => {
  if (!$('#clock').hidden) {
    // the tap that wakes the clock does nothing else
    $('#clock').hidden = true; wake();
    const swallow = ev => { ev.stopPropagation(); ev.preventDefault(); };
    e.stopPropagation(); e.preventDefault();
    document.addEventListener('click', swallow, { capture: true });
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 500);
    return;
  }
  const wasIdle = document.body.classList.contains('idle');
  wake();
  if (wasIdle && e.target.closest('.chrome')) {
    // the first tap on a faded control only brings it back
    const swallow = ev => { ev.stopPropagation(); ev.preventDefault(); };
    e.stopPropagation(); e.preventDefault();
    document.addEventListener('pointerup', swallow, { capture: true, once: true });
    document.addEventListener('click', swallow, { capture: true });
    setTimeout(() => document.removeEventListener('click', swallow, { capture: true }), 500);
  }
}, true);
wake();

// Buttons grow into the room there is, up to 1.4 times as tall as they are wide (or as wide as they are tall, sideways).
let gridRows = 1;
const gridGap = () => parseFloat(getComputedStyle($('#grid')).rowGap) || 0;   // the light look sets its keys closer together
addEventListener('look', () => { if (cfg) render(); });
function fitGrid() {
  const g = $('#grid'), cs = getComputedStyle(g);
  const w = g.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const h = g.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
  if (w <= 0 || h <= 0) return;
  const { cols } = dims(), rows = gridRows, GAP = gridGap(), STRETCH = 1.4;
  // The gap is the same both ways, and sizes are whole pixels of the screen, so every edge is sharp.
  const px = v => Math.floor(v * devicePixelRatio) / devicePixelRatio;
  const colW = (w - (cols - 1) * GAP) / cols;
  const paper = document.documentElement.classList.contains('paper');   // its keys are circles with their name underneath
  const room = (h - (rows - 1) * GAP) / rows, name = !settings.labels ? 0 : room >= colW + 34 ? 34 : 20;   // tall rows: names may take two lines
  const rowH = px(Math.max(44, Math.min(room, paper ? colW + name : colW * STRETCH)));
  g.style.setProperty('--nameh', name + 'px'); g.classList.toggle('names2', name === 34);
  g.style.setProperty('--rowh', rowH + 'px');
  const free = h - rows * rowH - (rows - 1) * GAP; g.style.setProperty('--free', free + 'px'); g.classList.toggle('airy', free > 84 && !sizing);
  // sideways, rows are the short side: columns stay in proportion and the grid sits in the middle
  g.style.setProperty('--colw', px(Math.min(colW, Math.max(rowH * STRETCH, 44))) + 'px');
  if (sizing) placeSizer();   // also when the page dots come or go and the rows change height
}
new ResizeObserver(fitGrid).observe($('#grid'));

// labels on/off
const applyLabels = () => document.body.classList.toggle('no-labels', !settings.labels);
$('#setLabels').onchange = e => { settings.labels = e.target.checked; localStorage.setItem('pdLabels', e.target.checked ? '1' : '0'); applyLabels(); };
applyLabels();

// top bar (status, settings, Edit, page tabs): hidden by default, pull down to show, push up or wait to hide
let barTimer;
function keepBar() {   // 6 s from the last touch or scroll
  clearTimeout(barTimer);
  barTimer = setTimeout(() => { if (!editing && !document.querySelector('dialog[open]')) showBar(false); }, 6000);
}
function showBar(on) {
  clearTimeout(barTimer);
  document.body.classList.toggle('bar', on);
  if (on) { haptic(8); keepBar(); }
}
$('#tabs').addEventListener('scroll', () => { if (document.body.classList.contains('bar')) keepBar(); }, { passive: true });
document.addEventListener('pointerdown', e => { if (e.target.closest('header, #tabs') && document.body.classList.contains('bar')) showBar(true); }, true);

// the grid turns with the phone: 3 x 5 upright is 5 x 3 sideways
const landscape = () => innerWidth > innerHeight;
function dims() { return landscape() ? { cols: settings.rows, rows: settings.cols } : { cols: settings.cols, rows: settings.rows }; }
let wasLandscape = landscape();
addEventListener('resize', () => { if (landscape() !== wasLandscape) { wasLandscape = landscape(); render(); } });

// ---------- windows: they leave the way they came, and follow the finger down by their top edge ----------
for (const d of document.querySelectorAll('dialog:not(#pad)')) {
  const close = d.close.bind(d), open = d.showModal.bind(d);
  let anim = null, y0, id, dy = 0, trail = [];
  const low = () => innerWidth <= 600 && innerHeight > innerWidth;   // a sheet at the bottom; otherwise a window in the middle
  const gone = v => { if (!d._leaving) return; d._leaving = false; if (anim) anim.cancel(); anim = null; d.style.transform = ''; close(v); };
  d.close = v => {
    if (!d.open || d._leaving) return;
    d._leaving = true;
    if (calm()) return gone(v);
    const o = { duration: 200, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' };
    anim = d.animate([{ transform: d.style.transform || 'none', opacity: 1 }, low() ? { transform: 'translateY(100%)', opacity: 1 } : { transform: 'translateY(10px) scale(.98)', opacity: 0 }], o);
    d.animate([{ opacity: 1 }, { opacity: 0 }], { ...o, pseudoElement: '::backdrop' });
    anim.onfinish = () => gone(v); setTimeout(() => gone(v), 320);
  };
  d.showModal = () => { gone(); dy = 0; open(); };
  d.addEventListener('cancel', e => { e.preventDefault(); d.close(); });   // the phone's Back
  const form = d.querySelector('form'); if (form) form.addEventListener('submit', e => { if (!e.defaultPrevented) { e.preventDefault(); d.close(); } });
  // a tap beside the ones that hold nothing unsaved closes them too
  if (/^(settings|macros|choose|claude)$/.test(d.id)) d.addEventListener('click', e => { const r = d.getBoundingClientRect(); if (e.target === d && (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right)) d.close(); });
  d.addEventListener('pointerdown', e => {
    if (!low() || d._leaving || id !== undefined || d.scrollTop > 0 || e.clientY - d.getBoundingClientRect().top > 60 || e.target.closest('button, input, select, a')) return;
    y0 = e.clientY; id = e.pointerId; dy = 0; trail = []; d.setPointerCapture(id);
  });
  d.addEventListener('pointermove', e => {
    if (e.pointerId !== id) return;
    dy = e.clientY - y0; if (dy < 0) dy *= .15;   // up gives only a little
    trail.push([performance.now(), e.clientY]); while (trail.length > 2 && performance.now() - trail[0][0] > 90) trail.shift();
    d.style.animation = 'none'; d.style.transform = `translateY(${dy}px)`;
  });
  const up = e => {
    if (e.pointerId !== id) return; id = undefined;
    const f = trail[0], l = trail.at(-1), v = trail.length > 1 ? (l[1] - f[1]) / Math.max(8, l[0] - f[0]) : 0;
    if (e.type === 'pointerup' && (dy > d.offsetHeight * .3 || (v > .5 && dy > 16))) { haptic(6); d.close(); return; }
    if (dy) { const a = d.animate([{ transform: d.style.transform }, { transform: 'none' }], { duration: 260, easing: 'cubic-bezier(.22,1,.36,1)' }); d.style.transform = ''; a.onfinish = null; }
  };
  d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
  d.addEventListener('close', () => { d.style.transform = d.style.animation = ''; });
}

if (token) start(); else showPair();


// ---------- trackpad ----------
// Moves are added up and sent one request at a time, so a slow Wi-Fi never queues up a backlog.
// Screen view ("touch mode") works in whole-screen PC pixels:
//   pad.view  the screen point shown under the pointer dot's resting place (moves when the picture is dragged)
//   pad.at    where the PC pointer should be (the same as view while panning; the finger's spot after a tap)
//   pad.pic   where the pointer really was when the picture on show was taken
// so the picture's place is always (pic - view), and a picture that arrives mid-drag lands exactly right.
const pad = { zoom: Number(localStorage.getItem('pdZoom')) || 1, picZoom: 1, pinch: null, trail: [], fling: 0, at: null, view: null, pic: null, size: null, sent: null, edge: false, acc: [0, 0], wheel: [0, 0], busy: false, touches: new Map(), lastTap: 0, dragging: false, k: 0, cur: null, tapAt: null };
function openPad() { $('#pad').showModal(); haptic(8); showLocked(); showScreen(localStorage.getItem('pdPadScreen') === '1'); }
// Screen view: pictures of the PC's screen under the pad, fetched one after another while it's on
let shotOn = false, shotUrl = null, shotLoop = 0;
{ const im = new Image(); im.id = 'padShot'; im.alt = ''; im.hidden = true; $('#padArea').prepend(im); } // filled once the screen view starts
function showScreen(on, remember = true) {
  shotOn = on; if (remember) localStorage.setItem('pdPadScreen', on ? '1' : '0');
  $('#padScreen').setAttribute('aria-pressed', on);
  $('#padArea').classList.toggle('screen', on);
  $('#padShot').hidden = $('#padCursor').hidden = !on;
  pad.tag = 0; pad.at = pad.view = pad.pic = pad.sent = null; pad.k = 0; pad.cur = null; pad.touchedAt = Date.now();
  const seen = Number(localStorage.getItem('pdTouchHint')) || 0;
  if (on && seen < 4) { localStorage.setItem('pdTouchHint', seen + 1); toast('Slide to look around, tap to click, hold to right-click'); }
  if (on) { const me = ++shotLoop; nextShot(me); }
}
async function nextShot(me) {
  if (!shotOn || me !== shotLoop || !$('#pad').open) return;
  const t0 = Date.now();
  try {
    const area = $('#padArea').getBoundingClientRect();
    // the area around the pointer, shaped like the pad: 1.5 PC pixels per phone point reads well
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const M = 1.4;   // keep in step with #padShot's 140% in style.css
    const z = pad.zoom;   // pinch: a smaller area of the screen, shown bigger
    const cw = Math.round(area.width * 1.5 * M / z), ch = Math.round(area.height * 1.5 * M / z);
    const w = Math.min(1600, Math.round(area.width * dpr * M));
    const r = await fetch(`/api/screen?w=${w}&cw=${cw}&ch=${ch}&since=${pad.picZoom === z ? pad.tag || 0 : 0}`, { headers: { 'x-token': token || '' }, cache: 'no-store' });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.statusText);
    const hd = (r.headers.get('x-cursor') || '0,0,0,0').split(',').map(Number);
    const [x, y, W, H, ax, ay, SW, SH] = hd, tag = hd.length > 8 ? hd[8] : 0;
    if (r.status !== 204) {
      const url = URL.createObjectURL(await r.blob());
      const img = $('#padShot');
      await new Promise(ok => { img.onload = img.onerror = ok; img.src = url; });
      if (shotUrl) URL.revokeObjectURL(shotUrl); shotUrl = url;
      pad.tag = tag; pad.picZoom = z;
    }
    if (SW) {
      pad.size = [SW, SH]; pad.pic = [ax, ay];
      // left alone for a moment (or moved with the PC's own mouse): follow where the pointer really is
      const idle = !pad.touches.size && !pad.fling && !pad.dragging && Date.now() - (pad.touchedAt || 0) > 1200;
      if (!pad.at || (idle && (Math.abs(pad.at[0] - ax) > 2 || Math.abs(pad.at[1] - ay) > 2))) { pad.at = [ax, ay]; pad.view = [ax, ay]; pad.sent = [ax, ay]; pad.viewFresh = true; }
    }
    placeCursor(x, y, W, H, ax, ay);
    if (pad.view) pad.view = clampView(pad.view);
  } catch (e) { if (document.visibilityState === 'visible') toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message); showScreen(false, false); return; }
  setTimeout(() => nextShot(me), shotPause(t0));
}
// quick right after a touch, calmer when only watching
const shotPause = t0 => Math.max(0, (Date.now() - (pad.touchedAt || 0) < 3000 ? 120 : 900) - (Date.now() - t0));
// how far in, shown for a moment while pinching
let zoomTimer;
function showZoom() {
  const el = $('#padZoom'); el.textContent = (pad.zoom < 1 ? pad.zoom.toFixed(2) : pad.zoom.toFixed(1)).replace(/\.0$/, '') + '×';
  el.hidden = false; clearTimeout(zoomTimer); zoomTimer = setTimeout(() => { el.hidden = true; }, 900);
}
// phone points per PC pixel as shown now: the picture's own scale, times any pinch since it was taken
const ke = () => pad.k * (pad.zoom / (pad.picZoom || 1));
function placeCursor(x, y, W, H, ax, ay) {
  // the picture is fitted inside its box (contain). Remember its scale and which part of the screen it shows;
  // the pointer dot rests in the middle of the pad, like the centre of a map
  const img = $('#padShot'), area = $('#padArea');
  if (!W || !H) return;
  const bw = img.clientWidth, bh = img.clientHeight, k = Math.min(bw / W, bh / H);
  pad.k = k;
  pad.box = [img.offsetLeft, img.offsetTop]; pad.fit = [(bw - W * k) / 2, (bh - H * k) / 2];   // where the picture sits in its box
  pad.O = Number.isFinite(ax) ? [ax - x, ay - y] : [0, 0];                                        // the picture's top-left on the PC screen
  pad.cur = [area.clientWidth / 2, area.clientHeight / 2];
  if (pad.view) pad.view = clampView(pad.view);
  paintPan();
}
const clampPt = p => pad.size ? [Math.max(0, Math.min(pad.size[0] - 1, p[0])), Math.max(0, Math.min(pad.size[1] - 1, p[1]))] : p;
// the view stops where the picture would no longer fill the pad (no black beyond the screen's edge)
function clampView(v) {
  if (!pad.size || !pad.cur) return v;
  const k = ke(), out = [];
  for (const i of [0, 1]) {
    const lo = pad.cur[i] / k, hi = pad.size[i] - pad.cur[i] / k;
    out[i] = lo > hi ? pad.size[i] / 2 : Math.max(lo, Math.min(hi, v[i]));
  }
  return out;
}
// drag the picture by (dx, dy) phone points: the pointer goes the other way. Near an edge the picture stops
// and the pointer dot carries on to the very edge, with a small bump there
function panBy(dx, dy) {
  if (!pad.at) return;
  if (live.locked) { lockSkip = ''; showLocked(); return; }   // the pointer won't follow, so the picture stays too
  const want = [pad.at[0] - dx / ke(), pad.at[1] - dy / ke()], got = clampPt(want);
  const hit = got[0] !== want[0] || got[1] !== want[1];
  if (hit && !pad.edge) haptic(6);
  pad.edge = hit;
  pad.at = got; pad.view = clampView(got);
  paintPan(); flushPad();
}
function paintPan() {
  if (!pad.cur || !pad.box) return;
  const k = ke(), live = pad.zoom / (pad.picZoom || 1), v = pad.view || pad.pic || [0, 0], at = pad.at || v, img = $('#padShot');
  // put the picture's top-left (screen point O) at  centre + (O - view) * k
  const T = [0, 1].map(i => pad.cur[i] + (pad.O[i] - v[i]) * k - pad.box[i] - pad.fit[i] * live);
  img.style.transformOrigin = '0 0';
  img.style.transform = `translate(${T[0]}px, ${T[1]}px) scale(${live})`;
  $('#padCursor').style.transform = `translate(${pad.cur[0] + (at[0] - v[0]) * k}px, ${pad.cur[1] + (at[1] - v[1]) * k}px)`;
}
$('#padScreen').onclick = () => { haptic(8); showScreen(!shotOn); };
$('#padX').onclick = () => { shotLoop++; padLetGo(); $('#pad').close(); };
// Select: the next one-finger drag holds the left button down, so it marks text (or moves things). Then it's off again
function setSelect(on) {
  pad.selecting = on; $('#padSel').setAttribute('aria-pressed', on); $('#padCopy').classList.remove('hint');
}
$('#padSel').onclick = () => {
  haptic(8); setSelect(!pad.selecting);
  if (pad.selecting) toast(shotOn ? 'Drag across the text to select it' : 'Put the pointer at the start of the text, then drag');
};
$('#pad').addEventListener('close', () => { padLetGo(); setSelect(false); showLocked(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) padLetGo(); });
// with the phone's keyboard up, the pad and its tools move into the space above it
if (window.visualViewport) {
  const fit = () => {
    const vv = visualViewport, kb = vv.scale < 1.05 && innerHeight - vv.height > 120;
    if (kb) $('#pad').style.setProperty('--padH', vv.height + 'px'); else $('#pad').style.removeProperty('--padH');
    pad.tag = 0;   // a new shape needs a new picture
  };
  visualViewport.addEventListener('resize', fit);
}
$('#padR').onclick = () => { haptic(8); pad.touchedAt = Date.now(); mouse({ b: 'r', a: 'c' }); };
// What the phone sends, in order. Moves may overtake each other (they only add up), so a few can be on their way at once and the
// pointer stays smooth on a slow connection. A click waits for the moves before it, and later moves wait for the click.
const padErr = e => toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message);
pad.out = 0; pad.acts = []; pad.sentAt = 0; pad.soon = 0;
function padTake() {   // everything gathered since the last request, in whole steps; the rest stays for the next one
  const [dx, dy] = pad.acc.map(Math.round), [wy, wx] = pad.wheel.map(Math.round);
  // touch mode: the pointer goes straight to its spot on the screen, so nothing can drift
  const p = pad.at && pad.cur && shotOn ? pad.at.map(Math.round) : null, pm = p && (!pad.sent || p[0] !== pad.sent[0] || p[1] !== pad.sent[1]);
  pad.acc[0] -= dx; pad.acc[1] -= dy; pad.wheel[0] -= wy; pad.wheel[1] -= wx; if (pm) pad.sent = p;
  return { x: dx || dy ? [dx, dy] : undefined, p: pm ? p : undefined, w: wy || wx ? [wy, wx] : undefined };
}
function mouse(body) { pad.acts.push({ ...padTake(), ...body }); flushPad(); }
function flushPad() {
  if (pad.acting) return;
  if (pad.acts.length) {
    if (pad.out) return;
    pad.acting = true;
    api('/api/mouse', pad.acts.shift()).catch(padErr).finally(() => { pad.acting = false; flushPad(); });
    return;
  }
  const wait = 14 - (performance.now() - pad.sentAt);
  if (pad.out >= (shotOn ? 1 : 3)) return;   // places on the screen must arrive in order, so those go one by one
  if (wait > 0) { if (!pad.soon) pad.soon = setTimeout(() => { pad.soon = 0; flushPad(); }, wait); return; }
  const body = padTake();
  if (!body.x && !body.p && !body.w) return;
  pad.out++; pad.sentAt = performance.now();
  api('/api/mouse', body).catch(() => {}).finally(() => { pad.out--; flushPad(); });
}
// Pointer speed: slow is precise (less than one to one), fast crosses the screen in a flick. By speed, not by event, so every phone feels the same.
//   v = finger speed in points per millisecond
const padGain = v => (v < .06 ? .7 : v < .3 ? .7 + (v - .06) / .24 : Math.min(6, 1.7 + (v - .3) * 2.2)) * settings.speed;
// The 1 euro filter (Casiez et al.): steadies a slow finger, stays out of the way of a fast one
function steady(minCut = 4, beta = .05) {
  let x = null, t = 0, v = 0;
  const a = (cut, dt) => 1 / (1 + 1000 / (2 * Math.PI * cut * dt));
  return (now, raw) => {
    if (x === null) { x = raw; t = now; return x; }
    const dt = Math.max(1, now - t); t = now;
    v += a(8, dt) * ((raw - x) / dt * 1000 - v);
    return (x += a(minCut + beta * Math.abs(v), dt) * (raw - x));
  };
}
let padLetGo = () => {};
(() => {
  const area = $('#padArea');
  let start = null, moved = 0, maxFingers = 0, last = null;
  const spread = () => { const t = [...pad.touches.values()]; return t.length < 2 ? 0 : Math.hypot(t[0].x - t[1].x, t[0].y - t[1].y); };
  const centre = () => { let x = 0, y = 0; for (const t of pad.touches.values()) { x += t.x; y += t.y; } const n = pad.touches.size || 1; return [x / n, y / n]; };
  let held = null, longDone = false, armed = false, fx, fy, fat = 0, speed = 0, scrolling = null, stopped = false;
  // Scrolling: the way the finger first goes is the way it scrolls; clearly sideways or up-and-down stays exactly that. Letting go mid-swipe lets it glide.
  const roll = (dx, dy) => { const k = 6 * (settings.natural ? 1 : -1); pad.wheel[0] += dy * k; pad.wheel[1] -= dx * k; };
  const scrollBy = (dx, dy) => {
    const s = scrolling || (scrolling = { x: 0, y: 0, axis: null, trail: [] });
    if (!s.axis) {
      s.x += dx; s.y += dy; if (Math.hypot(s.x, s.y) < 7) return;
      s.axis = Math.abs(s.y) > 2 * Math.abs(s.x) ? 'y' : Math.abs(s.x) > 2 * Math.abs(s.y) ? 'x' : 'both';
    }
    if (s.axis === 'y') dx = 0; else if (s.axis === 'x') dy = 0;
    const now = performance.now(); s.trail.push([now, dx, dy]); while (now - s.trail[0][0] > 90) s.trail.shift();
    roll(dx, dy);
  };
  const glide = () => {
    const s = scrolling; scrolling = null; if (!s || !s.axis || s.trail.length < 3 || performance.now() - s.trail.at(-1)[0] > 60) return;
    const span = Math.max(16, s.trail.at(-1)[0] - s.trail[0][0]);
    let vx = s.trail.reduce((a, q) => a + q[1], 0) / span, vy = s.trail.reduce((a, q) => a + q[2], 0) / span, prev = performance.now();
    if (Math.hypot(vx, vy) < .25) return;
    const step = now => {
      const dt = Math.max(0, Math.min(40, now - prev)); prev = now;
      roll(vx * dt, vy * dt); flushPad();
      const f = Math.exp(-dt / 325); vx *= f; vy *= f;   // the same slowing down as on the phone itself
      pad.fling = Math.hypot(vx, vy) > .03 && $('#pad').open ? requestAnimationFrame(step) : 0;
    };
    pad.fling = requestAnimationFrame(step);
  };
  // A tap presses at once and lets go a moment later. If the finger is back before that, it is one long press: a drag, not a double-click.
  const HOLD = 180;
  const release = (a = 'u') => { clearTimeout(pad.hold); pad.hold = 0; pad.down = false; clearInterval(pad.beat); mouse({ b: 'l', a }); };
  const pressDown = pt => {
    pad.down = true; clearInterval(pad.beat); pad.beat = setInterval(() => { if (pad.down) mouse({}); }, 1000);
    if (pt) pointAt(pt, { b: 'l', a: 'd' }); else mouse({ b: 'l', a: 'd' });
  };
  padLetGo = () => { if (pad.down) release(); pad.dragging = false; };
  // touch mode: the spot on the PC screen under a finger
  const spot = (cx, cy) => {
    const a = area.getBoundingClientRect();
    return clampPt([pad.view[0] + (cx - a.left - pad.cur[0]) / ke(), pad.view[1] + (cy - a.top - pad.cur[1]) / ke()]).map(Math.round);
  };
  // put the pointer there now, with a button action in the same request
  const pointAt = (pt, extra) => { pad.at = pt; pad.sent = pt; paintPan(); mouse({ p: pt, ...extra }); };
  const touchMode = () => shotOn && pad.k > 0 && pad.cur && pad.view;
  area.addEventListener('pointerdown', e => {
    area.setPointerCapture(e.pointerId);
    pad.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    clearTimeout(held); longDone = false; pad.touchedAt = Date.now(); if (pad.touches.size === 1) stopped = !!pad.fling; cancelAnimationFrame(pad.fling); pad.fling = 0; pad.trail = [];
    if (pad.touches.size === 1) {
      start = Date.now(); moved = 0; maxFingers = 1;
      // a second tap that stays down starts a drag
      if (pad.hold) { clearTimeout(pad.hold); pad.hold = 0; }   // the button is still down from the tap
      pad.dragArmed = pad.selecting || pad.down;
      pad.downX = e.clientX; pad.downY = e.clientY; armed = false; scrolling = null; speed = 0;
      // touch mode: hold still to right-click where the finger is
      if (touchMode() && !pad.dragArmed) {
        const x = e.clientX, y = e.clientY;
        held = setTimeout(() => {
          if (moved > 8 || pad.touches.size !== 1) return;
          longDone = true; haptic([10, 40, 10]);
          pointAt(spot(x, y), { b: 'r', a: 'c' });
        }, 550);
      }
    }
    if (pad.touches.size === 2 && pad.down && !pad.dragging) release();
    maxFingers = Math.max(maxFingers, pad.touches.size);
    last = centre();
    pad.pinch = pad.touches.size === 2 ? { d: spread(), d0: spread(), c0: last, mode: null } : null;
  });
  area.addEventListener('pointermove', e => {
    if (!pad.touches.has(e.pointerId)) return;
    pad.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const c = centre(), dx = c[0] - last[0], dy = c[1] - last[1]; last = c;
    moved += Math.abs(dx) + Math.abs(dy);
    pad.touchedAt = Date.now();
    if (pad.touches.size >= 2 && pad.pinch && touchMode()) {
      // two fingers in the screen view: spread or pinch to zoom (moving them together still scrolls)
      const pp = pad.pinch, d = spread();
      if (!pp.mode) {
        // fingers spreading or closing a little is a pinch, even while they also travel; only a clean slide scrolls
        const spreadBy = Math.abs(d - pp.d0), travel = Math.hypot(c[0] - pp.c0[0], c[1] - pp.c0[1]);
        if (spreadBy > 18 && spreadBy > travel * 0.35) pp.mode = 'zoom';
        else if (travel > 30 && spreadBy < travel * 0.2) pp.mode = 'scroll';
      }
      if (pp.mode === 'zoom') {
        const z = Math.max(0.5, Math.min(5, pad.zoom * d / pp.d));
        if ((z === 5 || z === 0.5) && z !== pad.zoom) haptic(6);
        pad.zoom = z; localStorage.setItem('pdZoom', z.toFixed(3));
        moved += 20; panBy(dx, dy); showZoom();
      } else if (pp.mode === 'scroll') scrollBy(dx, dy);
      pp.d = d;
    }
    else if (pad.touches.size >= 2) scrollBy(dx, dy);
    else {
      // lifting one finger of two is the end of a scroll, not the start of a move
      if (longDone || (maxFingers >= 2 && !pad.dragging)) return;
      if (pad.dragArmed && !pad.dragging && moved > 6) {
        pad.dragging = true; haptic(10);
        // touch mode: the drag starts where the finger first came down
        if (!pad.down) pressDown(touchMode() ? spot(pad.downX, pad.downY) : null);
      }
      if (touchMode() && pad.dragging) { pad.at = spot(c[0], c[1]); paintPan(); }   // the picture stays; the pointer follows the finger
      else if (touchMode()) {
        // drag the picture: the view moves under the finger, so the pointer goes the other way (but a wobbly tap must not nudge it)
        if (pad.down) return;
        if (!armed) { if (Math.hypot(e.clientX - pad.downX, e.clientY - pad.downY) < (Date.now() - start < 150 ? 8 : 3)) return; armed = true; }
        panBy(dx, dy);
        const now = performance.now(); pad.trail.push([now, dx, dy]); while (pad.trail.length && now - pad.trail[0][0] > 90) pad.trail.shift();
        return;
      } else {
        // a tap always wobbles a little: the pointer sets off only once the finger clearly moves, and then without a jump
        const now = e.timeStamp, away = Math.hypot(e.clientX - pad.downX, e.clientY - pad.downY);
        if (!armed) {
          if (away < (Date.now() - start < 150 ? 8 : 2)) return;
          armed = true; fx = steady(); fy = steady(); fat = now; pad.fpos = [fx(now, c[0]), fy(now, c[1])]; return;
        }
        const nx = fx(now, c[0]), ny = fy(now, c[1]), mx = nx - pad.fpos[0], my = ny - pad.fpos[1], dt = Math.max(1, now - fat);
        pad.fpos = [nx, ny]; fat = now;
        speed += (Math.hypot(mx, my) / dt - speed) * Math.min(1, dt / 25);
        const gain = padGain(speed);
        pad.acc[0] += mx * gain; pad.acc[1] += my * gain;
      }
    }
    flushPad();
  });
  const end = e => {
    pad.touchedAt = Date.now();
    if (!pad.touches.delete(e.pointerId) || pad.touches.size) { if (pad.touches.size) last = centre(); pad.pinch = null; return; }
    clearTimeout(held);
    if (longDone) { pad.lastTap = 0; return; }
    const quick = e.type === 'pointerup' && Date.now() - start < 250 && !armed && !stopped && moved < 14;   // the touch that stops a glide is not a click
    if (maxFingers >= 2 && !quick) glide();
    if (pad.dragging) {
      pad.dragging = false; release();   // goes out after the last bit of the drag
      if (pad.selecting) { setSelect(false); $('#padCopy').classList.add('hint'); }   // next step: copy it
    }
    else if (pad.down && maxFingers === 1) {   // the second touch of two
      if (quick) { release('uc'); haptic(6); pad.lastTap = Date.now(); padCheckFocus(); return; }
      release();
    }
    else if (touchMode() && maxFingers === 1 && !quick && pad.trail.length > 1) {
      // a flick keeps the picture going for a moment, slowing down
      const t = pad.trail, span = Math.max(16, t.at(-1)[0] - t[0][0]);
      let vx = t.reduce((a, s) => a + s[1], 0) / span, vy = t.reduce((a, s) => a + s[2], 0) / span;
      pad.trail = [];
      if (Math.hypot(vx, vy) > 0.3 && !pad.edge) {
        let prev = performance.now();
        const step = now => {
          const dt = Math.min(32, now - prev); prev = now;
          panBy(vx * dt, vy * dt); pad.touchedAt = Date.now();
          const f = Math.pow(0.92, dt / 16); vx *= f; vy *= f;
          pad.fling = Math.hypot(vx, vy) > 0.03 && !pad.edge ? requestAnimationFrame(step) : 0;
        };
        pad.fling = requestAnimationFrame(step);
      }
    }
    else if (quick && maxFingers >= 2) { mouse({ b: 'r', a: 'c' }); haptic(8); }
    else if (quick && touchMode()) {
      // tap: click right there. A second tap close by soon after clicks the same spot (a double-click).
      const again = pad.tapAt && Date.now() - pad.lastTap < 450 && Math.hypot(e.clientX - pad.tapAt[0], e.clientY - pad.tapAt[1]) < 30;
      pressDown(again ? null : spot(e.clientX, e.clientY)); pad.hold = setTimeout(() => release(), HOLD);
      haptic(6); pad.lastTap = Date.now(); pad.tapAt = [e.clientX, e.clientY]; padCheckFocus(); return;
    }
    else if (quick) { pressDown(null); pad.hold = setTimeout(() => release(), HOLD); haptic(6); pad.lastTap = Date.now(); padCheckFocus(); return; }
    pad.lastTap = 0;
  };
  area.addEventListener('pointerup', end);
  area.addEventListener('pointercancel', end);
})();

// ---------- typing on the PC ----------
// A hidden text field holds the phone's keyboard. Whatever changes in it is sent on as typing or
// backspaces (this also copes with keyboards that rewrite the whole word as you go).
(() => {
  const box = $('#padType'), btn = $('#padKb'), PAD = '\u200b';   // a hidden character, so backspace on "empty" still counts
  let prev = PAD, queue = Promise.resolve();
  const send = (path, body) => { queue = queue.then(() => api(path, body).catch(() => {})); };
  const reset = () => { box.value = prev = PAD; box.setSelectionRange(1, 1); };
  const kbOpen = () => document.activeElement === box;
  const setPressed = on => { btn.setAttribute('aria-pressed', on); btn.classList.remove('hint'); };
  window.padKeyboard = on => {
    if (on) { box.style.pointerEvents = 'auto'; reset(); box.focus(); setPressed(true); }
    else { box.blur(); setPressed(false); }
    box.style.pointerEvents = 'none';
  };
  btn.onclick = () => { haptic(8); pad.touchedAt = Date.now(); window.padKeyboard(!kbOpen()); };
  // copy and paste on the PC. In the same queue as the typing, so a paste lands after the words before it
  for (const [id, key] of [['#padCopy', 'c'], ['#padPaste', 'v']]) {
    $(id).addEventListener('pointerdown', e => e.preventDefault());   // keeps the phone's keyboard open
    $(id).addEventListener('mousedown', e => e.preventDefault());
    $(id).onclick = () => {
      haptic(8); pad.touchedAt = Date.now(); $('#padCopy').classList.remove('hint');
      queue = queue.then(() => api('/api/key', { combo: 'ctrl+' + key }))
        .catch(e => toast(e.message === 'Failed to fetch' ? 'Your PC is not reachable' : e.message));
    };
  }
  box.addEventListener('blur', () => setPressed(false));
  box.addEventListener('input', () => {
    if (box.value === prev) return;
    const now = box.value;
    let i = 0; while (i < prev.length && i < now.length && prev[i] === now[i]) i++;
    let back = prev.length - i; const add = now.slice(i);
    if (!now.startsWith(PAD)) back = Math.max(0, back - 1);   // the hidden character itself was deleted
    for (let n = 0; n < back; n++) send('/api/key', { combo: 'backspace' });
    add.replaceAll(PAD, '').split('\n').forEach((part, j) => {
      if (j) send('/api/key', { combo: 'enter' });
      if (part) send('/api/type', { text: part });
    });
    pad.touchedAt = Date.now();
    prev = now;
    if (!now.startsWith(PAD) || now.includes('\n') || (now.length > 60 && /\s$/.test(now))) reset();
  });
  // the keyboard's own Enter on some phones never reaches "input"
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); send('/api/key', { combo: 'enter' }); }
    else if (e.key === 'Tab') { e.preventDefault(); send('/api/key', { combo: 'tab' }); }
  });
  // tapping the picture must not take the focus away, or the keyboard would close
  $('#padArea').addEventListener('touchstart', e => { if (kbOpen()) e.preventDefault(); }, { passive: false });
  // after a click on the PC: is it a text field now? Then offer the keyboard (phones open it only on a tap)
  window.padCheckFocus = () => setTimeout(async () => {
    try {
      const { text } = await api('/api/focus');
      if (text && !kbOpen()) { btn.classList.add('hint'); haptic(6); }
      else if (!text) btn.classList.remove('hint');
    } catch {}
  }, 350);
  $('#pad').addEventListener('close', () => { box.blur(); btn.classList.remove('hint'); });
})();

// installable as an app where the browser allows it (HTTPS, so the relay address; plain home addresses can't)
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
