// Use away from home: keeps a connection open to the Phone Deck relay and replays what the phone
// sends through it against this PC's own server, marked as remote (so it is never treated as local:
// no pairing, no PC-only pages, a pairing token needed for everything).
const http = require('http');

function startRemote({ relay, id, secret, port, mark, onState }) {
  let ws = null, stopped = false, wait = 1000, timer = null;
  const reqs = new Map();
  const set = s => { try { onState(s); } catch {} };
  const send = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };

  function connect() {
    if (stopped) return;
    set('connecting');
    const u = relay.replace(/^http/, 'ws').replace(/\/$/, '') + `/pc?id=${id}&key=${secret}`;
    try { ws = new WebSocket(u); } catch { return retry(); }
    const me = ws;
    // an attempt that neither opens nor fails (after sleep or a network change) must not hang forever
    const stuck = setTimeout(() => { if (me.readyState === 0) { me.onclose = null; try { me.close(); } catch {} set('unreachable'); retry(); } }, 15000);
    // a link that dies silently: ask the relay every 20 s; once it has answered (newer relays do),
    // no answer for 50 s means the link is dead, so drop it and reconnect
    let heard = 0, answers = false, beat = null;
    const dead = () => { clearInterval(beat); me.onclose = null; try { me.close(); } catch {} for (const r of reqs.values()) r.destroy(); reqs.clear(); set('unreachable'); retry(); };
    ws.onopen = () => {
      clearTimeout(stuck); wait = 1000; set('connected'); heard = Date.now();
      beat = setInterval(() => {
        if (me.readyState !== 1 || (answers && Date.now() - heard > 50000)) return dead();
        try { me.send('{"t":"ping"}'); } catch { dead(); }
      }, 20000);
    };
    ws.addEventListener('message', ev => { heard = Date.now(); if (ev.data === '{"t":"pong"}') answers = true; });
    ws.onclose = ev => { clearTimeout(stuck); clearInterval(beat); for (const r of reqs.values()) r.destroy(); reqs.clear(); set(ev.code === 1006 ? 'unreachable' : 'disconnected'); retry(); };
    ws.onerror = () => {};
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'abort') { const r = reqs.get(m.rid); if (r) { r.destroy(); reqs.delete(m.rid); } return; }
      if (m.t !== 'req') return;
      const body = m.b ? Buffer.from(m.b, 'base64') : null;
      const r = http.request({ host: '127.0.0.1', port, method: m.m, path: m.u, headers: { ...m.h, 'x-pd-remote': mark, ...(body ? { 'content-length': body.length } : {}) } }, res => {
        send({ t: 'head', rid: m.rid, s: res.statusCode, h: res.headers });
        res.on('data', d => send({ t: 'data', rid: m.rid, d: d.toString('base64') }));
        res.on('end', () => { reqs.delete(m.rid); send({ t: 'end', rid: m.rid }); });
      });
      r.on('error', () => { reqs.delete(m.rid); send({ t: 'head', rid: m.rid, s: 502, h: {} }); send({ t: 'end', rid: m.rid }); });
      reqs.set(m.rid, r);
      r.end(body || undefined);
    };
  }
  function retry() {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(connect, wait); wait = Math.min(wait * 2, 10000);   // a phone may be waiting: never leave it long after the internet is back
  }
  connect();
  return { stop() { stopped = true; clearTimeout(timer); if (ws) try { ws.close(); } catch {} set('off'); } };
}
module.exports = { startRemote };
