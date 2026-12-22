// macOS helper: the same line protocol as helper.ps1, done with tools that ship with macOS.
//   k <vk,vk,...>   press a combo (Windows virtual-key codes, as the server sends them)
//   t <base64>      type text
//   f               reply "fg <name of the app in front>"
//   r               reply "rec" (recording a combo is not available on macOS yet)
//   lg|ls|lm <target> [value]   read / set / toggle-mute a level; reply "res <value> <muted>", -1 = not available
// Keys and typing go through System Events, so macOS asks once for Accessibility (and Automation) permission.
const { execFile, spawn } = require('child_process');
const path = require('path'), fs = require('fs');

const osa = (script, lang) => new Promise(ok => {
  const args = lang ? ['-l', lang, '-e', script] : ['-e', script];
  execFile('osascript', args, { timeout: 4000 }, (err, out) => ok(err ? null : String(out).trim()));
});
const out = s => process.stdout.write(s + '\n');

// The built app carries pdinput (mac/pdinput.swift): one running process that does keys, typing, pointer and screen.
// Without it (running from the repo) the slower osascript versions below are used.
const FAST = path.join(__dirname, 'pdinput');
let fast = null;
function startFast() {
  if (!fs.existsSync(FAST)) return;
  fast = spawn(FAST, [], { stdio: ['pipe', 'pipe', 'inherit'] });
  fast.stdout.pipe(process.stdout, { end: false });
  fast.stdin.on('error', () => {});
  fast.on('error', () => { fast = null; });
  fast.on('exit', () => { fast = null; setTimeout(startFast, 1000); });
}
startFast();
const VOLUME_KEYS = /^k (173|174|175)$/;   // these go through the volume code below
const forFast = line => fast && /^(k|t|m|mx|ma|b|wh|sc|f|fx|x|ra) ?/.test(line) && !VOLUME_KEYS.test(line);

// Windows VK code -> macOS key code
const KEY = {
  0x41: 0, 0x53: 1, 0x44: 2, 0x46: 3, 0x48: 4, 0x47: 5, 0x5A: 6, 0x58: 7, 0x43: 8, 0x56: 9, 0x42: 11, 0x51: 12,
  0x57: 13, 0x45: 14, 0x52: 15, 0x59: 16, 0x54: 17, 0x31: 18, 0x32: 19, 0x33: 20, 0x34: 21, 0x36: 22, 0x35: 23,
  0xBB: 24, 0x39: 25, 0x37: 26, 0xBD: 27, 0x38: 28, 0x30: 29, 0xDD: 30, 0x4F: 31, 0x55: 32, 0xDB: 33, 0x49: 34,
  0x50: 35, 0x0D: 36, 0x4C: 37, 0x4A: 38, 0xDE: 39, 0x4B: 40, 0xBA: 41, 0xDC: 42, 0xBC: 43, 0xBF: 44, 0x4E: 45,
  0x4D: 46, 0xBE: 47, 0x09: 48, 0x20: 49, 0xC0: 50, 0x08: 51, 0x1B: 53,
  0x70: 122, 0x71: 120, 0x72: 99, 0x73: 118, 0x74: 96, 0x75: 97, 0x76: 98, 0x77: 100, 0x78: 101, 0x79: 109,
  0x7A: 103, 0x7B: 111, 0x7C: 105, 0x7D: 107, 0x7E: 113, 0x7F: 106, 0x80: 64, 0x81: 79, 0x82: 80, 0x83: 90,
  0x24: 115, 0x21: 116, 0x2E: 117, 0x23: 119, 0x22: 121, 0x25: 123, 0x27: 124, 0x28: 125, 0x26: 126,
  0x6E: 65, 0x6A: 67, 0x6B: 69, 0x6F: 75, 0x6D: 78, 0x60: 82, 0x61: 83, 0x62: 84, 0x63: 85, 0x64: 86,
  0x65: 87, 0x66: 88, 0x67: 89, 0x68: 91, 0x69: 92,
};
const MOD = { 0x11: 'control down', 0x10: 'shift down', 0x12: 'option down', 0x5B: 'command down' };
// media keys go out as system events (NX_KEYTYPE_*)
const MEDIA = { 0xB3: 16, 0xB0: 17, 0xB1: 18 };

function mediaKey(code) {
  return osa(`ObjC.import('AppKit'); ObjC.import('CoreGraphics');
    [true, false].forEach(function (down) {
      var ev = $.NSEvent.otherEventWithTypeLocationModifierFlagsTimestampWindowNumberContextSubtypeData1Data2(
        14, $.NSMakePoint(0, 0), down ? 0xa00 : 0xb00, 0, 0, null, 8, (${code} << 16) | ((down ? 0xa : 0xb) << 8), -1);
      $.CGEventPost(0, ev.CGEvent);
    });`, 'JavaScript');
}

async function press(vks) {
  if (vks.length === 1 && MEDIA[vks[0]] !== undefined) return mediaKey(MEDIA[vks[0]]);
  if (vks.length === 1 && vks[0] === 0xAF) return level('ls', 'volume', Math.min(100, (await vol()).value + 6));
  if (vks.length === 1 && vks[0] === 0xAE) return level('ls', 'volume', Math.max(0, (await vol()).value - 6));
  if (vks.length === 1 && vks[0] === 0xAD) return level('lm', 'volume');
  const mods = vks.filter(v => MOD[v]).map(v => MOD[v]);
  const key = vks.filter(v => !MOD[v]).pop();
  if (key === undefined || KEY[key] === undefined) return;
  await osa(`tell application "System Events" to key code ${KEY[key]}${mods.length ? ` using {${mods.join(', ')}}` : ''}`);
}

