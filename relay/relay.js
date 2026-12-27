// Phone Deck relay: lets a paired phone reach its PC from outside the home network.
//
// The PC opens a WebSocket out to   /pc?id=<id>&key=<secret>   and keeps it open.
// A phone opens                     /to/<id>                   once (sets a cookie, then redirects to /)
// and from then on every request it makes is passed to that PC through the socket and the answer
// streamed back. The relay keeps nothing about the traffic: no logs of requests, no tokens.
// The PC still checks the phone's pairing token on every call, and never pairs over the relay.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT) || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const MAX_PCS = Number(process.env.MAX_PCS) || 500;          // how many PCs may ever claim an id here
const ALLOW = (process.env.ALLOW_PCS || '').split(',').map(s => s.trim()).filter(Boolean); // optional: only these ids
const MAX_BODY = 4 * 1024 * 1024;
const ID = /^[a-f0-9]{32}$/;

fs.mkdirSync(DATA, { recursive: true });
const CLAIMS = path.join(DATA, 'pcs.json');
let claims = {}; try { claims = JSON.parse(fs.readFileSync(CLAIMS, 'utf8')); } catch {}
const saveClaims = () => fs.writeFile(CLAIMS, JSON.stringify(claims), () => {});
const hash = s => crypto.createHash('sha256').update(String(s)).digest('hex');

const live = new Map(); // id -> { ws, pending: Map(rid -> { res, started }) }
const gone = new Map(); // id -> when it dropped (kept in memory only)
const agoText = ms => ms < 90000 ? Math.max(1, Math.round(ms / 1000)) + ' s' : ms < 5400000 ? Math.round(ms / 60000) + ' min' : Math.round(ms / 3600000) + ' h';
let nextRid = 1;

