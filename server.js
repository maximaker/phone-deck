// Phone Deck: a phone-as-Stream-Deck server for Windows. Home network only.
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, exec } = require('child_process');
const QRCode = require('qrcode');

const PORT = Number(process.env.PORT) || 8777;
const DIR = __dirname;
// Your layout, pairings and toggle states live in DATA: next to the code when run from the
// repo, or in %APPDATA%\\Phone Deck when installed (the tray sets PHONE_DECK_DATA).
const DATA = process.env.PHONE_DECK_DATA || DIR;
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
let tokens = fs.existsSync(TOK) ? JSON.parse(fs.readFileSync(TOK, 'utf8')) : [];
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
function isHome(ip) {
  ip = cleanIp(ip);
  if (isLocalhost(ip)) return true;
  const m = ip.match(/^(\d+)\.(\d+)\./);
  if (!m) return /^fe80:/i.test(ip); // IPv6 link-local
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal && isHome(n.address) && !n.address.startsWith('172.')) return n.address;
    }
  }
  for (const list of Object.values(os.networkInterfaces()))
    for (const n of list || []) if (n.family === 'IPv4' && !n.internal) return n.address;
  return 'localhost';
}

// ---------- helper: sends keys, reads levels (helper.ps1 on Windows, helper-mac.js on macOS) ----------
let fgApp = '';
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
function query(line) { return new Promise(ok => { resWaiters.push(ok); toHelper(line); }); }

// ---------- levels (sliders) ----------
const TARGET = /^(volume|brightness|app:[\w .-]{1,60})$/;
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
function check(action) {
  for (const step of String(action).split(/\s*;\s*/).filter(Boolean)) {
    const m = step.match(/^(type|open|wait):/);
    if (m) continue;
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
    else if (b.kind === 'dial') e = check(b.left || '') || check(b.right || '') || (!b.left || !b.right ? 'needs both directions' : null);
    else if (b.kind === 'toggle') e = check(b.do || '') || (b.off ? check(b.off) : null) || (!b.id ? 'missing id' : null);
    else e = check(b.do || '');
    if (e) return `${b.label}: ${e}`;
  }
  return null;
}
async function run(action) {
  const err = check(action);
  if (err) throw new Error(err);
  for (const step of String(action).split(/\s*;\s*/).filter(Boolean)) {
    const m = step.match(/^(type|open|wait):([\s\S]*)$/);
    if (!m) {
      for (const combo of step.trim().split(/\s+/)) { toHelper('k ' + parseCombo(combo).join(',')); await sleep(60); }
    } else if (m[1] === 'type') toHelper('t ' + Buffer.from(m[2], 'utf8').toString('base64'));
    else if (m[1] === 'wait') await sleep(Math.min(Number(m[2]) || 0, 10000));
    else if (m[1] === 'open') { const t = m[2].trim().replace(/"/g, ''); exec(MAC ? `open "${t}"` : `start "" "${t}"`); }
  }
}

// ---------- live updates ----------
const clients = new Set();
function pageFor(app) {
  const a = (app || '').toLowerCase();
  const hit = config.pages.find(p => (p.apps || []).some(x => x.toLowerCase() === a));
  return (hit || config.pages.find(p => !(p.apps || []).length) || config.pages[0] || {}).id || null;
}
function state() { return JSON.stringify({ app: fgApp, page: pageFor(fgApp), toggles }); }
function broadcast() { const s = 'data: ' + state() + '\n\n'; for (const res of clients) res.write(s); }
setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000);

// ---------- http ----------
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
function json(res, code, body) { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); }
function readBody(req) {
  return new Promise((ok, bad) => {
    let s = ''; req.on('data', d => { s += d; if (s.length > 1e6) { bad(new Error('too big')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { bad(e); } });
  });
}
function authed(req, url) {
  const t = req.headers['x-token'] || url.searchParams.get('token');
  return !!t && tokens.includes(t);
}

const server = http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress;
  if (!isHome(ip)) { res.writeHead(403); return res.end('Home network only'); }
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (p === '/pc' || p === '/api/pcinfo') {
      if (!isLocalhost(ip)) { res.writeHead(403); return res.end('Open this on the PC'); }
      if (p === '/pc') return serve(res, path.join(PUB, 'pc.html'));
      const link = `http://${lanAddress()}:${PORT}/`;
      return json(res, 200, { link, nameLink: `http://${PC_NAME}:${PORT}/`, pin, app: fgApp, qr: await QRCode.toDataURL(link, { margin: 1, width: 320 }), phones: tokens.length });
    }
    if (p === '/api/hello') {
      // Open to other origins on the home network: a phone that lost its PC asks every address
      // "are you Phone Deck?" and moves to the one that answers with the same id.
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
      return res.end(JSON.stringify({ app: 'phone-deck', id: SERVER_ID, name: PC_NAME, ip: lanAddress(), port: PORT, pc: os.hostname() }));
    }
    if (p === '/api/pair' && req.method === 'POST') {
      const body = await readBody(req);
      if (String(body.pin || '').trim() !== pin) {
        if (++wrongPins >= 5) { pin = newPin(); wrongPins = 0; console.log('Too many wrong PINs. New PIN: ' + pin); }
        return json(res, 401, { error: 'Wrong PIN' });
      }
      wrongPins = 0;
      const t = crypto.randomBytes(24).toString('hex');
      tokens.push(t); fs.writeFileSync(TOK, JSON.stringify(tokens));
      return json(res, 200, { token: t });
    }
    if (p.startsWith('/api/')) {
      if (!authed(req, url)) return json(res, 401, { error: 'Not paired' });
      if (p === '/api/config' && req.method === 'GET') return json(res, 200, config);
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
      if (p === '/api/toggle' && req.method === 'POST') {
        const body = await readBody(req); // set the state without sending keys (to resync)
        setToggle(body.toggle, body.on); broadcast();
        return json(res, 200, { ok: true });
      }
      if (p === '/api/press' && req.method === 'POST') {
        const body = await readBody(req);
        await run(body.do || '');
        if (body.toggle) { setToggle(body.toggle, body.on); broadcast(); }
        return json(res, 200, { ok: true });
      }
      if (p === '/api/level') {
        const body = req.method === 'POST' ? await readBody(req) : {};
        const target = body.target || url.searchParams.get('target') || '';
        if (!TARGET.test(target)) return json(res, 400, { error: 'Unknown target' });
        if (req.method === 'GET') return json(res, 200, await query(`lg ${target}`));
        if (body.mute) return json(res, 200, await query(`lm ${target}`));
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
