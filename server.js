// Phone Deck: a phone-as-Stream-Deck server for Windows. Home network only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, exec, execFile } = require('child_process');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 8777;
const DIR = __dirname;
// Your layout, pairings and toggle states live in DATA: next to the code when run from the
// repo, or in %APPDATA%\\Phone Deck when installed (the tray sets PHONE_DECK_DATA).
const DATA = process.env.PHONE_DECK_DATA || DIR;
// on a Mac, stop when the menu bar app is gone (killed or crashed), so the next start finds the port free
if (process.platform === 'darwin' && process.env.PHONE_DECK_DATA) setInterval(() => { if (process.ppid === 1) process.exit(0); }, 1000).unref();
fs.mkdirSync(DATA, { recursive: true });
const CFG = path.join(DATA, 'config.json');
const TOK = path.join(DATA, 'tokens.json');
const DEFAULT = path.join(DIR, process.platform === 'darwin' ? 'config.default.mac.json' : 'config.default.json');
if (!fs.existsSync(CFG) && fs.existsSync(DEFAULT)) fs.copyFileSync(DEFAULT, CFG);
const PUB = path.join(DIR, 'public');
// Lucide icons (ISC licence), one consistent line-icon set
const ICONS = path.join(DIR, 'node_modules', 'lucide-static', 'icons');
let iconList = null;
function iconNames() {
  if (!iconList) iconList = fs.readdirSync(ICONS).filter(f => f.endsWith('.svg')).map(f => f.slice(0, -4));
  return iconList;
}

let config = JSON.parse(fs.readFileSync(CFG, 'utf8'));
// Paired phones: [{ t: token, name, added, seen }]. Older files held bare tokens.
let phones = (fs.existsSync(TOK) ? JSON.parse(fs.readFileSync(TOK, 'utf8')) : [])
  .map((p, i) => typeof p === 'string' ? { t: p, name: 'Phone ' + (i + 1), added: 0, seen: 0 } : p);
const savePhones = () => fs.writeFileSync(TOK, JSON.stringify(phones, null, 1));
const phoneId = t => crypto.createHash('sha256').update(t).digest('hex').slice(0, 10);
// what each paired phone is: kind, system, model, browser (kept on this PC only)
const { describe, nameFor, AUTO } = require('./devices');
function freeName(base, me) { let name = base; for (let n = 2; phones.some(x => x !== me && x.name === name); n++) name = `${base} (${n})`; return name; }
function phoneList() {
  const list = phones.map(p => ({ id: phoneId(p.t), name: p.name, added: p.added, seen: p.seen, live: [...clients].some(c => c.token === p.t), about: p.about || {}, ip: p.ip }))
    .sort((a, b) => b.live - a.live || b.seen - a.seen);
  // the same address, system and screen: one phone paired more than once. Say so on the older ones
  list.forEach((p, i) => { const a = p.about, twin = p.ip && a.w && list.slice(0, i).find(q => q.ip === p.ip && q.about.os === a.os && q.about.w === a.w && q.about.h === a.h); if (twin) p.twin = twin.name; });
  return list.map(({ ip, ...p }) => p);
}
let seenDirty = false;
setInterval(() => { if (seenDirty) { seenDirty = false; savePhones(); } }, 60000);
// on/off state of toggle buttons, by button id
const STATE = path.join(DATA, 'state.json');
// A stable id so the phone can tell this PC apart from others when it searches the network.
const IDF = path.join(DATA, 'id.txt');
const SERVER_ID = fs.existsSync(IDF) ? fs.readFileSync(IDF, 'utf8').trim() : (() => { const v = crypto.randomBytes(8).toString('hex'); fs.writeFileSync(IDF, v); return v; })();
// The PC's name on the home network (Windows and macOS answer to <name>.local).
const HOST = os.hostname().toLowerCase().replace(/\.local$/, '').replace(/[^a-z0-9-]/g, '-');
const PC_NAME = HOST + '.local';
let toggles = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
function setToggle(id, on) {
  if (!/^[\w-]{1,40}$/.test(id || '')) return;
  toggles[id] = !!on;
  fs.writeFileSync(STATE, JSON.stringify(toggles));
}
let pin = newPin();
let wrongPins = 0;

function newPin() { return String(crypto.randomInt(100000, 1000000)); }

// ---------- home-network guard ----------
function cleanIp(ip) { return (ip || '').replace(/^::ffff:/, ''); }
function isLocalhost(ip) { ip = cleanIp(ip); return ip === '127.0.0.1' || ip === '::1'; }
// Only this computer's own pages count as "on the PC": a website can point a name of its own at 127.0.0.1, and it would
// arrive here from this computer too. So the address asked for must be one of these.
function localName(host) { return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host || ''); }
// a request that another website makes through a browser. Opening Phone Deck from a link is fine.
function fromOtherSite(req) {
  const h = req.headers, o = h.origin;
  if (o !== undefined) { let host = ''; try { host = new URL(o).host; } catch {} if (!host || host !== String(h.host || '').toLowerCase().replace(/:80$/, '')) return true; }
  const s = h['sec-fetch-site'];
  return !!s && s !== 'same-origin' && s !== 'none' && !(req.method === 'GET' && h['sec-fetch-mode'] === 'navigate' && h['sec-fetch-dest'] === 'document');
}
function isHome(ip) {
  ip = cleanIp(ip);
  if (isLocalhost(ip)) return true;
  const m = ip.match(/^(\d+)\.(\d+)\./);
  if (!m) return /^fe80:/i.test(ip); // IPv6 link-local
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 100 && b >= 64 && b <= 127); // last: Tailscale
}
// what the person calls this computer ("Max's MacBook" on a Mac, the PC name on Windows)
let COMPUTER = os.hostname().replace(/\.local$/i, '');
if (process.platform === 'darwin') try { COMPUTER = require('child_process').execFileSync('/usr/sbin/scutil', ['--get', 'ComputerName'], { timeout: 2000 }).toString().trim() || COMPUTER; } catch {}
let opened = 0;    // when a phone last opened the page over Wi-Fi: tells the pairing page that the network is fine
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal && isHome(n.address) && !n.address.startsWith('172.') && !n.address.startsWith('100.')) return n.address;
    }
  }
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) return n.address;
  return 'localhost';
}