// the client's public address, as Cloudflare / the proxy saw it; IPv6 compared by its /64 (one home network)
function clientNet(req) {
  const ip = String(req.headers['cf-connecting-ip'] || (req.headers['x-forwarded-for'] || '').split(',')[0] || req.socket.remoteAddress || '').trim();
  return ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
}
function cookieId(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)pd_pc=([a-f0-9]{32})/);
  return m ? m[1] : null;
}
// on the "not connected" page: come back by itself when the PC does, and ways over to the Wi-Fi or the phone's other
// computers. The list stays on the phone (the app's own storage, same address); this only reads it there.
const svg = p => '<svg viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>';
const mark = ok => '<i>' + svg(ok ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '<path d="M7 7l10 10M17 7L7 17"/>') + '</i>';
const others = (id, ago) => `<style>
.path { list-style: none; margin: 18px 0 4px; padding: 0; display: grid; grid-template-columns: repeat(3, 1fr); text-align: center; }
.path li { position: relative; display: grid; justify-items: center; align-content: start; min-width: 0; padding: 0 4px; }
.path li + li::before { content: ''; position: absolute; top: 25px; left: calc(-50% + 32px); right: calc(50% + 32px); height: 2px; border-radius: 1px; background: #4a4a48; }
.path .node { position: relative; width: 52px; height: 52px; border-radius: 16px; display: grid; place-items: center; background: #111; box-shadow: inset 0 0 0 1px rgba(255,255,255,.09); margin-bottom: 10px; }
.path .node > svg { width: 24px; height: 24px; color: #d9d9d6; } .path .node > svg:not(.os) { fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.path i { position: absolute; right: -6px; bottom: -6px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center; background: #8a8a86; color: #111; }
.path i svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 3.2; stroke-linecap: round; stroke-linejoin: round; }
.path .ok i { background: #4ade80; } .path .bad i { background: #ff7a70; }
.path b { max-width: 100%; font-weight: 500; font-size: 14px; line-height: 1.3; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.path small { font-size: 13px; line-height: 1.3; color: #b0b0b0; } .path .ok small { color: #6ee7a0; } .path .bad small { color: #ff9a92; }
.path .fill { fill: currentColor !important; stroke: none !important; }
button { font: inherit; border-radius: 12px; padding: 12px; color: inherit; background: #232323; border: 1px solid #3b3b39; } button.main { color: #191204; background: #ffbd2e; border-color: transparent; font-weight: 600; }
</style><ol class=path>
<li class=ok><span class=node>${svg('<rect x="6" y="2" width="12" height="20" rx="2"/><path d="M12 18h.01"/>')}${mark(1)}</span><b>This phone</b><small>Working</small></li>
<li class=ok id=r><span class=node>${svg('<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9"/>')}${mark(1)}</span><b>Relay</b><small>Working</small></li>
<li class=bad><span class=node id=c>${svg('<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>')}${mark(0)}</span><b id=n>Your computer</b><small>Not connected</small></li>
</ol><p id=t style="margin:20px 0 0;color:#b9b9b5"></p><div id=o style="display:grid;gap:8px;margin-top:20px"></div><p id=w role=status style="margin:16px 0 0;color:#96968f;font-size:14px">Checking again every few seconds…</p><script>
const $ = s => document.querySelector(s), seen = ${ago == null ? "''" : "'It was last connected " + ago + " ago. '"};
const add = (text, main, go) => { const b = document.createElement('button'); b.textContent = text; if (main) b.className = 'main'; b.onclick = go; $('#o').append(b); };
$('#t').textContent = seen + 'Check that it’s on, awake and online, with Phone Deck running and “Use away from home” on. This page opens your deck as soon as it’s back.';
try {
  const all = Object.entries(JSON.parse(localStorage.getItem('pdPCs') || '{}')), nice = p => String(p.name || 'your computer').replace(/\\.local$/i, '');
  const mine = all.find(([, p]) => p.away && p.away.endsWith('/${id}'));
  if (mine) {
    const p = mine[1], mac = p.os === 'mac' || /\\.local$/i.test(p.name || '');
    $('h1').textContent = nice(p) + ' isn’t connected'; $('#n').textContent = nice(p);
    const pic = $('#c svg'); pic.innerHTML = '<path d="' + (mac ? 'M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701' : 'M2 2h9.5v9.5H2zM12.5 2H22v9.5h-9.5zM2 12.5h9.5V22H2zM12.5 12.5H22V22h-9.5z') + '"/>'; pic.classList.add('fill');
    if (/^http:\\/\\//.test(p.base || '') && p.token) add('Open over Wi‑Fi', true, () => {
      const keep = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('pd')) keep[k] = localStorage.getItem(k); }
      delete keep.pdHello; delete keep.pdPinned; delete keep.pdNameAsked; keep.pdToken = p.token;
      location.href = p.base + '/#carry=' + encodeURIComponent(JSON.stringify(keep));
    });
  }
  for (const [pid, p] of all) {
    if (!p.away || !p.token || !p.away.startsWith(location.origin + '/to/') || p.away.endsWith('/${id}')) continue;
    add('Switch to ' + nice(p), false, () => { localStorage.setItem('pdToken', p.token); localStorage.setItem('pdHello', JSON.stringify({ id: pid, pc: p.name, os: p.os })); location.href = p.away; });
  }
} catch {}
const relay = ok => { const r = $('#r'); r.className = ok ? 'ok' : 'bad'; r.querySelector('small').textContent = ok ? 'Working' : 'Not reachable'; r.querySelector('i path').setAttribute('d', ok ? 'M5 12.5l4.5 4.5L19 7.5' : 'M7 7l10 10M17 7L7 17'); };
const look = async () => { if (!document.hidden) try { const j = await (await fetch('/relay/near', { cache: 'no-store' })).json(); relay(true); if (j.up) location.reload(); } catch { relay(false); } };
setInterval(look, 3000); document.addEventListener('visibilitychange', look);
</script>`;
function page(res, status, title, text, more = '') {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(`<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#141413;color:#f2f2ef;font:16px/1.5 system-ui,sans-serif">
<main style="width:min(100%,24rem);box-sizing:border-box;padding:24px"><h1 style="font-size:22px;margin:0 0 8px">${title}</h1>${text && `<p style="margin:0;color:#b9b9b5">${text}</p>`}${more}</main>`);
}