// trackpad screen view (needs Screen Recording permission for the app running Phone Deck)
async function screenMac(w, cw, ch) {
  const f = require('path').join(require('os').tmpdir(), 'phone-deck-screen.jpg');
  const pos = await osa(`ObjC.import('CoreGraphics'); ObjC.import('AppKit'); var p = $.CGEventGetLocation($.CGEventCreate(null)); var s = $.NSScreen.mainScreen.frame.size; [Math.round(p.x), Math.round(p.y), s.width, s.height].join(' ')`, 'JavaScript');
  let [x, y, W, H] = (pos || '0 0 0 0').split(' ').map(Number), args = ['-x', '-t', 'jpg'];
  if (cw && ch && W && H) {
    cw = Math.min(cw, W); ch = Math.min(ch, H);
    const l = Math.max(0, Math.min(x - (cw >> 1), W - cw)), t = Math.max(0, Math.min(y - (ch >> 1), H - ch));
    args.push('-R', `${l},${t},${cw},${ch}`); x -= l; y -= t; W = cw; H = ch;
  }
  await new Promise(ok => execFile('screencapture', [...args, f], () => ok()));
  await new Promise(ok => execFile('sips', ['-Z', String(w), f], () => ok()));
  let b64 = ''; try { b64 = require('fs').readFileSync(f).toString('base64'); } catch {}
  out(`sc ${x} ${y} ${W} ${H} ${b64}`);
}

function mouse(js) { return osa(`ObjC.import('CoreGraphics'); ${js}`, 'JavaScript'); }

async function typeText(text) {
  const s = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  await osa(`tell application "System Events" to keystroke "${s}"`);
}

async function vol() {
  const r = await osa('get volume settings');
  const v = r && r.match(/output volume:(\d+|missing value)/), m = r && r.match(/output muted:(true|false)/);
  return { value: v && v[1] !== 'missing value' ? Number(v[1]) : -1, muted: !!(m && m[1] === 'true') };
}
async function level(cmd, target, val) {
  if (target !== 'volume') return { value: -1, muted: false }; // brightness and per-app volume: not on macOS
  if (cmd === 'ls') await osa(`set volume output volume ${Math.max(0, Math.min(100, Number(val) || 0))}`);
  if (cmd === 'lm') await osa('set volume output muted (not (output muted of (get volume settings)))');
  return vol();
}

// the app in front, by name ("Google Chrome", "Code", "Spotify")
let fgBusy = false;
function frontApp() {
  if (fgBusy) return; fgBusy = true;
  const done = name => { fgBusy = false; out('fg ' + (name || '')); };
  execFile('lsappinfo', ['front'], { timeout: 2000 }, (err, asn) => {
    asn = !err && String(asn).trim();
    if (!asn) return done('');
    execFile('lsappinfo', ['info', '-only', 'name', asn], { timeout: 2000 }, (e2, o) => {
      const m = !e2 && String(o).match(/"(?:LSDisplayName|name)"\s*=\s*"([^"]*)"/i);
      done(m && m[1]);
    });
  });
}

// commands run one at a time, in order (replies are matched in order by the server)
let chain = Promise.resolve();
let buf = '';
process.stdin.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (forFast(line)) { fast.stdin.write(line + '\n'); continue; }
    if (line === 'f') { frontApp(); continue; }
    chain = chain.then(() => handle(line)).catch(() => {});
  }
});
process.stdin.on('end', () => chain.then(() => process.exit(0)));

async function handle(line) {
  let m;
  if ((m = line.match(/^k ([\d,]+)$/))) return press(m[1].split(',').map(Number));
  if ((m = line.match(/^t (.*)$/))) return typeText(Buffer.from(m[1], 'base64').toString('utf8'));
  if ((m = line.match(/^mx? (-?\d+) (-?\d+)$/))) return mouse(`var p = $.CGEventGetLocation($.CGEventCreate(null)); p.x += ${m[1]}; p.y += ${m[2]};
    $.CGEventPost(0, $.CGEventCreateMouseEvent(null, 5, p, 0));`);
  if ((m = line.match(/^b ([lrm]) ([duc])$/))) {
    const [dn, up, btn] = m[1] === 'r' ? [3, 4, 1] : m[1] === 'm' ? [25, 26, 2] : [1, 2, 0];
    const kinds = m[2] === 'd' ? [dn] : m[2] === 'u' ? [up] : [dn, up];
    return mouse(`var p = $.CGEventGetLocation($.CGEventCreate(null));
      ${JSON.stringify(kinds)}.forEach(function (k) { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, k, p, ${btn})); });`);
  }
  if ((m = line.match(/^wh (-?\d+) (-?\d+)$/))) return mouse(`$.CGEventPost(0, $.CGEventCreateScrollWheelEvent(null, 0, 2, ${Math.round(m[1] / 4)}, ${Math.round(m[2] / 4)}));`);
  if ((m = line.match(/^sc (\d+)(?: (\d+) (\d+))?$/))) return screenMac(Number(m[1]), Number(m[2]) || 0, Number(m[3]) || 0);
  if (line === 'r') return out('rec');
  if (line === 'np') return out('np e30=');   // what is playing: not on macOS yet
  if (line === 'fx') return out('fx 0');
  if (line === 'ra') return out('ra W10=');
  if (line.startsWith('x ')) return out('xi e30=');
  if ((m = line.match(/^(lg|ls|lm) (\S+)(?: (\d+))?$/))) {
    const r = await level(m[1], m[2], m[3]);
    return out(`res ${r.value} ${r.muted ? 1 : 0}`);
  }
}