// ---------- helper: sends keys, reads levels (helper.ps1 on Windows, helper-mac.js on macOS) ----------
let fgApp = '', locked = false;   // locked: the window in front has administrator rights, so Windows ignores what we send
const MAC = process.platform === 'darwin';
const helper = MAC
  ? spawn(process.execPath, [path.join(DIR, 'helper-mac.js')], { stdio: ['pipe', 'pipe', 'inherit'] })
  : spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(DIR, 'helper.ps1')],
    { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
let outBuf = '';
helper.stdout.on('data', d => {
  outBuf += d;
  let i;
  while ((i = outBuf.indexOf('\n')) >= 0) {
    const line = outBuf.slice(0, i).trim();
    outBuf = outBuf.slice(i + 1);
    if (line.startsWith('fg ')) {
      const name = line.slice(3);
      if (name && name !== fgApp) { fgApp = name; broadcast(); }
    } else if (line.startsWith('lk ')) {
      const v = line === 'lk 1'; if (v !== locked) { locked = v; broadcast(); }
    } else if (line.startsWith('np ')) {
      let v = {}; try { v = JSON.parse(Buffer.from(line.slice(3), 'base64').toString('utf8') || '{}'); } catch {}
      if (npWaiter) { const w = npWaiter; npWaiter = null; w(v); }
    } else if (line.startsWith('sc ')) {
      const p = line.slice(3).split(' '), b64 = p.pop(), [x, y, W, H, ax, ay, SW, SH] = p.map(Number);
      const w = scWaiters.shift(); if (w) w({ x, y, W, H, ax, ay, SW, SH, jpg: b64 ? Buffer.from(b64, 'base64') : null });
    } else if (/^(st|ca|fw|ul|dk|qt|ao|au|mt|bt|sk) ?/.test(line)) {
      const w = askWaiters[line.slice(0, 2)].shift(); if (w) w(line.slice(3).trim());
    } else if (line.startsWith('fx ')) {
      const w = fxWaiters.shift(); if (w) w(line.slice(3).trim() === '1');
    } else if (line.startsWith('xi ')) {
      let v = {}; try { v = JSON.parse(Buffer.from(line.slice(3), 'base64').toString('utf8') || '{}'); } catch {}
      const w = xiWaiters.shift(); if (w) w(v);
    } else if (line.startsWith('ra ')) {
      try { seedApps(JSON.parse(Buffer.from(line.slice(3), 'base64').toString('utf8'))); } catch {}
    } else if (line.startsWith('res ')) {
      const w = resWaiters.shift();
      if (w) { const [v, m] = line.slice(4).split(' ').map(Number); w({ value: v, muted: m === 1 }); }
    } else if (line.startsWith('rec') && recordWaiter) {
      const vks = line.slice(3).trim();
      recordWaiter(vks ? vks.split(',').map(Number) : null); recordWaiter = null;
    }
  }
});
let recordWaiter = null;
const resWaiters = [];
// other questions: each answer starts with the same two letters as the question
const askWaiters = { st: [], ca: [], fw: [], ul: [], dk: [], qt: [], ao: [], au: [], mt: [], bt: [], sk: [] };
function ask(line, fallback = null) {
  const list = askWaiters[line.slice(0, 2)];
  return new Promise(ok => {
    list.push(ok); toHelper(line);
    // a late answer still takes its own place in the line, so the next one isn't mixed up
    setTimeout(() => ok(fallback), 4000);
  });
}
function query(line) { return new Promise(ok => { resWaiters.push(ok); toHelper(line); }); }

// ---------- levels (sliders) ----------
const TARGET = /^(volume|mic|song|brightness|app:[\w .-]{1,60})$/;
const latest = {};   // target -> value waiting to be set
const busy = {};     // target -> a set is in flight
async function setLevel(target, value) {
  latest[target] = Math.round(Math.max(0, Math.min(100, Number(value) || 0)));
  if (busy[target]) return null; // the running set will pick up the newest value
  busy[target] = true;
  let r;
  try {
    while (latest[target] !== undefined) {
      const v = latest[target]; delete latest[target];
      r = await query(`ls ${target} ${v}`);
    }
  } finally { busy[target] = false; }
  return r;
}
helper.on('exit', code => { console.error('Helper stopped (' + code + '). Exiting.'); process.exit(1); });
const toHelper = line => helper.stdin.write(line + '\n');
setInterval(() => toHelper('f'), 400);

// ---------- keys ----------
const VK = {
  ctrl: 0x11, control: 0x11, shift: 0x10, alt: 0x12, win: 0x5B, cmd: 0x5B,
  enter: 0x0D, return: 0x0D, esc: 0x1B, escape: 0x1B, tab: 0x09, space: 0x20, backspace: 0x08,
  delete: 0x2E, del: 0x2E, insert: 0x2D, home: 0x24, end: 0x23, pgup: 0x21, pageup: 0x21, pgdn: 0x22, pagedown: 0x22,
  left: 0x25, up: 0x26, right: 0x27, down: 0x28, capslock: 0x14, printscreen: 0x2C, menu: 0x5D,
  playpause: 0xB3, next: 0xB0, prev: 0xB1, stop: 0xB2, mute: 0xAD, voldown: 0xAE, volup: 0xAF,
  plus: 0xBB, '=': 0xBB, '-': 0xBD, minus: 0xBD, '`': 0xC0, '/': 0xBF, '\\': 0xDC, '[': 0xDB, ']': 0xDD,
  ';': 0xBA, "'": 0xDE, ',': 0xBC, '.': 0xBE, period: 0xBE, comma: 0xBC,
  num0: 0x60, num1: 0x61, num2: 0x62, num3: 0x63, num4: 0x64, num5: 0x65, num6: 0x66, num7: 0x67, num8: 0x68, num9: 0x69,
  'num*': 0x6A, numplus: 0x6B, 'num-': 0x6D, 'num.': 0x6E, 'num/': 0x6F, pause: 0x13, scrolllock: 0x91,
};
// vk -> the name we write back (first name in VK wins, so "ctrl" not "control")
const NAME = {};
for (const [n, v] of Object.entries(VK)) if (NAME[v] === undefined && n !== 'plus') NAME[v] = n;
function nameOf(vk) {
  if ((vk >= 0x41 && vk <= 0x5A) || (vk >= 0x30 && vk <= 0x39)) return String.fromCharCode(vk).toLowerCase();
  if (vk >= 0x70 && vk <= 0x87) return 'f' + (vk - 0x6F);
  return NAME[vk] || null;
}
async function recordCombo() {
  if (recordWaiter) throw new Error('Already recording');
  const p = new Promise(ok => { recordWaiter = ok; });
  toHelper('r');
  const vks = await p;
  if (!vks) return null;
  const names = vks.map(nameOf);
  return names.includes(null) ? null : names.join('+');
}
function vkOf(k) {
  k = k.toLowerCase();
  if (VK[k] !== undefined) return VK[k];
  if (/^[a-z0-9]$/.test(k)) return k.toUpperCase().charCodeAt(0);
  const f = k.match(/^f([1-9]|1\d|2[0-4])$/);
  if (f) return 0x6F + Number(f[1]);
  return null;
}
function parseCombo(combo) {
  // "ctrl++" is not supported; write "ctrl+plus"
  const parts = combo.split('+').filter(Boolean);
  const vks = parts.map(vkOf);
  if (!parts.length || vks.includes(null)) return null;
  return vks;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

// An action is steps joined by " ; ". A step is one of:
//   ctrl+k ctrl+s   key combos, pressed one after another
//   type:hello      types text
//   open:https://…  opens a link, file or app
//   wait:200        pauses (milliseconds)
//   run:command     runs a command on the PC, hidden (cmd.exe on Windows, sh on Mac)
//   web:https://…   calls a web address from the PC; "web:POST https://… {json}" sends data
//   focus:chrome    brings a window forward, by app name or part of its title
//   pc:quiet on     this PC: dark, quiet, mute, mic on/off (or neither: the other way), awake on/off/<minutes>, volume 30,
//                   sound <name> (or just sound: the next output), screen off
//   obs:scene Live  OBS Studio: scene <name>, record, stream, pause, replay, mute <source>, raw <Request> {json}
const STEPS = /^(type|open|wait|run|web|focus|obs|pc):([\s\S]*)$/;
const PC_CMDS = /^((dark|quiet|mute|mic|awake)(\s+(on|off))?|awake\s+\d{1,4}|volume\s+\d{1,3}|sound(\s+\S.*)?|screen\s+off)$/i;
const OBS_CMDS = /^(scene\s+\S.*|record|stream|pause|replay|mute\s+\S.*|raw\s+\w+[\s\S]*)$/i;
function check(action) {
  for (const step of String(action).split(/\s*;\s*/).filter(Boolean)) {
    const m = step.match(STEPS);
    if (m) {
      const v = m[2].trim();
      if (m[1] === 'web' && !/^(?:(GET|POST|PUT|PATCH|DELETE)\s+)?https?:\/\/\S+/i.test(v)) return 'web: needs an address starting with http:// or https://';
      if (m[1] === 'obs' && !OBS_CMDS.test(v)) return 'obs: use scene <name>, record, stream, pause, replay, mute <source> or raw <Request>';
      if (m[1] === 'pc' && !PC_CMDS.test(v)) return 'pc: use dark, quiet, mute, mic or awake with on or off, awake 60, volume 30, sound <name>, or screen off';
      if ((m[1] === 'run' || m[1] === 'focus') && !v) return m[1] + ': needs something after the colon';
      continue;
    }
    for (const combo of step.trim().split(/\s+/)) if (!parseCombo(combo)) return 'Unknown key: ' + combo;
  }
  return null;
}
function checkButtons(list, depth = 0) {
  if (depth > 8) return 'Folders nested too deep';
  for (const b of list || []) {
    let e;
    if (b.folder) { e = checkButtons(b.buttons, depth + 1); if (e) return e; continue; }
    if (b.kind === 'slider') e = TARGET.test(b.target || '') ? null : 'unknown slider target';
    else if (b.kind === 'status') e = /^(clock|timer|pomodoro|nowplaying|mic|stats|temp|awake|weather|dark|quiet|sound|batteries|level|photos)$/.test(b.source || '') ? null : 'unknown status';
    else if (b.kind === 'dial') e = check(b.left || '') || check(b.right || '') || (!b.left || !b.right ? 'needs both directions' : null);
    else if (b.kind === 'toggle') e = check(b.do || '') || (b.off ? check(b.off) : null) || (!b.id ? 'missing id' : null);
    else e = check(b.do || '');
    if (e) return `${b.label}: ${e}`;
  }
  return null;
}
// {date} and {time} in typed text become today's date and the time, the way this PC writes them
const fillIn = t => t.replace(/\{(date|time)\}/g, (_, k) => k === 'date' ? new Date().toLocaleDateString() : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
async function run(action) {
  const err = check(action);
  if (err) throw new Error(err);
  for (const step of String(action).split(/\s*;\s*/).filter(Boolean)) {
    const m = step.match(STEPS);
    if (!m) {
      for (const combo of step.trim().split(/\s+/)) { toHelper('k ' + parseCombo(combo).join(',')); await sleep(60); }
    } else if (m[1] === 'type') toHelper('t ' + Buffer.from(fillIn(m[2]), 'utf8').toString('base64'));
    else if (m[1] === 'wait') await sleep(Math.min(Number(m[2]) || 0, 10000));
    else if (m[1] === 'open') { const t = m[2].trim().replace(/"/g, ''); exec(MAC ? `open "${t}"` : `start "" "${t}"`); }
    else if (m[1] === 'run') exec(m[2].trim(), { windowsHide: true, cwd: os.homedir() });
    else if (m[1] === 'focus') {
      const name = m[2].trim();
      if (MAC) exec(`open -a '${name.replace(/["'\\]/g, '')}'`);
      else toHelper('w ' + Buffer.from(name, 'utf8').toString('base64'));
      await sleep(150);
    }
    else if (m[1] === 'obs') await obsStep(m[2]);
    else if (m[1] === 'pc') await pcStep(m[2].trim());
    else if (m[1] === 'web') {
      const w = m[2].trim().match(/^(?:(GET|POST|PUT|PATCH|DELETE)\s+)?(\S+)\s*([\s\S]*)$/i);
      const body = w[3] || undefined;
      const r = await fetch(w[2], { method: (w[1] || (body ? 'POST' : 'GET')).toUpperCase(), body,
        headers: body ? { 'content-type': /^[[{]/.test(body) ? 'application/json' : 'text/plain' } : undefined, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`The web address answered ${r.status}`);
    }
  }
}

// ---------- version and updates (checks GitHub once in a while) ----------
const VERSION = require('./package.json').version;
let update = null; // { version, url, exe } when a newer release exists
const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function checkUpdate() {
  try {
    // the Mac app has its own release, with the version in its title
    const r = await fetch('https://api.github.com/repos/maximaker/phone-deck/releases/' + (MAC ? 'tags/mac-beta' : 'latest'), { headers: { 'user-agent': 'phone-deck', accept: 'application/vnd.github+json' } });
    if (!r.ok) return;
    const j = await r.json();
    const v = MAC ? (String(j.name || '').match(/\d+\.\d+\.\d+/) || [''])[0] : String(j.tag_name || '').replace(/^v/, '');
    const exe = (j.assets || []).find(a => /\.exe$/i.test(a.name));
    update = v && newer(v, VERSION) ? { version: v, url: j.html_url, exe: exe && exe.browser_download_url } : null;
  } catch {}
}
if (process.env.PHONE_DECK_NO_UPDATE_CHECK !== '1') { setTimeout(checkUpdate, 20000); setInterval(checkUpdate, 6 * 3600 * 1000); }

// ---------- OBS Studio (obs-websocket 5, built into OBS 28+) ----------
const OBSF = path.join(DATA, 'obs.json');

// ---------- use away from home (through the relay) ----------
const { startRemote } = require('./remote');
const REMOTEF = path.join(DATA, 'remote.json');
const RELAY = (process.env.PHONE_DECK_RELAY || 'https://relay.heymax.im').replace(/\/$/, '');
const REMOTE_MARK = crypto.randomBytes(24).toString('hex'); // tells this server a request came through the relay
let remoteCfg = {}; try { remoteCfg = JSON.parse(fs.readFileSync(REMOTEF, 'utf8')); } catch {}
if (!remoteCfg.id) { remoteCfg = { on: false, id: crypto.randomBytes(16).toString('hex'), secret: crypto.randomBytes(32).toString('hex') }; fs.writeFileSync(REMOTEF, JSON.stringify(remoteCfg)); }
let remoteState = 'off', remoteLink = null;
const awayLink = () => remoteCfg.on ? `${remoteCfg.relay || RELAY}/to/${remoteCfg.id}` : null;
function applyRemote() {
  if (remoteLink) { remoteLink.stop(); remoteLink = null; }
  remoteState = 'off';
  if (remoteCfg.on) remoteLink = startRemote({ relay: remoteCfg.relay || RELAY, id: remoteCfg.id, secret: remoteCfg.secret, port: PORT, mark: REMOTE_MARK, onState: s => { remoteState = s; } });
}
setTimeout(applyRemote, 1000);
let obsCfg = fs.existsSync(OBSF) ? JSON.parse(fs.readFileSync(OBSF, 'utf8')) : { url: 'ws://127.0.0.1:4455', password: '' };
let obsSock = null, obsReady = null, obsSeq = 0;
const obsWait = new Map();
function obsConnect() {
  if (obsReady) return obsReady;
  obsReady = new Promise((ok, bad) => {
    let ws;
    try { ws = new WebSocket(obsCfg.url || 'ws://127.0.0.1:4455'); } catch (e) { obsReady = null; return bad(new Error('Bad OBS address')); }
    let settled = false;
    const fail = msg => {
      if (settled) return; settled = true;
      obsReady = null; obsSock = null;
      ws.onerror = ws.onclose = ws.onmessage = null;   // closing fires these again; stop here
      try { ws.close(); } catch {}
      bad(new Error(msg));
    };
    const t = setTimeout(() => fail('OBS did not answer. Is it open, with the WebSocket server on?'), 4000);
    ws.onerror = () => { clearTimeout(t); fail('Could not reach OBS. Is it open, with the WebSocket server on?'); };
    ws.onclose = ev => {
      clearTimeout(t); const was = settled; settled = true; obsReady = null; obsSock = null;
      for (const w of obsWait.values()) w.bad(new Error("OBS closed the connection")); obsWait.clear();
      if (!was) bad(new Error(ev.code === 4009 ? "Wrong OBS password" : "OBS closed the connection"));
    };
    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.op === 0) { // Hello
        const ident = { rpcVersion: 1 };
        const a = m.d.authentication;
        if (a) {
          if (!obsCfg.password) { clearTimeout(t); return fail('OBS wants a password. Copy it from OBS into the PC page.'); }
          const secret = crypto.createHash('sha256').update(obsCfg.password + a.salt).digest('base64');
          ident.authentication = crypto.createHash('sha256').update(secret + a.challenge).digest('base64');
        }
        ws.send(JSON.stringify({ op: 1, d: ident }));
      } else if (m.op === 2) { clearTimeout(t); obsSock = ws; ok(ws); } // Identified
      else if (m.op === 7) { // RequestResponse
        const w = obsWait.get(m.d.requestId); if (!w) return;
        obsWait.delete(m.d.requestId);
        if (m.d.requestStatus.result) w.ok(m.d.responseData || {}); else w.bad(new Error(m.d.requestStatus.comment || 'OBS refused: ' + m.d.requestType));
      }
    };
  });
  return obsReady;
}
async function obs(requestType, requestData) {
  const ws = await obsConnect();
  const requestId = 'r' + (++obsSeq);
  return new Promise((ok, bad) => {
    obsWait.set(requestId, { ok, bad });
    setTimeout(() => { if (obsWait.delete(requestId)) bad(new Error('OBS did not answer')); }, 5000);
    ws.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
  });
}
// obs:scene Gameplay · obs:record · obs:stream · obs:mute Mic/Aux · obs:pause · obs:replay · obs:raw RequestType {json}
async function obsStep(arg) {
  const [cmd, ...rest] = arg.trim().split(/\s+/);
  const name = rest.join(' ');
  switch ((cmd || '').toLowerCase()) {
    case 'scene': return obs('SetCurrentProgramScene', { sceneName: name });
    case 'record': return obs('ToggleRecord');
    case 'stream': return obs('ToggleStream');
    case 'pause': return obs('ToggleRecordPause');
    case 'replay': return obs('SaveReplayBuffer');
    case 'mute': return obs('ToggleInputMute', { inputName: name });
    case 'raw': { const m = name.match(/^(\w+)\s*([\s\S]*)$/); return obs(m[1], m[2] ? JSON.parse(m[2]) : undefined); }
    default: throw new Error('Unknown OBS command: ' + cmd);
  }
}

// ---------- live updates ----------
const clients = new Set();
function pageFor(app) {
  const a = (app || '').toLowerCase();
  const hit = config.pages.find(p => (p.apps || []).some(x => x.toLowerCase() === a));
  return (hit || config.pages.find(p => !(p.apps || []).length) || config.pages[0] || {}).id || null;
}
// ---------- home screen: the apps used most on this PC ----------
// Every 5 s the app in front gets 5 s more, counted per day; the home screen ranks by the last 14 days.
const USAGE = path.join(DATA, 'usage.json');
let usage = {}; try { usage = JSON.parse(fs.readFileSync(USAGE, 'utf8')); } catch {}
let usageDirty = false;
const xiWaiters = [], fxWaiters = [];
// trackpad screen view: one capture at a time, shared by every phone asking meanwhile
const scWaiters = []; let shotPending = null;
// the last few hundred trackpad requests, for working out screen-view problems (read on the PC only: /api/trace)
const trace = []; const traceAdd = (...a) => { trace.push([Date.now() % 1e6, ...a]); if (trace.length > 400) trace.shift(); };
let shotKey = '';
const pressed = {}; let letGo = null;   // mouse buttons a phone holds down
async function screenShot(w, cw, ch) {
  // two phones asking at once share a picture only if they asked for the same one
  const key = `${w} ${cw} ${ch}`;
  while (shotPending && shotKey !== key) await shotPending;
  if (shotPending) return shotPending;
  shotKey = key;
  shotPending = new Promise(ok => {
    scWaiters.push(ok); toHelper('sc ' + w + (cw && ch ? ` ${cw} ${ch}` : ''));
    setTimeout(() => { const i = scWaiters.indexOf(ok); if (i >= 0) { scWaiters.splice(i, 1); ok({}); } }, 5000);
  }).finally(() => { shotPending = null; });
  return shotPending;
}
const NOT_APPS = new Set(['', 'explorer', 'applicationframehost', 'shellexperiencehost', 'startmenuexperiencehost',
  'searchhost', 'searchapp', 'lockapp', 'idle', 'textinputhost', 'shellhost', 'loginwindow', 'dock', 'systemuiserver',
  'credentialuibroker', 'consent', 'pickerhost', 'lockscreencontent', 'useroobebroker', 'securityhealthhost', 'openwith', 'rundll32', 'taskmgr', 'dllhost', 'werfault', 'screenclippinghost', 'snippingtool']);
const APP_NAME = /^[\w .+-]{1,60}$/;
const today = () => new Date().toISOString().slice(0, 10);
// file, proper name and icon of apps. On Windows a script of its own does it, so keys never wait for it.
function appInfos(list) {
  if (MAC) return Promise.all(list.map(a => new Promise(ok => {
    xiWaiters.push(ok); toHelper('x ' + Buffer.from(a.name, 'utf8').toString('base64'));
    setTimeout(() => { const i = xiWaiters.indexOf(ok); if (i >= 0) { xiWaiters.splice(i, 1); ok({}); } }, 8000);
  }))).then(r => Object.fromEntries(list.map((a, i) => [a.name, r[i]])));
  return new Promise(ok => {
    const p = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(DIR, 'app-info.ps1')], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let out = ''; const t = setTimeout(() => p.kill(), 60000);
    p.stdout.on('data', d => { out += d; }); p.on('error', () => ok({}));
    p.on('close', () => { clearTimeout(t); try { ok(JSON.parse(out)); } catch { ok({}); } });
    p.stdin.on('error', () => {}); p.stdin.end(JSON.stringify(list));
  });
}
const appInfo = async name => (await appInfos([{ name, path: (usage[name] || {}).path }]))[name] || {};
// store apps move with every update and icons change: look again at each start, and twice a day
async function refreshApps() {
  const list = Object.entries(usage).filter(([n, u]) => u.path && !u.hidden && isApp(n)).map(([name, u]) => ({ name, path: u.path }));
  if (!list.length) return;
  const got = await appInfos(list);
  for (const { name } of list) {
    const u = usage[name], i = got[name];
    if (!u || !i) continue;
    for (const k of ['path', 'icon', 'aumid']) if (i[k]) u[k] = i[k];
    if (i.desc) u.desc = String(i.desc).slice(0, 60);
    if (i.path) delete u.gone; else u.gone = true;   // uninstalled, or a one-time installer
    usageDirty = true;
  }
}
if (!MAC) { setTimeout(refreshApps, 6000); setInterval(refreshApps, 12 * 3600 * 1000); }
// things that run by themselves and are never opened by hand
const isApp = n => !NOT_APPS.has(n.toLowerCase()) && !/(notifier|updater?|crashhandler|installer|setup|uninstall)$/i.test(n);
setInterval(async () => {
  const name = fgApp;
  if (!APP_NAME.test(name) || !isApp(name)) return;
  const u = usage[name] || (usage[name] = { days: {} });
  const d = today(); u.days[d] = (u.days[d] || 0) + 5; u.last = Date.now(); usageDirty = true;
  if (!u.asked) {
    u.asked = true;
    const info = await appInfo(name);
    if (info.path) u.path = info.path;
    if (info.desc) u.desc = String(info.desc).slice(0, 60);
    if (info.icon) u.icon = info.icon;
    if (info.aumid) u.aumid = info.aumid;
  }
}, 5000);
// first day on a Mac: Home starts with the apps that are open now; real use then sorts them
async function seedApps(names) {
  for (const name of names) {
    if (usage[name] || !APP_NAME.test(name) || NOT_APPS.has(name.toLowerCase())) continue;
    const info = await appInfo(name);
    usage[name] = { days: { [today()]: 30 }, last: Date.now(), asked: true, path: info.path, desc: info.desc, icon: info.icon };
    usageDirty = true;
  }
}
if (MAC && Object.keys(usage).length < 6) setTimeout(() => toHelper('ra'), 1500);
// pinned apps that are open now get their icon right away
setTimeout(async () => {
  for (const [name, u] of Object.entries(usage)) if (u.pin && !u.icon) {
    const info = await appInfo(name);
    if (info.icon) { u.icon = info.icon; u.path = info.path || u.path; u.asked = true; usageDirty = true; }
  }
}, 3000);
setInterval(() => {
  if (!usageDirty) return; usageDirty = false;
  const cut = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  for (const u of Object.values(usage)) for (const k of Object.keys(u.days || {})) if (k < cut) delete u.days[k];
  fs.writeFile(USAGE, JSON.stringify(usage), () => {});
}, 60000);
function homeApps() {
  const cut = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
  // pinned apps first, in their order, whether used lately or not; then the rest by use
  const time = u => Object.entries(u.days || {}).reduce((n, [k, v]) => n + (k >= cut ? v : 0), 0);
  const all = Object.entries(usage).filter(([n, u]) => !u.hidden && (u.pin || (isApp(n) && !u.gone)));
  // one program can show up under two spellings (RustDesk, rustdesk): keep the one we know more about, with the time of both
  const one = new Map();
  for (const e of all) { const k = e[0].toLowerCase(), o = one.get(k); one.set(k, !o ? [...e, time(e[1])] : [...(e[1].icon && !o[1].icon ? e : o.slice(0, 2)), o[2] + time(e[1])]); }
  return [...one.values()]
    .map(([app, u, secs]) => {
      const page = config.pages.find(p => (p.apps || []).some(x => x.toLowerCase() === app.toLowerCase()));
      return { app, secs, pin: u.pin || 0, name: u.name || (page && page.name) || u.desc || app, page: page ? page.id : null,
        icon: u.icon ? 'data:image/png;base64,' + u.icon : null };
    })
    .filter(a => a.pin || a.secs >= 30)
    .sort((a, b) => (a.pin || 1e9) - (b.pin || 1e9) || b.secs - a.secs)
    .slice(0, 24);
}
// the "PC" group on Home: lock, sleep, restart and other everyday utilities
const PC_TOOLS = MAC ? [
  { label: 'Lock', icon: 'lock', color: 'blue', do: 'ctrl+cmd+q' },
  { label: 'Sleep', icon: 'moon', color: 'purple', do: 'run:pmset sleepnow' },
  { label: 'Show desktop', icon: 'monitor', color: 'slate', do: 'f11' },
  { label: 'Screenshot', icon: 'scissors', color: 'slate', do: 'cmd+shift+4' },
  { label: 'Activity Monitor', icon: 'activity', color: 'slate', do: 'open:/System/Applications/Utilities/Activity Monitor.app' },
  { label: 'Settings', icon: 'settings', color: 'slate', do: 'open:/System/Applications/System Settings.app' },
  { label: 'Restart', icon: 'rotate-ccw', color: 'red', ask: 'Restart the Mac now?', do: `run:osascript -e 'tell app "System Events" to restart'` },
  { label: 'Shut down', icon: 'power', color: 'red', ask: 'Shut down the Mac now?', do: `run:osascript -e 'tell app "System Events" to shut down'` },
  { label: 'Sign out', icon: 'log-out', color: 'red', ask: 'Sign out now? Unsaved work in open apps may be lost.', do: `run:osascript -e 'tell app "System Events" to log out'` },
] : [
  { label: 'Lock', icon: 'lock', color: 'blue', do: 'run:rundll32.exe user32.dll,LockWorkStation' },
  { label: 'Sleep', icon: 'moon', color: 'purple', do: 'run:rundll32.exe powrprof.dll,SetSuspendState 0,1,0' },
  { label: 'Black screen', icon: 'monitor-off', color: 'slate', do: 'pc:screen off' },
  { label: 'Show desktop', icon: 'monitor', color: 'slate', do: 'win+d' },
  { label: 'Screenshot', icon: 'scissors', color: 'slate', do: 'win+shift+s' },
  { label: 'Task Manager', icon: 'activity', color: 'slate', do: 'ctrl+shift+esc', ask: 'Open Task Manager? Windows won\'t let the phone control the PC while it is in front.' },
  { label: 'Settings', icon: 'settings', color: 'slate', do: 'open:ms-settings:' },
  { label: 'Restart', icon: 'rotate-ccw', color: 'red', ask: 'Restart the PC now?', do: 'run:shutdown /r /t 0' },
  { label: 'Shut down', icon: 'power', color: 'red', ask: 'Shut down the PC now?', do: 'run:shutdown /s /t 0' },
  { label: 'Sign out', icon: 'log-out', color: 'red', ask: 'Sign out now? Unsaved work in open apps may be lost.', do: 'run:shutdown /l' },
];
async function launchApp(app) {
  if (!APP_NAME.test(app)) throw new Error('Unknown app');
  const u = usage[app] || {};
  if (MAC) { exec(`open -a "${app.replace(/"/g, '')}"`); return; }
  const running = await new Promise(ok => exec(`tasklist /FI "IMAGENAME eq ${app}.exe" /NH`, { windowsHide: true },
    (e, out) => ok(!e && out.toLowerCase().includes(app.toLowerCase() + '.exe'))));
  if (running) { toHelper('w ' + Buffer.from(app, 'utf8').toString('base64')); return; }
  // Store apps can't be started from their .exe; they open by their app id
  const target = u.aumid ? 'shell:AppsFolder\\' + u.aumid
    : (u.path && !/\\WindowsApps\\/i.test(u.path)) ? u.path : app;
  exec(`start "" "${target.replace(/"/g, '')}"`, { windowsHide: true });
}
let status = {}; // { np: { title, artist, playing }, mic: { level, muted } }
let note = null;   // the latest note for the phone (see /api/notify)
// which version of the page is on disk: a phone showing an older one refreshes itself
let uiNow = { at: 0, v: '' };
function uiVersion() {
  if (Date.now() - uiNow.at > 5000) {
    const h = crypto.createHash('sha1');
    for (const f of ['index.html', 'app.js', 'style.css']) { try { h.update(fs.readFileSync(path.join(PUB, f))); } catch {} }
    uiNow = { at: Date.now(), v: h.digest('hex').slice(0, 10) };
  }
  return uiNow.v;
}
function state() { return JSON.stringify({ ui: uiVersion(), app: fgApp, page: pageFor(fgApp), toggles, status, note, call: callState(), claude: claude.state(), awake: awakeState(), locked: locked || undefined }); }

// ---------- calls: a page of its own while a meeting app uses the microphone ----------
const calls = require('./calls');
let call = null, callGone = 0;   // { name, page, h, at }
async function pollCall() {
  if (MAC) return;               // not on Mac yet
  const raw = await ask('ca ' + calls.NAMES.join(','));
  if (raw === null) return;
  const c = calls.detect(Buffer.from(raw, 'base64').toString('utf8'), call);
  // apps let go of the mic for a moment when you change devices: the call ends after three empty looks
  if (!c) { if (call && ++callGone >= 3) { call = null; broadcast(); } return; }
  callGone = 0;
  const same = call && call.name === c.name;
  call = { ...c, at: same ? call.at : Date.now() };
  if (!same) broadcast();
}
function libraryPages() {
  const fix = v => String(v).replace(/\bmod\+/g, MAC ? 'cmd+' : 'ctrl+');
  const lib = JSON.parse(fs.readFileSync(path.join(DIR, 'library.json'), 'utf8'));
  return lib.pages.map(pg => ({ name: pg.name, apps: pg.apps, buttons: pg.buttons.map(({ mac, ...b }) => ({ ...b, do: fix(MAC && mac ? mac : b.do) })) }));
}
function macros() {   // ready-made macros for the button editor; on a Mac, only those that work there
  const lib = JSON.parse(fs.readFileSync(path.join(DIR, 'library.json'), 'utf8'));
  return lib.macros.filter(m => !MAC || m.mac).map(({ mac, ...m }) => ({ ...m, do: MAC && mac !== true ? mac : m.do }));
}
let ready = null;
function callState() {
  if (!call) return null;
  // your own page for the app wins over the ready-made one
  const key = call.page || call.name;
  const mine = config.pages.find(p => p.name === key || (p.apps || []).some(a => a.toLowerCase() === key.toLowerCase()));
  const pg = mine || (ready || (ready = libraryPages())).find(p => p.name === key);
  const buttons = ((pg && pg.buttons) || []).filter(b => !b.kind && !b.folder && b.do).map(({ label, icon, color, do: d }) => ({ label, icon, color, do: d }));
  return { name: call.name, at: call.at, buttons };
}
// a call's keys only make sense in its own window: bring that forward first, and send nothing if it can't be
async function pressInCall(action) {
  const err = check(action); if (err) throw new Error(err);
  await pollCall();
  if (!call) throw new Error('The call has ended');
  if (!call.h || await ask('fw ' + call.h, '0') !== '1') throw new Error(call.via ? `Open the ${call.name} tab on the PC first` : `Couldn't bring ${call.name} to the front`);
  await run(action);
}

// ---------- keep awake ----------
let awake = null, awakeTimer = null, coffee = null;   // { until } (0 = until turned off)
function awakeState() { return awake ? { left: awake.until ? Math.max(0, Math.round((awake.until - Date.now()) / 1000)) : 0 } : null; }
function setAwake(on, minutes) {
  clearTimeout(awakeTimer);
  const m = Math.max(0, Math.min(1440, Math.round(Number(minutes) || 0)));
  awake = on ? { until: m ? Date.now() + m * 60000 : 0 } : null;
  if (MAC) { if (coffee) { coffee.kill(); coffee = null; } if (on) { coffee = spawn('caffeinate', ['-di', '-w', String(process.pid)]); coffee.on('error', () => {}); } }
  else toHelper('aw ' + (on ? 1 : 0));
  if (on && m) awakeTimer = setTimeout(() => setAwake(false), m * 60000);
  broadcast();
}

// ---------- switches: dark mode, Do Not Disturb, sound output, black screen ----------
const un64 = b => Buffer.from(b || '', 'base64').toString('utf8');
const rowsOf = raw => un64(raw).split('\n').filter(Boolean).map(l => l.split('\t'));
const outputs = async () => rowsOf(await ask('ao', '')).map(([on, id, name]) => ({ id, name: name.replace(/\s*\(.*\)$/, '') || name, full: name, on: on === '1' }));
let switchesNow = null;
async function switches() {
  if (MAC) return {};
  if (switchesNow && Date.now() - switchesNow.at < 1500) return switchesNow.out;
  const [dark, quiet, sounds] = await Promise.all([ask('dk'), ask('qt', '-1'), outputs()]);
  // two outputs can share a short name ("Speakers"): then the full one tells them apart
  for (const s of sounds) if (sounds.filter(o => o.name === s.name).length > 1) s.long = true;
  const out = { dark: dark === null ? undefined : dark === '1', quiet: quiet === '-1' ? undefined : quiet === '1', sounds: sounds.map(({ id, name, full, on, long }) => ({ id, name: long ? full : name, on })), cover: !!cover };
  switchesNow = { at: Date.now(), out };
  return out;
}
async function useOutput(name) {
  const list = await outputs(); if (!list.length) throw new Error('No sound output found');
  const at = list.findIndex(o => o.on), low = String(name || '').toLowerCase();
  const to = low ? list.find(o => o.id === name) || list.find(o => o.full.toLowerCase().includes(low)) : list[(at + 1) % list.length];
  if (!to) throw new Error(`No sound output called “${name}” right now`);
  if (await ask('au ' + Buffer.from(to.id, 'utf8').toString('base64'), '0') !== '1') throw new Error('Windows did not switch the sound');
  return to.name;
}
let cover = null;   // the black screen, while it is on
async function blackScreen(on = !cover) {
  if (!on) { if (cover) cover.stdin.end(); return; }
  if (cover) return;
  const b = await query('lg brightness');
  cover = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(DIR, 'screen-off.ps1'), '-Bright', String(b.value)], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  const gone = () => { cover = null; switchesNow = null; };
  cover.on('error', gone); cover.on('close', gone);
}
async function pcStep(cmd) {
  const [what, ...rest] = cmd.split(/\s+/), arg = rest.join(' '), key = what.toLowerCase(), want = /^on$/i.test(arg) ? true : /^off$/i.test(arg) ? false : null;
  if (key === 'volume') return setLevel('volume', arg);
  if (key === 'awake') return setAwake(want === null ? (Number(arg) ? true : !awake) : want, Number(arg) || 0);
  if (key === 'mute' || key === 'mic') {   // "mic on" means people can hear you
    const t = key === 'mic' ? 'mic' : 'volume', now = await query('lg ' + t), muted = want === null ? !now.muted : key === 'mic' ? !want : want;
    return now.muted === muted ? now : query('lm ' + t);
  }
  if (MAC) throw new Error('This step works on Windows only for now');
  switchesNow = null;
  if (key === 'sound') return useOutput(arg);
  if (key === 'screen') return blackScreen();   // a second tap brings the screen back
  const code = key === 'dark' ? 'dk' : 'qt', now = await ask(code, '-1');
  if (now === '-1') throw new Error(key === 'dark' ? 'Could not read the theme' : 'This Windows has no Do Not Disturb to switch');
  const to = want === null ? now !== '1' : want;
  if (await ask(`${code} ${to ? 1 : 0}`, '-1') !== (to ? '1' : '0')) throw new Error('Windows did not switch it');
}
// Bluetooth accessories, read at most every 30 s. Ones that aren't connected keep their last known level.
let battNow = null;
async function batteries() {
  if (MAC) return [];
  if (!battNow || Date.now() - battNow.at > 30000) {
    const seen = new Map();
    for (const [on, pct, name] of rowsOf(await ask('bt', ''))) { const was = seen.get(name); if (!was || (on === '1' && !was.on)) seen.set(name, { name, pct: Number(pct), on: on === '1' }); }
    battNow = { at: Date.now(), out: [...seen.values()].sort((a, b) => b.on - a.on || a.pct - b.pct) };
  }
  return battNow.out;
}

// ---------- weather: from Open-Meteo, only for places someone put on a button ----------
const net = async u => { const r = await fetch(u, { headers: { 'user-agent': 'phone-deck' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('The weather service answered ' + r.status); return r.json(); };
const skies = new Map();   // "lat,lon" -> { at, out }
async function weather(lat, lon) {
  const at = [lat, lon].map(v => Number(v).toFixed(2)), key = at.join(','), was = skies.get(key);   // the town, not the street
  if (at.some(v => v === 'NaN')) throw new Error('Which place?');
  if (was && Date.now() - was.at < 15 * 60000) return was.out;
  try {
    const j = await net(`https://api.open-meteo.com/v1/forecast?latitude=${at[0]}&longitude=${at[1]}&timezone=auto&forecast_days=2&current=temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m&hourly=temperature_2m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code`);
    const from = Math.max(0, j.hourly.time.findIndex(t => t >= j.current.time.slice(0, 13))), r = Math.round, d = j.daily;
    const day = i => ({ hi: r(d.temperature_2m_max[i]), lo: r(d.temperature_2m_min[i]), wet: d.precipitation_probability_max[i], code: d.weather_code[i] });
    const out = { at: Date.now(), t: r(j.current.temperature_2m), feels: r(j.current.apparent_temperature), code: j.current.weather_code, day: !!j.current.is_day, wind: r(j.current.wind_speed_10m), today: day(0), next: day(1), hours: j.hourly.temperature_2m.slice(from, from + 13) };
    if (skies.size > 30) skies.clear();
    skies.set(key, { at: Date.now(), out });
    return out;
  } catch (e) { if (was) return was.out; throw e; }   // old weather, with its time, beats none
}
const places = async q => ((await net('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=' + encodeURIComponent(q))).results || []).map(r => ({ name: r.name, where: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude }));

// ---------- your own pictures: icons and photo frames ----------
// Kept next to the config under names nobody can guess, because a page's pictures can't send the phone's token.
const PICS = path.join(DATA, 'pics'), PIC = /^\/pics\/([0-9a-f]{32}\.(png|jpg))$/;
async function savePic(buf) {
  const png = buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47, jpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8;
  if (!png && !jpg) throw new Error('That is not a picture');
  await fs.promises.mkdir(PICS, { recursive: true });
  const name = crypto.randomBytes(16).toString('hex') + (png ? '.png' : '.jpg');
  await fs.promises.writeFile(path.join(PICS, name), buf);
  return '/pics/' + name;
}
function tidyPics() {   // pictures no button uses any more go after a month, so Undo and going back to an older setup still find them
  let names = []; try { names = fs.readdirSync(PICS); } catch { return; }
  const used = JSON.stringify(config);
  for (const n of names) { const f = path.join(PICS, n); try { if (/^[0-9a-f]{32}\.(png|jpg)$/.test(n) && !used.includes(n) && Date.now() - fs.statSync(f).mtimeMs > 30 * 864e5) fs.unlinkSync(f); } catch {} }
}
setTimeout(tidyPics, 60000);

// ---------- PC stats: read only while a phone is showing them ----------
let statsWas = null, statsNow = null, statsBusy = null;
async function statsRead() {
  const cpus = os.cpus().map(c => c.times);
  const s = { at: Date.now(), idle: cpus.reduce((n, t) => n + t.idle, 0), all: cpus.reduce((n, t) => n + t.user + t.nice + t.sys + t.idle + t.irq, 0), batt: -1, ac: true, net: {} };
  let free = os.freemem();
  if (MAC) {
    // "free" on a Mac leaves out memory it can hand over at once
    const vm = await sh('vm_stat', []).catch(() => ''), pg = Number((vm.match(/page size of (\d+)/) || [])[1]) || 4096;
    const n = k => Number((vm.match(new RegExp(k + ':\\s+(\\d+)')) || [])[1]) || 0;
    if (vm) free = Math.max(free, os.totalmem() - pg * (n('Pages active') + n('Pages wired down') + n('Pages occupied by compressor')));
    const b = await sh('pmset', ['-g', 'batt']).catch(() => ''), pc = b.match(/(\d+)%/);
    if (pc) { s.batt = Number(pc[1]); s.ac = /AC Power/.test(b); }
    for (const l of (await sh('netstat', ['-ibn']).catch(() => '')).split('\n')) { const f = l.trim().split(/\s+/); if (/^<Link#/.test(f[2] || '') && !/^lo/.test(f[0]) && f.length >= 10) s.net[f[0]] = [Number(f.at(-5)), Number(f.at(-2))]; }
  } else {
    const [batt, ac, ...nets] = (await ask('st', '-1 1')).split(' ');
    s.batt = Number(batt); s.ac = ac !== '0';
    for (const n of nets) { const [id, i, o] = n.split(':'); s.net[id] = [Number(i), Number(o)]; }
  }
  s.mem = Math.round(100 * (1 - free / os.totalmem())); s.memUsed = os.totalmem() - free; s.memAll = os.totalmem();
  return s;
}
async function pcStats() {
  if (statsNow && Date.now() - statsNow.at < 1500) return statsNow.out;
  if (statsBusy) return statsBusy;
  statsBusy = (async () => {
    if (!statsWas || Date.now() - statsWas.at > 15000) { statsWas = await statsRead(); await sleep(600); }
    const a = statsWas, b = await statsRead(), secs = Math.max(.2, (b.at - a.at) / 1000);
    // the busiest adapter, not the sum: a VPN or a virtual switch counts the same traffic again
    let down = 0, up = 0;
    for (const [id, [i, o]] of Object.entries(b.net)) if (a.net[id]) {
      const d = Math.max(0, i - a.net[id][0]) / secs, u = Math.max(0, o - a.net[id][1]) / secs;
      if (d + u > down + up) { down = d; up = u; }
    }
    statsWas = b;
    const out = { cpu: Math.max(0, Math.min(100, Math.round(100 * (1 - (b.idle - a.idle) / Math.max(1, b.all - a.all))))), mem: b.mem, memUsed: b.memUsed, memAll: b.memAll, down: Math.round(down), up: Math.round(up), batt: b.batt, ac: b.ac };
    statsNow = { at: Date.now(), out };
    return out;
  })().finally(() => { statsBusy = null; });
  return statsBusy;
}
// ---------- temperatures: read only while a phone is showing them ----------
// The real sensors need administrator rights, so they come from a file another program keeps up to date:
// { "time", "cpu_temp", "gpu_temp", "ssd_temp" }. Without it, Windows still gives one temperature for the whole PC.
const SENSORS = process.env.PHONE_DECK_SENSORS || path.join(process.env.ProgramFiles || 'C:\\Program Files', 'FanMonitor', 'data', 'sensors.json');
let zone = null, zoneProc = null, zoneIdle = null;
const degrees = v => { const n = Number(v); return v != null && Number.isFinite(n) && n > 0 && n < 130 ? Math.round(n) : null; };
function readZone() {   // a small process of its own while someone is looking: asking Windows takes a moment
  clearTimeout(zoneIdle); zoneIdle = setTimeout(() => { if (zoneProc) zoneProc.kill(); }, 20000);
  if (zoneProc) return;
  zoneProc = spawn('powershell', ['-NoProfile', '-Command', 'while ($true) { $t = (Get-CimInstance Win32_PerfFormattedData_Counters_ThermalZoneInformation -ErrorAction SilentlyContinue | Measure-Object HighPrecisionTemperature -Maximum).Maximum; [Console]::Out.WriteLine([int]$t); [Console]::Out.Flush(); Start-Sleep 4 }'],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
  zoneProc.stdout.on('data', d => { const k = Number(String(d).trim().split(/\s+/).pop()); zone = k > 0 ? { at: Date.now(), t: degrees(k / 10 - 273.15) } : null; });
  zoneProc.on('error', () => { zoneProc = null; }); zoneProc.on('close', () => { zoneProc = null; });
}
async function temps() {
  if (MAC) return {};
  try {
    const f = await fs.promises.stat(SENSORS);
    if (Date.now() - f.mtimeMs < 30000) {
      const s = JSON.parse((await fs.promises.readFile(SENSORS, 'utf8')).replace(/^\uFEFF/, ''));
      const out = { cpu: degrees(s.cpu_temp), gpu: degrees(s.gpu_temp), ssd: degrees(s.ssd_temp) };
      if (out.cpu || out.gpu || out.ssd) return out;
    }
  } catch {}
  readZone();
  return zone && Date.now() - zone.at < 15000 ? { pc: zone.t } : {};
}
process.on('exit', () => { if (zoneProc) zoneProc.kill(); });
function usesSource(src) {
  const walk = list => (list || []).some(b => (b.kind === 'status' && b.source === src) || (b.folder && walk(b.buttons)));
  return config.pages.some(p => walk(p.buttons));
}
let npWaiter = null, moved = null;   // moved: where the phone last put the song; some players never tell Windows they jumped
async function pollStatus() {
  if (!clients.size) return;
  const next = {};
  if (!MAC || usesSource('nowplaying')) {   // always on Windows: the Now playing card and the quiet clock use it
    next.np = await new Promise(ok => { npWaiter = ok; toHelper('np'); setTimeout(() => { if (npWaiter === ok) { npWaiter = null; ok(status.np || {}); } }, 4000); });
  }
  if (moved && next.np && next.np.title === moved.title && next.np.playing && (next.np.at || 0) <= moved.at) Object.assign(next.np, { pos: moved.pos, at: moved.at });
  else moved = null;
  if (call || usesSource('mic')) { const r = await query('lg mic'); next.mic = { level: r.value, muted: r.muted }; }
  if (JSON.stringify(next) !== JSON.stringify(status)) { status = next; broadcast(); }
}
setInterval(() => { pollStatus().catch(() => {}); }, 2000);
setInterval(() => { if (clients.size) pollCall().catch(() => {}); }, 2000);
const claude = require('./claude')({ file: path.join(DATA, 'claude-link.json'), port: PORT, changed: () => broadcast(), watching: () => clients.size > 0 });
function broadcast() { const s = 'data: ' + state() + '\n\n'; for (const res of clients) res.write(s); }
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

// ---------- clipboard and photos from the phone ----------
function ps(script, input) {
  return new Promise((ok, bad) => {
    const c = spawn('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-Command', script], { windowsHide: true });
    let out = '', err = '';
    c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { err += d; });
    c.on('close', code => code ? bad(new Error(err.trim().split('\n')[0] || 'PowerShell failed')) : ok(out));
    c.stdin.end(input || '');
  });
}
function sh(cmd, args, input) {
  return new Promise((ok, bad) => {
    const c = spawn(cmd, args); let out = '';
    c.stdout.on('data', d => { out += d; }); c.on('close', code => code ? bad(new Error(cmd + ' failed')) : ok(out));
    c.stdin.end(input || '');
  });
}
const UTF8 = '[Console]::InputEncoding=[Text.Encoding]::UTF8; [Console]::OutputEncoding=[Text.Encoding]::UTF8; ';
const getClip = () => MAC ? sh('pbpaste', []) : ps(UTF8 + 'Get-Clipboard -Raw');
const setClip = text => MAC ? sh('pbcopy', [], text) : ps(UTF8 + '$t = [Console]::In.ReadToEnd(); Set-Clipboard -Value $t', text);
let DROP = path.join(os.homedir(), 'Downloads'), lastDrop = null;
// someone may have moved their Downloads folder: ask Windows where it is
if (!MAC) execFile('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders', '/v', '{374DE290-123F-4565-9164-39C4925E467B}'], { windowsHide: true }, (e, out) => {
  const m = !e && String(out).match(/REG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m), dir = m && m[1].replace(/%([^%]+)%/g, (_, k) => process.env[k] || '');
  if (dir && fs.existsSync(dir)) DROP = dir;
});
async function dropFile(name, buf) {
  fs.mkdirSync(DROP, { recursive: true });
  const ext = (path.extname(name).toLowerCase().match(/^\.[a-z0-9]{1,5}$/) || ['.jpg'])[0];
  const base = path.basename(name, path.extname(name)).replace(/[^\p{L}\p{M}\p{N}_ .()-]/gu, '').slice(0, 60) || 'Photo';
  let f = path.join(DROP, base + ext), n = 2;
  while (fs.existsSync(f)) f = path.join(DROP, `${base} (${n++})${ext}`);
  if (typeof buf === 'string') { fs.copyFileSync(buf, f); fs.unlinkSync(buf); } else fs.writeFileSync(f, buf);   // a file already put together, or its contents
  // a picture also goes on the clipboard, ready to paste into a chat or a document
  if (!MAC && /\.(jpe?g|png|gif|bmp|webp)$/.test(ext) && ext !== '.webp') {
    await ps(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $i = [Drawing.Image]::FromFile('${f.replace(/'/g, "''")}'); [Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()`).catch(() => {});
  } else if (MAC) {
    await sh('osascript', ['-e', `set the clipboard to (read (POSIX file "${f.replace(/"/g, '')}") as JPEG picture)`]).catch(() => {});
  }
  return f;
}
// Files come in pieces, so their size doesn't matter to the relay and a dropped connection costs one piece, not the whole file.
const arriving = new Map();   // upload id -> { f, next, at }
const forget = id => { const a = arriving.get(id); if (a) { arriving.delete(id); if (!a.done) fs.unlink(a.f, () => {}); } };
// halves left behind by an earlier run
setTimeout(() => fs.readdir(os.tmpdir(), (e, names) => { for (const n of names || []) if (/^phone-deck-[a-z0-9]{8,40}\.part$/.test(n) && !arriving.has(n.slice(11, -5))) fs.stat(path.join(os.tmpdir(), n), (er, st) => { if (!er && Date.now() - st.mtimeMs > 3600e3) fs.unlink(path.join(os.tmpdir(), n), () => {}); }); }), 30000);
async function dropPart(id, part, of, name, buf) {
  if (!/^[a-z0-9]{8,40}$/.test(id) || !(of >= 1 && of <= 700) || !(part >= 0 && part < of)) throw new Error('Bad upload');
  for (const [k, a] of arriving) if (Date.now() - a.at > 3600e3) forget(k);
  let a = arriving.get(id);
  if (part === 0 && !a) { a = { f: path.join(os.tmpdir(), 'phone-deck-' + id + '.part'), next: 0, at: 0 }; fs.writeFileSync(a.f, ''); arriving.set(id, a); }
  if (!a) throw new Error('The transfer was interrupted. Please send it again');
  a.at = Date.now();
  if (a.done) return a.done;                 // the last answer got lost on the way: give it again
  if (part === a.next) { fs.appendFileSync(a.f, buf); a.next++; }
  else if (part !== a.next - 1) throw new Error('The transfer was interrupted. Please send it again');   // the piece just before is only a repeat
  if (a.next < of) return null;
  a.done = await dropFile(name, a.f);
  return a.done;
}
function readRaw(req, max) {
  return new Promise((ok, bad) => {
    const parts = []; let n = 0;
    req.on('data', d => { n += d.length; if (n > max) { bad(new Error('That file is too big (over 20 MB)')); req.destroy(); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts)));
  });
}

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
function json(res, code, body) { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); }
function readBody(req) {
  return new Promise((ok, bad) => {
    let s = ''; req.setEncoding('utf8'); req.on('data', d => { s += d; if (s.length > 1e6) { bad(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}
function authed(req, url) {
  const t = req.headers['x-token'] || url.searchParams.get('token');
  const ph = t && phones.find(p => p.t === t);
  if (ph) { ph.seen = Date.now(); seenDirty = true; }
  return !!ph;
}

// ---------- first steps on a Mac: what is allowed and what has worked ----------
const PDINPUT = path.join(DIR, 'pdinput'), SETUPF = path.join(DATA, 'setup.json');
let setup = {}; try { setup = JSON.parse(fs.readFileSync(SETUPF, 'utf8')); } catch {}
let permAt = 0, perm = null;
async function macSetup() {
  if (!MAC || !fs.existsSync(PDINPUT)) return null;
  if (Date.now() - permAt > 1500) {
    permAt = Date.now();
    perm = await new Promise(ok => execFile(PDINPUT, ['--check'], { timeout: 3000 }, (e, out) => ok(e ? perm : String(out).trim().split(' ').slice(1).map(x => x === '1'))));
  }
  return { keys: !!(perm && perm[0]), screen: !!(perm && perm[1]), phone: phones.length > 0, pressed: !!setup.pressed };
}
function markPressed() { if (setup.pressed) return; setup.pressed = true; fs.writeFile(SETUPF, JSON.stringify(setup), () => {}); }

const server = http.createServer(async (req, res) => {
  // through the relay: never local, never "home" (no pairing, no PC-only pages); the phone's token decides
  const viaRelay = req.headers['x-pd-remote'] === REMOTE_MARK && isLocalhost(req.socket.remoteAddress);
  const from = req.socket.remoteAddress;
  const ip = viaRelay ? 'relay' : isLocalhost(from) && !localName(req.headers.host) ? 'other name' : from;
  if (!viaRelay && !isHome(from)) { res.writeHead(403); return res.end('Home network only'); }
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  if (!viaRelay && p !== '/api/hello' && fromOtherSite(req)) { res.writeHead(403); return res.end('Not from another website'); }
  if (p === '/' && !viaRelay && !isLocalhost(ip)) opened = Date.now();
  try {
    if (p === '/pc' || p === '/api/pcinfo') {
      if (!isLocalhost(ip)) { res.writeHead(403); return res.end('Open this on the PC'); }
      if (p === '/pc') return serve(res, path.join(PUB, 'pc.html'));
      const link = `http://${lanAddress()}:${PORT}/`;
      return json(res, 200, { link, nameLink: `http://${PC_NAME}:${PORT}/`, pin, app: fgApp, qr: await QRCode.toDataURL(link, { margin: 1, width: 320 }), phones: phones.length, version: VERSION, update,
        os: MAC ? 'mac' : 'win', computer: COMPUTER, online: lanAddress() !== 'localhost', opened, setup: await macSetup(),
        list: phoneList() });
    }
    if (p === '/api/mac/allow' && req.method === 'POST') {   // the setup checklist's buttons
      if (!isLocalhost(ip) || !/json/.test(req.headers['content-type'] || '')) { res.writeHead(403); return res.end('Open this on the Mac'); }
      const what = (await readBody(req)).what === 'screen' ? 'ScreenCapture' : 'Accessibility';
      if (MAC) {
        if (what === 'ScreenCapture') execFile(PDINPUT, ['--ask-screen'], () => {});   // puts Phone Deck in the list
        execFile('open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_' + what], () => {});
      }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/phones/remove' && req.method === 'POST') {
      if (!isLocalhost(ip)) { res.writeHead(403); return res.end('Open this on the PC'); }
      const body = await readBody(req);
      const gone = phones.filter(x => phoneId(x.t) === body.id);
      phones = phones.filter(x => phoneId(x.t) !== body.id); savePhones();
      for (const c of [...clients]) if (gone.some(g => g.t === c.token)) { c.end(); clients.delete(c); }
      return json(res, 200, { ok: true, removed: gone.length });
    }
    if ((p === '/api/phones/find' || p === '/api/phones/name') && req.method === 'POST') {
      if (!isLocalhost(ip) || !/json/.test(req.headers['content-type'] || '')) { res.writeHead(403); return res.end('Open this on the PC'); }
      const body = await readBody(req), ph = phones.find(x => phoneId(x.t) === body.id);
      if (!ph) return json(res, 404, { error: 'That phone is no longer paired' });
      if (p === '/api/phones/name') { const n = String(body.name || '').trim().slice(0, 40); if (n) { ph.name = n; savePhones(); } return json(res, 200, { name: ph.name }); }
      const on = [...clients].filter(c => c.token === ph.t);   // Find: that phone buzzes and shows its name
      for (const c of on) c.write(`event: find\ndata: ${JSON.stringify({ name: ph.name })}\n\n`);
      return json(res, 200, { ok: on.length > 0 });
    }
    // a note for the phone from anything on this PC: a script, a build, a Claude Code hook.
    // POST with a JSON body only, so a web page in a browser here can't send one.
    if (p === '/api/trace' && isLocalhost(ip)) return json(res, 200, trace);
    if (p === '/api/notify') {
      if (!isLocalhost(ip)) return json(res, 403, { error: 'Only from this PC' });
      if (req.method !== 'POST' || !/json/.test(req.headers['content-type'] || '')) return json(res, 405, { error: 'POST JSON: {"text": "..."}' });
      const b = await readBody(req);
      const text = String(b.text || '').trim().slice(0, 140);
      if (!text) return json(res, 400, { error: 'text missing' });
      note = { text, title: String(b.title || '').trim().slice(0, 40), at: Date.now() };
      broadcast();
      return json(res, 200, { ok: true, phones: clients.size });
    }
    // Claude Code asks for permission (its hook calls this); the reply waits until someone answers
    if (p === '/api/claude/ask') {
      if (!isLocalhost(ip) || req.method !== 'POST' || !/json/.test(req.headers['content-type'] || '')) { res.writeHead(403); return res.end(); }
      return claude.ask(req, res, await readBody(req));
    }
    if (p === '/api/claude') {   // the switch on the PC's own page
      if (!isLocalhost(ip)) return json(res, 403, { error: 'Open this on the PC' });
      if (req.method === 'POST') {
        if (!/json/.test(req.headers['content-type'] || '')) return json(res, 405, { error: 'JSON only' });
        claude.turn(!!(await readBody(req)).on);
      }
      return json(res, 200, claude.info());
    }
    if (p === '/api/remote') {
      if (!isLocalhost(ip)) return json(res, 403, { error: 'Open this on the PC' });
      if (req.method === 'POST') {
        const b = await readBody(req);
        remoteCfg.on = !!b.on; fs.writeFileSync(REMOTEF, JSON.stringify(remoteCfg)); applyRemote();
      }
      return json(res, 200, { on: !!remoteCfg.on, state: remoteState, link: awayLink(), relay: remoteCfg.relay || RELAY });
    }
    if (p === '/api/update' || p === '/api/obs' || p === '/api/restore') {
      if (!isLocalhost(ip)) { res.writeHead(403); return res.end('Open this on the PC'); }
      if (p === '/api/update') { if (url.searchParams.get('check')) await checkUpdate(); return json(res, 200, { version: VERSION, update }); }
      if (p === '/api/obs' && req.method === 'GET') return json(res, 200, { url: obsCfg.url, hasPassword: !!obsCfg.password });
      if (p === '/api/obs') {
        const b = await readBody(req);
        obsCfg = { url: String(b.url || obsCfg.url || 'ws://127.0.0.1:4455'), password: b.password !== undefined ? String(b.password) : obsCfg.password };
        fs.writeFileSync(OBSF, JSON.stringify(obsCfg));
        if (obsSock) { try { obsSock.close(); } catch {} } obsReady = null; obsSock = null;
        try {
          const v = await obs('GetVersion'); const sc = await obs('GetSceneList');
          return json(res, 200, { ok: true, version: v.obsVersion, scenes: (sc.scenes || []).map(x => x.sceneName).reverse() });
        } catch (e) { return json(res, 200, { ok: false, error: e.message }); }
      }
      if (p === '/api/restore' && req.method === 'POST') {
        const b = await readBody(req);
        const pages = b && (b.config || b).pages;
        if (!Array.isArray(pages) || !pages.length) return json(res, 400, { ok: false, error: "That file isn't a Phone Deck layout." });
        for (const pg of pages) { const e = checkButtons(pg.buttons); if (e) return json(res, 400, { ok: false, error: 'Problem in the file: ' + e }); }
        config = b.config || b; fs.writeFileSync(CFG, JSON.stringify(config, null, 2));
        broadcast();
        return json(res, 200, { ok: true, pages: pages.length });
      }
    }
    if (p === '/api/suggest') {
      // ready-made pages for apps used a lot on this PC that have no page yet
      if (!isLocalhost(ip) && !authed(req, url)) return json(res, 401, { error: 'Not paired' });
      const lib = JSON.parse(fs.readFileSync(path.join(DIR, 'library.json'), 'utf8')).pages;
      const since = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10);
      const mins = {};
      for (const [app, u] of Object.entries(usage)) mins[app.toLowerCase()] = Object.entries(u.days || {}).filter(([d]) => d >= since).reduce((a, [, v]) => a + v, 0) / 60;
      const has = new Set(config.pages.flatMap(pg => (pg.apps || []).map(a => a.toLowerCase())));
      const out = lib.map((pg, i) => ({ i, name: pg.name, apps: pg.apps, minutes: Math.round(Math.max(0, ...pg.apps.map(a => mins[a.toLowerCase()] || 0))) }))
        .filter(x => x.minutes >= 20 && !x.apps.some(a => has.has(a.toLowerCase()))).sort((a, b) => b.minutes - a.minutes);
      return json(res, 200, out);
    }
    if (p === '/api/library') {
      if (!isLocalhost(ip) && !authed(req, url)) return json(res, 401, { error: 'Not paired' });
      return json(res, 200, libraryPages());
    }
    if (p === '/api/backup') {
      if (!isLocalhost(ip) && !authed(req, url)) return json(res, 401, { error: 'Not paired' });
      res.writeHead(200, { 'content-type': 'application/json', 'content-disposition': 'attachment; filename="phone-deck-layout.json"', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ app: 'phone-deck', version: VERSION, saved: new Date().toISOString(), config }, null, 2));
    }
    if (p === '/api/hello') {
      // Open to other origins on the home network: a phone that lost its PC asks every address
      // "are you Phone Deck?" and moves to the one that answers with the same id.
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
      return res.end(JSON.stringify({ app: 'phone-deck', id: SERVER_ID, name: PC_NAME, ip: lanAddress(), port: PORT, pc: COMPUTER, os: MAC ? 'mac' : 'win' }));
    }
    if (p === '/api/pair' && req.method === 'POST') {
      if (viaRelay) return json(res, 403, { error: 'Pair at home first: open Phone Deck on the PC and scan its QR code on the same Wi‑Fi.' });
      const body = await readBody(req);
      if (String(body.pin || '').trim() !== pin) {
        if (++wrongPins >= 5) { pin = newPin(); wrongPins = 0; console.log('Too many wrong PINs. New PIN: ' + pin); }
        return json(res, 401, { error: 'Wrong PIN' });
      }
      wrongPins = 0;
      // the same browser pairing again gets the pairing it had, so its other addresses (Wi-Fi, by name, the internet) keep working
      const key = /^[a-z0-9]{12,40}$/.test(body.key || '') ? body.key : undefined, old = key && phones.find(x => x.key === key);
      if (old) { old.seen = Date.now(); savePhones(); return json(res, 200, { token: old.t }); }
      const t = crypto.randomBytes(24).toString('hex'), about = describe(req.headers['user-agent'], body.about || {});
      phones.push({ t, key, name: freeName(String(body.name || '').trim().slice(0, 40) || nameFor(about)), added: Date.now(), seen: Date.now(), about: { ...about, away: false }, ip: req.socket.remoteAddress }); savePhones();
      return json(res, 200, { token: t });
    }
    if (p.startsWith('/api/')) {
      if (!authed(req, url)) return json(res, 401, { error: 'Not paired' });
      if (p === '/api/config' && req.method === 'GET') return json(res, 200, config);
      if (p === '/api/me') {
        const me = phones.find(x => x.t === (req.headers['x-token'] || url.searchParams.get('token')));
        if (req.method === 'POST') { const b = await readBody(req); const n = String(b.name || '').trim().slice(0, 40); if (n) { me.name = n; savePhones(); }
          if (b.remove) { phones = phones.filter(x => x !== me); savePhones(); for (const c of [...clients]) if (c.token === me.t) { c.end(); clients.delete(c); } return json(res, 200, { ok: true }); }   // unpaired on the phone
          const a = b.about; if (a && typeof a === 'object') {
            if (/^[a-z0-9]{12,40}$/.test(a.key || '')) me.key = a.key;
            const was = me.about || {}, d = describe(req.headers['user-agent'], a);
            if (!d.model) d.model = was.model || ''; if (!d.osv) d.osv = was.osv || ''; if (!d.w) { d.w = was.w || 0; d.h = was.h || 0; }   // a page in the background can't see its screen
            me.about = { ...d, away: viaRelay };
            if (AUTO.test(me.name) && !me.name.startsWith(nameFor(d))) { me.name = freeName(nameFor(d), me); savePhones(); }   // now we know better
            if (!viaRelay) me.ip = req.socket.remoteAddress; seenDirty = true;
          } }
        return json(res, 200, { name: me.name, added: me.added, away: awayLink() });
      }
      if (p === '/api/config' && req.method === 'POST') {
        const body = await readBody(req);
        if (!Array.isArray(body.pages)) return json(res, 400, { error: 'pages missing' });
        for (const pg of body.pages) {
          const e = checkButtons(pg.buttons); if (e) return json(res, 400, { error: e });
        }
        config = body; fs.writeFileSync(CFG, JSON.stringify(config, null, 2));
        broadcast();
        return json(res, 200, { ok: true });
      }
      if (p === '/api/macros') return json(res, 200, macros());
      if (p === '/api/toggle' && req.method === 'POST') {
        const body = await readBody(req); // set the state without sending keys (to resync)
        setToggle(body.toggle, body.on); broadcast();
        return json(res, 200, { ok: true });
      }
      if (p === '/api/apps' && req.method === 'GET') return json(res, 200, { apps: homeApps(), tools: PC_TOOLS });
      if (p === '/api/apps/hide' && req.method === 'POST') {
        const body = await readBody(req);
        if (usage[body.app]) { usage[body.app].hidden = true; usageDirty = true; }
        return json(res, 200, { ok: true });
      }
      if (p === '/api/screen') {
        const num = (k, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(url.searchParams.get(k)) || 0)));
        const s = await screenShot(num('w', 200, 1600) || 800, num('cw', 0, 8000), num('ch', 0, 8000));
        if (!s.jpg) return json(res, 503, { error: 'Could not see the screen' });
        // the same picture as the phone already has: say so instead of sending it again (the view then doesn't repaint)
        const tag = parseInt(crypto.createHash('sha1').update(s.jpg).digest('hex').slice(0, 8), 16);
        const head = [s.x, s.y, s.W, s.H, s.ax, s.ay, s.SW, s.SH].filter(v => Number.isFinite(v));
        const same = Number(url.searchParams.get('since')) === tag;
        traceAdd(ip, 'shot', url.searchParams.get('cw') + 'x' + url.searchParams.get('ch'), head.join(','), same ? 'same' : 'new');
        res.writeHead(same ? 204 : 200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-cursor': [...head, tag].join(',') });
        return res.end(same ? undefined : s.jpg);
      }
      if (p === '/api/np/art') {
        const f = path.join(os.tmpdir(), 'phone-deck-cover.img');
        if (!status.np || !status.np.art || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
        const b = fs.readFileSync(f);
        const type = b[0] === 0x89 ? 'image/png' : 'image/jpeg';
        res.writeHead(200, { 'content-type': type, 'cache-control': 'private, max-age=86400' });
        return res.end(b);
      }
      if (p === '/api/focus') {
        // is the PC's keyboard focus in a text field? (the trackpad offers the keyboard then)
        const text = await new Promise(ok => { fxWaiters.push(ok); toHelper('fx'); setTimeout(() => { const i = fxWaiters.indexOf(ok); if (i >= 0) { fxWaiters.splice(i, 1); ok(false); } }, 3000); });
        return json(res, 200, { text });
      }
      if (p === '/api/key' && req.method === 'POST') {
        // one key or combo from the phone's keyboard: backspace, enter, tab, ctrl+a ...
        const b = await readBody(req), combo = String(b.combo || '').toLowerCase().replace(/^ctrl(?=\+[cv]$)/, MAC ? 'cmd' : 'ctrl');   // copy and paste are Cmd on a Mac
        if (/^[a-z0-9+]{1,40}$/.test(combo)) { try { toHelper('k ' + parseCombo(combo).join(',')); } catch { return json(res, 400, { error: 'Unknown key' }); } }
        return json(res, 200, { ok: true });
      }
      if (p === '/api/type' && req.method === 'POST') {
        const b = await readBody(req); const text = String(b.text || '').slice(0, 20000);
        if (text) toHelper('t ' + Buffer.from(text, 'utf8').toString('base64'));
        return json(res, 200, { ok: true });
      }
      if (p === '/api/clip') {
        if (req.method === 'POST') { const b = await readBody(req); await setClip(String(b.text || '').slice(0, 200000)); return json(res, 200, { ok: true }); }
        const text = (await getClip()).replace(/\r?\n$/, '');
        return json(res, 200, { text: text.slice(0, 200000) });
      }
      if (p === '/api/drop/show' && req.method === 'POST') {   // open the folder on the PC, with the file that came last selected
        if (!lastDrop || !fs.existsSync(lastDrop)) return json(res, 404, { error: 'That file is no longer there' });
        if (MAC) spawn('open', ['-R', lastDrop]); else spawn('explorer.exe', [`/select,"${lastDrop}"`], { windowsVerbatimArguments: true });
        return json(res, 200, { ok: true });
      }
      if (p === '/api/drop' && req.method === 'POST') {
        if (url.searchParams.has('stop')) { forget(String(url.searchParams.get('stop'))); return json(res, 200, { ok: true }); }   // cancelled on the phone
        const q = url.searchParams, name = String(q.get('name') || 'Photo.jpg'), body = await readRaw(req, 20 * 1024 * 1024);
        const f = q.has('part') ? await dropPart(String(q.get('id')), Number(q.get('part')), Number(q.get('of')), name, body) : await dropFile(name, body);
        if (!f) return json(res, 200, { ok: true });
        lastDrop = f;
        return json(res, 200, { file: path.basename(f), folder: 'Downloads' });
      }
      if (p === '/api/mouse' && req.method === 'POST') {
        const b = await readBody(req); traceAdd(ip, 'mouse', JSON.stringify(b)); const n = v => Math.max(-4000, Math.min(4000, Math.round(Number(v) || 0)));
        if (Array.isArray(b.m)) toHelper(`m ${n(b.m[0])} ${n(b.m[1])}`);
        if (Array.isArray(b.x)) toHelper(`${MAC ? 'm' : 'mx'} ${n(b.x[0])} ${n(b.x[1])}`);   // exact: the phone already chose the speed
        if (Array.isArray(b.p)) toHelper(`ma ${Math.max(0, Math.min(16000, Math.round(+b.p[0] || 0)))} ${Math.max(0, Math.min(16000, Math.round(+b.p[1] || 0)))}`);   // to a spot on the main screen, for touch mode
        if (/^[lrm]$/.test(b.b || '') && /^[duc]{1,3}$/.test(b.a || '')) for (const a of b.a) { toHelper(`b ${b.b} ${a}`); if (a !== 'c') pressed[b.b] = a === 'd'; }
        // a phone that drops off mid-drag must not leave the button held down: while it is, the phone checks in every second
        clearTimeout(letGo);
        if (Object.values(pressed).some(Boolean)) letGo = setTimeout(() => { for (const k in pressed) if (pressed[k]) { pressed[k] = false; toHelper(`b ${k} u`); } }, 5000);
        if (Array.isArray(b.w)) toHelper(`wh ${n(b.w[0])} ${n(b.w[1])}`);
        return json(res, 200, { ok: true });
      }
      if (p === '/api/claude/answer' && req.method === 'POST') { const b = await readBody(req); claude.answer(String(b.id || ''), b.ok === true); return json(res, 200, { ok: true }); }
      if (p === '/api/launch' && req.method === 'POST') {
        const body = await readBody(req);
        await launchApp(String(body.app || ''));
        return json(res, 200, { ok: true });
      }
      if (p === '/api/switches') return json(res, 200, await switches());
      if (p === '/api/batteries') return json(res, 200, await batteries());
      if (p === '/api/meter') { const [out, mic] = (MAC ? '-1 -1' : await ask('mt', '-1 -1')).split(' ').map(Number); return json(res, 200, { out, mic }); }
      if (p === '/api/weather') return json(res, 200, await weather(url.searchParams.get('lat'), url.searchParams.get('lon')));
      if (p === '/api/places') return json(res, 200, await places(String(url.searchParams.get('q') || '').slice(0, 60)));
      if (p === '/api/pic' && req.method === 'POST') return json(res, 200, { url: await savePic(await readRaw(req, 4 * 1024 * 1024)) });
      if (p === '/api/temps') return json(res, 200, await temps());
      if (p === '/api/stats') return json(res, 200, await pcStats());
      if (p === '/api/unlock' && req.method === 'POST') { if (!MAC) await ask('ul'); return json(res, 200, { ok: true }); }
      if (p === '/api/monitor' && req.method === 'POST') { await run(PC_TOOLS.find(t => t.icon === 'activity').do); return json(res, 200, { ok: true }); }
      if (p === '/api/awake' && req.method === 'POST') { const b = await readBody(req); setAwake(!!b.on, b.minutes); return json(res, 200, { awake: awakeState() }); }
      if (p === '/api/press' && req.method === 'POST') {
        const body = await readBody(req);
        if (body.call) await pressInCall(body.do || ''); else await run(body.do || '');
        if (viaRelay || !isLocalhost(ip)) markPressed();
        if (body.toggle) { setToggle(body.toggle, body.on); broadcast(); }
        return json(res, 200, { ok: true });
      }
      if (p === '/api/level') {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const target = body.target || url.searchParams.get('target') || '';
        if (!TARGET.test(target)) return json(res, 400, { error: 'Unknown target' });
        if (target === 'song') {   // the slider runs over the whole track
          const np = status.np || {};
          if (req.method === 'POST') {
            if (!np.len || MAC) throw new Error('Nothing to move through');
            const to = Math.max(0, Math.min(100, Number(body.value) || 0)) / 100 * np.len;
            if (await ask('sk ' + to.toFixed(1), '0') !== '1') throw new Error('This player doesn’t let other apps move the song');
            moved = { title: np.title, pos: to, at: Date.now() };
            status = { ...status, np: { ...np, pos: to, at: moved.at } }; broadcast();
            return json(res, 200, { value: Math.round(100 * to / np.len), muted: false });
          }
          return json(res, 200, { value: np.len ? Math.round(100 * (np.pos || 0) / np.len) : -1, muted: false });
        }
        if (req.method === 'GET') return json(res, 200, await query(`lg ${target}`));
        if (body.mute) return json(res, 200, await query(`lm ${target}`));
        if (!Number.isFinite(Number(body.value)) || body.value === '' || body.value == null) return json(res, 200, await query(`lg ${target}`));
        return json(res, 200, (await setLevel(target, body.value)) || { pending: true });
      }
      if (p === '/api/record' && req.method === 'POST') {
        return json(res, 200, { combo: await recordCombo() });
      }
      if (p === '/api/check' && req.method === 'POST') {
        const body = await readBody(req);
        return json(res, 200, { error: check(body.do || '') });
      }
      if (p === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write('data: ' + state() + '\n\n');
        res.token = req.headers['x-token'] || url.searchParams.get('token');
        clients.add(res); req.on('close', () => clients.delete(res));
        return;
      }
      return json(res, 404, { error: 'not found' });
    }
    if (p === '/icons/index.json') return json(res, 200, iconNames());
    const ic = p.match(/^\/icons\/([a-z0-9-]+)\.svg$/);
    if (ic) {
      const f = path.join(ICONS, ic[1] + '.svg');
      if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=604800' });
      return fs.createReadStream(f).pipe(res);
    }
    const pic = p.match(PIC);
    if (pic) {
      res.setHeader('x-content-type-options', 'nosniff');
      return fs.readFile(path.join(PICS, pic[1]), (e, d) => { if (e) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': pic[2] === 'png' ? 'image/png' : 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' }); res.end(d); });
    }
    const file = path.join(PUB, p === '/' ? 'index.html' : path.normalize(p).replace(/^[\\/]+/, ''));
    if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
    return serve(res, file);
  } catch (e) {
    return json(res, 400, { error: e.message });
  }
});
function serve(res, file) {
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Phone Deck running.\n  On this PC: http://localhost:${PORT}/pc  (QR code + PIN)\n  On the phone: http://${lanAddress()}:${PORT}/\n  PIN: ${pin}`);
});