const STATIC = { '/manifest.json': 'application/manifest+json', '/icon-192.png': 'image/png', '/icon-512.png': 'image/png', '/icon.svg': 'image/svg+xml' };
const PASS_REQ = ['x-token', 'content-type', 'accept', 'user-agent', 'last-event-id'];
const PASS_RES = ['content-type', 'cache-control', 'x-cursor', 'location'];

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/health') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok ' + live.size); }

  // the away link: remember which PC this phone wants, then go to the app (the #fragment survives the redirect)
  const to = url.pathname.match(/^\/to\/([a-f0-9]{32})\/?$/);
  if (to) {
    res.writeHead(302, { 'set-cookie': `pd_pc=${to[1]}; Path=/; Max-Age=31536000; Secure; HttpOnly; SameSite=Lax`, location: '/', 'cache-control': 'no-store' });
    return res.end();
  }

  // install files: phones fetch the manifest and its icons without cookies, so serve them from here
  const st = STATIC[url.pathname];
  if (st) {
    res.writeHead(200, { 'content-type': st, 'cache-control': 'public, max-age=3600' });
    return res.end(fs.readFileSync(path.join(__dirname, 'static', url.pathname.slice(1))));
  }

  // the phone's Wi-Fi page asks whether its computer is on: only a yes/no, and only for someone who has its long secret link
  if (url.pathname === '/relay/up') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' });
    return res.end(JSON.stringify({ up: live.has(url.searchParams.get('id') || '') }));
  }

  const id = cookieId(req);
  if (!id) return page(res, 404, 'Phone Deck relay', 'This passes Phone Deck between your phone and your PC when you are away from home. Open it from your phone’s Phone Deck: Settings, then “Connect over the internet”.');
  const pc = live.get(id);
  // is the phone on the same network as its PC? (then it's faster to talk on the Wi-Fi). Only a yes/no leaves.
  if (url.pathname === '/relay/near') {
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    return res.end(JSON.stringify({ up: !!pc, near: !!(pc && pc.net && pc.net === clientNet(req)) }));
  }
  if (!pc) {
    if (url.pathname.startsWith('/api/')) {
      res.writeHead(503, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      return res.end(JSON.stringify({ error: 'Your PC is not connected to the relay' }));
    }
    return page(res, 503, 'Your PC isn’t connected', '', others(id, gone.has(id) ? agoText(Date.now() - gone.get(id)) : null));
  }
  if (pc.pending.size > 64) { res.writeHead(429); return res.end('Too many requests'); }

  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
  req.on('end', () => {
    const rid = nextRid++;
    const h = {}; for (const k of PASS_REQ) if (req.headers[k]) h[k] = req.headers[k];
    const entry = { res, started: false };
    pc.pending.set(rid, entry);
    entry.timer = setTimeout(() => finish(pc, rid, 504), 30000);
    send(pc.ws, { t: 'req', rid, m: req.method, u: url.pathname + url.search, h, b: size ? Buffer.concat(chunks).toString('base64') : '' });
    res.on('close', () => { if (pc.pending.has(rid)) { pc.pending.delete(rid); clearTimeout(entry.timer); send(pc.ws, { t: 'abort', rid }); } });
  });
});

function send(ws, msg) { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function finish(pc, rid, status) {
  const e = pc.pending.get(rid); if (!e) return;
  pc.pending.delete(rid); clearTimeout(e.timer);
  if (!e.started) { e.res.writeHead(status, { 'content-type': 'application/json' }); e.res.end(JSON.stringify({ error: 'Your PC did not answer' })); }
  else e.res.end();
}

const wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
server.on('upgrade', (req, sock, head) => {
  const url = new URL(req.url, 'http://x');
  const id = url.searchParams.get('id') || '', key = url.searchParams.get('key') || '';
  const refuse = (code, why) => { sock.write(`HTTP/1.1 ${code} ${why}\r\n\r\n`); sock.destroy(); };
  if (url.pathname !== '/pc' || !ID.test(id) || key.length < 32) return refuse(400, 'Bad Request');
  if (ALLOW.length && !ALLOW.includes(id)) return refuse(403, 'Forbidden');
  const c = claims[id];
  if (c && c.h !== hash(key)) return refuse(403, 'Forbidden');
  if (!c) {
    if (Object.keys(claims).length >= MAX_PCS) return refuse(503, 'Full');
    claims[id] = { h: hash(key), since: Date.now() }; saveClaims();
  }
  wss.handleUpgrade(req, sock, head, ws => {
    const old = live.get(id); if (old) old.ws.close(4000, 'replaced');
    const pc = { ws, pending: new Map(), net: clientNet(req) };
    live.set(id, pc);
    ws.alive = true; ws.on('pong', () => { ws.alive = true; });
    ws.on('message', raw => {
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'ping') { ws.alive = true; return ws.send('{"t":"pong"}'); }
      const e = pc.pending.get(m.rid); if (!e) return;
      if (m.t === 'head') {
        clearTimeout(e.timer); e.started = true;
        const h = { 'x-accel-buffering': 'no' }; for (const k of PASS_RES) if (m.h && m.h[k]) h[k] = m.h[k];
        e.res.writeHead(Number(m.s) || 502, h);
        if (h['content-type'] && h['content-type'].startsWith('text/event-stream')) e.res.flushHeaders();
      } else if (m.t === 'data') e.res.write(Buffer.from(m.d || '', 'base64'));
      else if (m.t === 'end') finish(pc, m.rid);
    });
    ws.on('close', () => {
      if (live.get(id) === pc) { live.delete(id); gone.set(id, Date.now()); }
      for (const rid of [...pc.pending.keys()]) finish(pc, rid, 502);
    });
  });
});
// keep sockets alive through proxies (Cloudflare drops idle ones after ~100 s)
setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 25000);

server.listen(PORT, () => console.log(`Phone Deck relay on :${PORT}`));
