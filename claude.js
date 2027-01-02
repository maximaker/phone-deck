// Claude Code on this computer: which sessions are working, which one waits for you, and (only if switched on)
// answering its permission requests from a paired phone.
// The list needs no setup: Claude Code keeps one small file per running session, and this only reads them.
// Answering adds one hook to Claude Code's settings. Claude still asks on the computer at the same time, the first
// answer wins, and when Phone Deck is closed or nobody answers, nothing is ever allowed by itself.
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

const HOME = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const SESSIONS = path.join(HOME, 'sessions'), SETTINGS = path.join(HOME, 'settings.json');
const SETTLE = 1200;                      // Claude looks "waiting" for a blink between steps: only a wait that lasts counts
const HOLD = 590000, FULL = 4000;         // ms a request stays open (the hook's own limit is 600 s); longest request the phone may allow
const COMPUTER_ONLY = /^(AskUserQuestion|ExitPlanMode)$/;   // these need more than yes or no
const HOOK = /^http:\/\/127\.0\.0\.1:\d+\/api\/claude\/ask$/;

module.exports = ({ file, port, changed, watching }) => {
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  if (!cfg.key) cfg = { on: false, key: crypto.randomBytes(16).toString('hex') };
  const save = () => fs.writeFileSync(file, JSON.stringify(cfg));

  let sessions = [], asks = [], last = '', busy = false;
  const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  async function read() {
    const names = await fs.promises.readdir(SESSIONS).catch(() => []);
    const all = await Promise.all(names.filter(f => /^\d+\.json$/.test(f)).map(async f => {
      try { return JSON.parse(await fs.promises.readFile(path.join(SESSIONS, f), 'utf8')); } catch { return null; }   // being written: next time
    }));
    const now = Date.now();
    return all.filter(s => s && s.sessionId && s.kind === 'interactive' && alive(s.pid)).map(s => {
      const at = s.statusUpdatedAt || s.startedAt || 0, waits = s.status === 'waiting';
      return { id: s.sessionId, name: String(s.name || path.basename(s.cwd || '') || 'Session').slice(0, 80), where: path.basename(s.cwd || ''),
        st: waits && now - at > SETTLE ? 'wait' : s.status === 'idle' ? 'idle' : 'work', waits, ok: waits && /permission/i.test(s.waitingFor || ''), at, desk: s.entrypoint === 'claude-desktop' };
    });
  }
  async function look() {
    if (busy) return; busy = true;
    try {
      sessions = await read();
      for (const a of [...asks]) {
        const s = sessions.find(x => x.id === a.sid);
        if (s && s.waits) a.waited = true;
        else if (a.waited || (!s && Date.now() - a.at > 5000 && a.known)) drop(a);   // answered on the computer, or that session closed
        if (s) a.known = true;
        // shown only once Claude really asks: in auto mode most requests settle by themselves
        a.show = s ? s.st === 'wait' : Date.now() - a.at > 2500;
      }
      tell();
    } finally { busy = false; }
  }
  function tell() { const now = JSON.stringify(state()); if (now !== last) { last = now; changed(); } }
  setInterval(() => { if (watching() || asks.length) look().catch(() => {}); }, 1000).unref();

  function state() {
    if (!sessions.length && !asks.length) return undefined;
    const rank = { wait: 0, work: 1, idle: 2 };
    return {
      answers: !!cfg.on,
      sessions: sessions.map(({ waits, ...s }) => s).sort((a, b) => rank[a.st] - rank[b.st] || b.at - a.at).slice(0, 30),
      asks: asks.filter(a => a.show).map(({ id, sid, what, where, text, full }) => ({ id, sid, what, where, text, full })),
    };
  }

  // ---------- answering ----------
  // Characters that hide or reorder text could make a command look like another one: write them out.
  const plain = s => String(s).replace(/\r\n/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u00ad\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]|\udb40[\udc00-\udfff]/g,
    c => `[U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}]`);
  function describe(tool, i) {
    if (/^(Bash|PowerShell)$/.test(tool)) { const { command, description, ...rest } = i; return ['Run a command', String(command || '') + (Object.keys(rest).length ? '\n\n' + JSON.stringify(rest, null, 1) : '')]; }
    if (tool === 'Write') return ['Write a file', `${i.file_path}\n\n${i.content}`];
    if (tool === 'Edit') return ['Change a file', `${i.file_path}${i.replace_all ? '\n(everywhere in it)' : ''}\n\nOld:\n${i.old_string}\n\nNew:\n${i.new_string}`];
    const mcp = tool.match(/^mcp__(.+?)__(.+)$/);
    return [mcp ? `Use ${mcp[2].replace(/[_-]+/g, ' ')} (${mcp[1].replace(/_+/g, ' ')})` : `Use ${tool}`, JSON.stringify(i, null, 1)];
  }
  function drop(a, decision) {
    if (!asks.includes(a)) return false;
    asks = asks.filter(x => x !== a); clearTimeout(a.timer);
    if (a.res.writableEnded || a.res.destroyed) return false;
    a.res.writeHead(200, { 'content-type': 'application/json' });
    a.res.end(decision ? JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }) : '{}');
    return true;
  }
  function ask(req, res, body) {
    const tool = String(body.tool_name || '');
    if (!cfg.on || req.headers['x-phone-deck'] !== cfg.key || !tool || COMPUTER_ONLY.test(tool) || asks.length >= 20) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{}'); }
    const [what, raw] = describe(tool, body.tool_input || {}), text = plain(raw);
    const a = { id: crypto.randomBytes(8).toString('hex'), sid: String(body.session_id || ''), what: plain(what).slice(0, 120), where: path.basename(String(body.cwd || '')), text: text.slice(0, FULL), full: text.length <= FULL, at: Date.now(), res };
    a.timer = setTimeout(() => { drop(a); tell(); }, HOLD);
    res.on('close', () => { if (asks.includes(a)) { drop(a); tell(); } });
    asks.push(a); look().catch(() => {});
  }
  function answer(id, ok) {
    const a = asks.find(x => x.id === id && x.show);
    if (!cfg.on || !a) throw new Error('Already answered on the computer');
    if (ok && !a.full) throw new Error('Too long to show here. Answer on the computer.');
    const sent = drop(a, ok ? { behavior: 'allow' } : { behavior: 'deny', message: 'The user denied this from their phone.' });
    tell();
    if (!sent) throw new Error('Already answered on the computer');
  }

  // ---------- the switch: one hook in Claude Code's settings, everything else there stays as it is ----------
  function setHook(on) {
    let text = null; try { text = fs.readFileSync(SETTINGS, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    let s; try { s = text && text.trim() ? JSON.parse(text.replace(/^\ufeff/, '')) : {}; } catch { throw new Error('Claude Code’s settings file has a mistake in it, so nothing was changed.'); }
    const before = JSON.stringify(s), had = s.hooks && s.hooks.PermissionRequest;
    const keep = (Array.isArray(had) ? had : []).map(g => g && Array.isArray(g.hooks) && g.hooks.some(h => h && HOOK.test(h.url)) ? { ...g, hooks: g.hooks.filter(h => !(h && HOOK.test(h.url))) } : g).filter(g => !(g && Array.isArray(g.hooks) && !g.hooks.length));
    if (on) keep.push({ hooks: [{ type: 'http', url: `http://127.0.0.1:${port}/api/claude/ask`, headers: { 'x-phone-deck': cfg.key }, timeout: 600 }] });
    if (keep.length) s.hooks = { ...s.hooks, PermissionRequest: keep };
    else if (had) { delete s.hooks.PermissionRequest; if (!Object.keys(s.hooks).length) delete s.hooks; }
    if (JSON.stringify(s) === before) return;
    if (text !== null) fs.writeFileSync(SETTINGS + '.phone-deck.bak', text);
    const real = text !== null ? fs.realpathSync(SETTINGS) : SETTINGS, tmp = real + '.phone-deck.tmp';   // a linked file stays linked
    fs.writeFileSync(tmp, JSON.stringify(s, null, 2) + '\n'); fs.renameSync(tmp, real);
  }
  function turn(on) {
    setHook(on); cfg.on = on; save();
    if (!on) for (const a of [...asks]) drop(a);
    tell();
  }
  return { state, ask, answer, turn, look, info: () => ({ found: fs.existsSync(SESSIONS), on: !!cfg.on }) };
};
