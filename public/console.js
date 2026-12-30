/* Phone Deck console: a tablet version of a dial-and-wheel editing console.
   Demo: every control acts on one small film project (P), so what you turn is what you see on the monitor.
   Live: the same controls work the PC, using the buttons already set up in Phone Deck. */
(() => {
const $ = s => document.querySelector(s), el = (c, h = '', t = 'div') => { const e = document.createElement(t); if (c) e.className = c; e.innerHTML = h; return e; };
// the same finer icon lines as the buttons view: each file is fetched once, then swapped in wherever it shows up
const fine = {}, thin = el => { const n = (el.getAttribute('style') || '').match(/\/icons\/([a-z0-9-]+)\.svg/); if (!n) return;
  (fine[n[1]] = fine[n[1]] || fetch(`/icons/${n[1]}.svg`).then(r => r.ok ? r.text() : Promise.reject()).then(x => `url("data:image/svg+xml,${encodeURIComponent(x.replace('stroke-width="2"', 'stroke-width="1.5"'))}")`))
    .then(u => { if ((el.getAttribute('style') || '').includes(`/icons/${n[1]}.svg`)) el.style.setProperty('--i', u); }, () => {}); };
new MutationObserver(l => l.forEach(m => m.addedNodes.forEach(x => { if (x.nodeType === 1) { if (x.matches('.ic')) thin(x); x.querySelectorAll('.ic').forEach(thin); } }))).observe(document.documentElement, { childList: true, subtree: true });
document.querySelectorAll('.ic').forEach(thin);
const ic = n => n && n.emoji ? `<em>${n.emoji.replace(/[<&]/g, '')}</em>` : n === '{' || n === '}' ? `<em>${n}</em>` : `<i class="ic" style="--i:url(/icons/${n}.svg)"></i>`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), FPS = 25;
const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize);

// ---------- the project ----------
const fresh = () => ({
  clips: [['Valley', 0, 150], ['Harbour', 1, 125], ['Night drive', 2, 175], ['Pines', 3, 125], ['Coast', 4, 200]].map(([n, scene, base]) => ({ n, scene, base, trim: 0, speed: 1 })),
  sel: 0, t: 62, in: 0, out: 775, marks: [40, 300, 610], v: {}, tog: { video: true, sound: true, title: true, snap: true, magnet: true },
  hi: [0, 0], mid: [0, 0], lo: [0, 0], title: 'First light', align: 'center', ratio: 0, res: 1, fmt: 0
});
let P = fresh(), hist = [], redo = [], saved = JSON.stringify(P), mems = {};
const len = c => Math.max(5, Math.round((c.base + c.trim) / c.speed));
const total = () => P.clips.reduce((a, c) => a + len(c), 0);
const starts = () => { let s = 0; return P.clips.map(c => { const a = s; s += len(c); return a; }); };
const at = f => { const s = starts(); let i = s.length - 1; while (i > 0 && s[i] > f) i--; return i; };
const tc = f => { f = Math.round(f); const p = n => String(n).padStart(2, '0'); return `${p(f / FPS / 60 | 0)}:${p((f / FPS | 0) % 60)}:${p(f % FPS)}`; };
const seek = f => { P.t = clamp(f, 0, total() - 1); P.sel = at(P.t); };
const snap = () => JSON.stringify({ ...P, t: 0, sel: 0 });
let before = null, hands = 0; // two hands turning at once make one undo step
const begin = () => { if (!hands++) before = JSON.stringify(P); };
const commit = () => { hands = Math.max(0, hands - 1); if (hands) return; if (before && JSON.stringify({ ...JSON.parse(before), t: 0, sel: 0 }) !== snap()) { hist.push(before); if (hist.length > 80) hist.shift(); redo = []; } before = null; };
const tidy = () => { const n = total(); P.t = clamp(P.t, 0, n - 1); P.sel = clamp(P.sel, 0, P.clips.length - 1); P.out = clamp(P.out, 1, n); P.in = clamp(P.in, 0, P.out - 1); };

// ---------- everything a dial or the wheel can turn ----------
const pc = v => `${Math.round(v)}%`, sg = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v)), sel = () => P.clips[P.sel];
const D = {
  vol: ['Volume', 0, 100, 1, 70, pc], bass: ['Bass', -12, 12, .5, 0, v => sg1(v) + ' dB'], treb: ['Treble', -12, 12, .5, 0, v => sg1(v) + ' dB'], pan: ['Balance', -50, 50, 1, 0, v => v ? (v < 0 ? 'L ' : 'R ') + Math.abs(Math.round(v)) : 'Centre'], verb: ['Reverb', 0, 100, 1, 0, pc], mus: ['Music', 0, 100, 1, 40, pc],
  exp: ['Exposure', -2, 2, .05, 0, v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2)], con: ['Contrast', -50, 50, 1, 0, sg], sat: ['Saturation', 0, 200, 2, 100, pc], temp: ['Temperature', -50, 50, 1, 0, sg], tint: ['Tint', -50, 50, 1, 0, sg], hue: ['Hue', -180, 180, 2, 0, v => sg(v) + '°'],
  fade: ['Faded blacks', 0, 60, 1, 0, pc], lh: ['Highlights', -50, 50, 1, 0, sg], lm: ['Midtones', -50, 50, 1, 0, sg], ll: ['Shadows', -50, 50, 1, 0, sg], mix: ['Look strength', 0, 100, 1, 100, pc],
  size: ['Size', 20, 200, 2, 100, pc], space: ['Spacing', -5, 40, 1, 0, sg], wt: ['Weight', 200, 900, 100, 600, v => '' + Math.round(v)], tx: ['Across', -50, 50, 1, 0, sg], ty: ['Down', -50, 50, 1, 0, sg], top: ['Opacity', 0, 100, 1, 100, pc],
  sc: ['Scale', 50, 300, 1, 100, pc], rot: ['Rotate', -45, 45, .5, 0, v => sg1(v) + '°'], op: ['Opacity', 0, 100, 1, 100, pc], mx: ['Pan', -50, 50, 1, 0, sg], my: ['Tilt', -50, 50, 1, 0, sg],
  blur: ['Blur', 0, 40, 1, 0, sg], grain: ['Grain', 0, 100, 1, 0, pc], vig: ['Vignette', 0, 100, 1, 0, pc], glow: ['Glow', 0, 100, 1, 0, pc], bars: ['Bars', 0, 30, .5, 0, pc], fin: ['Fade in', 0, 50, 1, 0, v => (v / FPS).toFixed(1) + ' s'],
  zoom: ['Zoom', 1, 12, .2, 1, v => v.toFixed(1) + '×'], th: ['Track height', 20, 100, 2, 50, pc], bit: ['Bitrate', 2, 80, 1, 20, v => Math.round(v) + ' Mb/s'], fps: ['Frame rate', 0, 3, 1, 1, v => ['24', '25', '30', '60'][Math.round(v)] + ' fps'], q: ['Quality', 10, 100, 1, 80, pc],
  // these reach into the project instead of holding a plain number
  trim: ['Trim', -120, 200, 1, 0, v => sg(v) + ' fr', () => sel().trim, v => { sel().trim = clamp(v, 10 - sel().base, 200); }],
  speed: ['Speed', .25, 4, .05, 1, v => v.toFixed(2) + '×', () => sel().speed, v => { sel().speed = v; }],
  clip: ['Select clip', 0, () => P.clips.length - 1, 1, 0, v => sel().n, () => P.sel, v => seek(starts()[Math.round(v)])],
  mark: ['Select marker', -1, () => P.marks.length - 1, 1, null, v => v < 0 ? 'None' : `${Math.round(v) + 1} of ${P.marks.length}`, () => P.marks.findLastIndex ? P.marks.findLastIndex(m => m <= P.t) : -1, v => { if (v >= 0) seek(P.marks[Math.round(v)]); }],
  frame: ['Move 1 frame', 0, () => total() - 1, 1, null, tc, () => P.t, v => seek(v)],
  pin: ['In point', 0, () => P.out - 1, 1, 0, tc, () => P.in, v => { P.in = Math.round(v); }], pout: ['Out point', () => P.in + 1, total, 1, null, tc, () => P.out, v => { P.out = Math.round(v); }],
  light: ['Brightness', 25, 100, 1, 100, pc, () => dev.light, v => { dev.light = v; device(); }], keys: ['Key light', 25, 100, 1, 92, pc, () => dev.keys, v => { dev.keys = v; device(); }], click: ['Click sound', 0, 100, 1, 50, pc, () => dev.click, v => { dev.click = v; device(); }], sens: ['Dial speed', 25, 200, 5, 100, pc, () => dev.sens, v => { dev.sens = v; device(); }]
};
function sg1(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(1); }
let lastTurn = 1; // which way a live dial last went
const num = x => typeof x === 'function' ? x() : x;
const get = k => { const d = D[k]; return d[6] ? d[6]() : k in P.v ? P.v[k] : d[4]; };
const set = (k, v) => { const d = D[k]; v = clamp(v, num(d[1]), num(d[2])); if (Math.abs(v - Math.round(v / d[3]) * d[3]) < 1e-6) v = +v.toFixed(4); d[7] ? d[7](v) : P.v[k] = v; tidy(); };
const show = k => D[k][5](get(k));
const share = k => { const a = num(D[k][1]), b = num(D[k][2]); return b > a ? (get(k) - a) / (b - a) : 0; };

let dev = { light: 100, keys: 92, click: 50, sens: 100, snd: true }; try { Object.assign(dev, JSON.parse(localStorage.pdConsole || '{}')); } catch {}
function device() { $('#dim').style.opacity = (100 - dev.light) / 130; document.body.style.setProperty('--kl', dev.keys / 100); $('#snd').textContent = dev.snd ? 'Clicks on' : 'Clicks off'; $('#snd').setAttribute('aria-pressed', dev.snd); try { localStorage.pdConsole = JSON.stringify(dev); } catch {} }

// ---------- what the buttons do ----------
let playing = false, loop = false, exporting = -1;
const A = (l, i, f, on) => ({ l, i, f, on });                         // label, icon, action (returns what to say), lit when
const tog = (l, i, k, words) => A(l, i, () => { P.tog[k] = !P.tog[k]; return words[P.tog[k] ? 0 : 1]; }, () => P.tog[k]);
const look = (l, i, v) => A(l, i, () => { applyLook(v); return `Look: ${l}`; }, () => LOOK.every(k => get(k) === (v[k] ?? D[k][4])) && ['hi', 'mid', 'lo'].every(k => '' + P[k] === '' + (v[k] || [0, 0])));
const LOOK = ['exp', 'con', 'sat', 'temp', 'tint', 'hue', 'fade', 'lh', 'lm', 'll'];
function applyLook(v) { for (const k of LOOK) P.v[k] = v[k] ?? D[k][4]; for (const k of ['hi', 'mid', 'lo']) P[k] = [...(v[k] || [0, 0])]; }
const preset = (l, i, k, val) => A(l, i, () => { set(k, val); return `${D[k][0]} ${show(k)}`; }, () => get(k) === val);
const play = (on = !playing) => { playing = on; return on ? 'Playing' : `Stopped at ${tc(P.t)}`; };
const cut = () => { const i = at(P.t), off = Math.round(P.t) - starts()[i], c = P.clips[i], L = len(c); if (off < 5 || L - off < 5) return 'Too close to a cut'; const a = Math.round(off * c.speed), all = c.base + c.trim; P.clips.splice(i, 1, { ...c, base: a, trim: 0, from: c.from || 0 }, { ...c, base: all - a, trim: 0, from: (c.from || 0) + a }); P.sel = i + 1; return `Cut at ${tc(P.t)}`; };
const del = () => { if (P.clips.length < 2) return 'The last clip stays'; const n = sel().n; P.clips.splice(P.sel, 1); tidy(); seek(starts()[P.sel]); return `Deleted ${n}`; };
const edge = d => { const s = [...starts(), total() - 1], t = Math.round(P.t); seek(d > 0 ? s.find(x => x > t) ?? t : s.findLast(x => x < t) ?? 0); return tc(P.t); };
const step = d => { seek(Math.round(P.t) + d); return tc(P.t); };
const swap = d => { const j = P.sel + d; if (!P.clips[j]) return 'No room to move'; const c = P.clips.splice(P.sel, 1)[0]; P.clips.splice(j, 0, c); P.sel = j; P.t = starts()[j]; return `Moved ${c.n}`; };
const insert = () => { const names = ['Valley', 'Harbour', 'Night drive', 'Pines', 'Coast'], s = (sel().scene + 2) % 5; P.clips.splice(P.sel + 1, 0, { n: names[s], scene: s, base: 100, trim: 0, speed: 1 }); seek(starts()[P.sel + 1]); return `Inserted ${names[s]}`; };
const resetGroup = (ks, w) => { ks.forEach(k => set(k, D[k][4])); return w; };
const exportFilm = () => { if (exporting >= 0) { exporting = -1; return 'Export stopped'; } exporting = 0; playing = false; mon(); return 'Exporting'; };
const mon = () => { const i = W().pages.length; goPage(i, true); return 'Monitor'; };

const WS = [
  { n: 'Edit', c: '#d21bf0', dials: [['trim', 'zoom', 'vol', 'clip', 'mark', 'frame'], ['speed', 'op', 'sc', 'mx', 'my', 'rot']], wheel: ['hi', 'jog', ['trim', 'speed', 'zoom', 'vol']], pages: [[
    A('Import', '', insert), A('Match<br>frame', '', () => { seek(starts()[P.sel]); return `Start of ${sel().n}`; }), A('Speed /<br>duration', '', () => { const s = [.5, 1, 2], n = s[(s.indexOf(sel().speed) + 1) % 3]; sel().speed = n; tidy(); return `${sel().n} at ${n}×`; }, () => sel().speed !== 1), A('Export<br>movie', '', () => { goWs(7); return exportFilm(); }),
    A('Insert', 'between-horizontal-start', insert), A('Move earlier', 'arrow-left-to-line', () => swap(-1)), A('Move later', 'arrow-right-to-line', () => swap(1)), A('Duplicate', 'copy', () => { P.clips.splice(P.sel, 0, { ...sel() }); return `Copied ${sel().n}`; }),
    A('Play', 'play', () => play(), () => playing), A('Mark in', '{', () => { P.in = Math.min(Math.round(P.t), P.out - 1); return `In ${tc(P.in)}`; }), A('Mark out', '}', () => { P.out = Math.max(Math.round(P.t), P.in + 1); return `Out ${tc(P.out)}`; }), A('Cut', 'scissors', cut)], [
    A('Loop', 'repeat', () => { loop = !loop; return loop ? 'Looping in to out' : 'Loop off'; }, () => loop), tog('Snapping', 'magnet', 'snap', ['Jog snaps to cuts', 'Snapping off']), tog('Sound', 'volume-2', 'sound', ['Sound on', 'Sound muted']), tog('Title', 'type', 'title', ['Title shown', 'Title hidden']),
    A('Add marker', 'flag', () => { const t = Math.round(P.t); if (!P.marks.includes(t)) P.marks = [...P.marks, t].sort((a, b) => a - b); return `Marker at ${tc(t)}`; }), A('Clear markers', 'flag-off', () => { P.marks = []; return 'Markers cleared'; }), A('Previous cut', 'skip-back', () => edge(-1)), A('Next cut', 'skip-forward', () => edge(1)),
    A('Delete clip', 'trash-2', del), A('Clear in and out', 'square-dashed', () => { P.in = 0; P.out = total(); return 'Whole film selected'; }), A('Fit timeline', 'maximize', () => { set('zoom', 1); return 'Whole film in view'; }), A('Start over', 'rotate-ccw', () => { P = fresh(); return 'Project reset'; })]] },
  { n: 'Colour', c: '#ef5b2f', dials: [['exp', 'con', 'sat', 'temp', 'tint', 'hue'], ['lh', 'lm', 'll', 'fade', 'mix', 'vig']], wheel: ['hi', 'mid', 'lo', ['exp', 'con', 'sat', 'temp']], pages: [[
    look('Natural', 'circle', {}), look('Film', 'film', { con: 12, sat: 86, fade: 14, hi: [-.1, -.07], lo: [.14, -.05] }), look('Golden', 'sun-medium', { temp: 26, sat: 118, exp: .15, hi: [-.12, -.09] }), look('Cold', 'snowflake', { temp: -28, sat: 82, con: 8 }),
    look('Dusk', 'moon', { exp: -.4, temp: -14, tint: 12, lo: [.13, .15], con: 10 }), look('Faded', 'cloud-fog', { fade: 34, sat: 70, con: -10 }), look('Punch', 'zap', { con: 28, sat: 142 }), look('Mono', 'contrast', { sat: 0, con: 20 }),
    A('Before / after', 'columns-2', () => { P.tog.split = !P.tog.split; return P.tog.split ? 'Left half untouched' : 'Full picture'; }, () => P.tog.split), A('Reset wheels', 'disc', () => { P.hi = [0, 0]; P.mid = [0, 0]; P.lo = [0, 0]; return 'Colour wheels centred'; }), A('Reset dials', 'rotate-ccw', () => resetGroup([...LOOK, 'mix', 'vig'], 'Dials reset')), tog('Bypass grade', 'palette', 'gradeOff', ['Grade bypassed', 'Grade on'])]] },
  { n: 'Sound', c: '#1fae6b', dials: [['vol', 'bass', 'treb', 'pan', 'verb', 'mus']], wheel: ['vol', 'jog', ['vol', 'mus', 'bass', 'treb']], pages: [[
    tog('Sound', 'volume-2', 'sound', ['Sound on', 'Sound muted']), preset('Quiet', 'volume', 'vol', 25), preset('Normal', 'volume-1', 'vol', 70), preset('Full', 'volume-2', 'vol', 100),
    A('Voice', 'mic', () => { set('bass', -4); set('treb', 3); return 'Voice: less bass, more clarity'; }, () => get('bass') === -4 && get('treb') === 3), A('Warm', 'flame', () => { set('bass', 5); set('treb', -3); return 'Warm: more bass'; }, () => get('bass') === 5 && get('treb') === -3), A('Flat', 'audio-lines', () => resetGroup(['bass', 'treb'], 'Flat')), preset('Big room', 'warehouse', 'verb', 60),
    preset('Music under', 'music', 'mus', 18), preset('Music up', 'music-2', 'mus', 75), preset('Centre', 'headphones', 'pan', 0), A('Play', 'play', () => play(), () => playing)]] },
  { n: 'Titles', c: '#3b82f6', dials: [['size', 'space', 'wt', 'tx', 'ty', 'top']], wheel: ['size', ['size', 'space', 'tx', 'ty'], 'jog'], pages: [[
    A('Type title', 'keyboard', () => typeTitle()), tog('Show title', 'type', 'title', ['Title shown', 'Title hidden']), tog('Shadow', 'layers', 'shadow', ['Title shadow on', 'Title shadow off']), tog('Capitals', 'case-upper', 'caps', ['All capitals', 'As typed']),
    ...['left', 'center', 'right'].map(a => A({ left: 'Left', center: 'Centre', right: 'Right' }[a], 'align-' + a, () => { P.align = a; return `Aligned ${a === 'center' ? 'centre' : a}`; }, () => P.align === a)), A('Lower third', 'panel-bottom', () => { set('size', 60); set('ty', 34); P.align = 'left'; return 'Lower third'; }),
    preset('Thin', 'minus', 'wt', 200), preset('Bold', 'bold', 'wt', 800), preset('Wide', 'move-horizontal', 'space', 24), A('Reset', 'rotate-ccw', () => { P.align = 'center'; return resetGroup(['size', 'space', 'wt', 'tx', 'ty', 'top'], 'Title reset'); })]] },
  { n: 'Motion', c: '#8b5cf6', dials: [['sc', 'rot', 'op', 'mx', 'my', 'speed']], wheel: ['sc', ['sc', 'rot', 'mx', 'my'], 'jog'], pages: [[
    preset('100%', 'square', 'sc', 100), preset('Punch in', 'zoom-in', 'sc', 130), preset('Close up', 'scan', 'sc', 200), preset('Pull out', 'zoom-out', 'sc', 70),
    tog('Flip across', 'flip-horizontal-2', 'fx', ['Mirrored', 'Not mirrored']), tog('Flip down', 'flip-vertical-2', 'fy', ['Upside down', 'Right way up']), preset('Tilt left', 'rotate-ccw', 'rot', -6), preset('Tilt right', 'rotate-cw', 'rot', 6),
    tog('Slow push', 'move-diagonal', 'push', ['Slow push in', 'Push off']), tog('Handheld', 'hand', 'shake', ['Handheld shake', 'Steady']), preset('Half speed', 'gauge', 'speed', .5), A('Reset', 'undo-2', () => { P.tog.fx = P.tog.fy = P.tog.push = P.tog.shake = false; return resetGroup(['sc', 'rot', 'op', 'mx', 'my', 'speed'], 'Motion reset'); })]] },
  { n: 'Effects', c: '#e0a100', dials: [['blur', 'grain', 'vig', 'glow', 'bars', 'fin']], wheel: ['blur', ['blur', 'grain', 'vig', 'glow'], 'jog'], pages: [[
    preset('Soft', 'droplet', 'blur', 4), preset('Dream', 'sparkles', 'glow', 60), preset('Grit', 'grip', 'grain', 55), preset('Tunnel', 'aperture', 'vig', 80),
    preset('Cinema', 'rectangle-horizontal', 'bars', 12), preset('Fade in', 'sunrise', 'fin', 25), tog('Grid', 'grid-3x3', 'grid', ['Thirds shown', 'Thirds hidden']), tog('Safe area', 'frame', 'safe', ['Safe area shown', 'Safe area hidden']),
    A('Old film', 'film', () => { set('grain', 70); set('vig', 55); set('fade', 20); set('sat', 60); return 'Old film'; }), A('Play', 'play', () => play(), () => playing), A('Previous cut', 'skip-back', () => edge(-1)), A('Clear all', 'eraser', () => resetGroup(['blur', 'grain', 'vig', 'glow', 'bars', 'fin'], 'Effects cleared'))]] },
  { n: 'Console', c: '#64748b', dials: [['light', 'keys', 'click', 'sens', 'zoom', 'th']], wheel: ['light', ['light', 'keys', 'click', 'sens']], pages: [[
    preset('Bright', 'sun', 'light', 100), preset('Dim', 'sun-dim', 'light', 45), preset('Keys bright', 'keyboard', 'keys', 100), preset('Keys low', 'moon', 'keys', 35),
    A('Clicks', 'volume-1', () => { dev.snd = !dev.snd; device(); return dev.snd ? 'Clicks on' : 'Clicks off'; }, () => dev.snd), preset('Fine dials', 'crosshair', 'sens', 50), preset('Normal dials', 'gauge', 'sens', 100), preset('Fast dials', 'fast-forward', 'sens', 180),
    A('Live preview', 'monitor-play', () => { dev.nopeek = !dev.nopeek; device(); return dev.nopeek ? 'Buttons stay while you turn' : 'Picture shows while you turn'; }, () => !dev.nopeek), A('Full screen', 'maximize', () => full()), A('Large tracks', 'rows-3', () => { set('th', 100); return 'Large tracks'; }, () => get('th') === 100), A('Start over', 'rotate-ccw', () => { P = fresh(); return 'Project reset'; })]] },
  { n: 'Export', c: '#dc2f55', dials: [['q', 'bit', 'fps', 'pin', 'pout', 'vol']], wheel: ['q', 'jog', ['q', 'bit', 'pin', 'pout']], pages: [[
    A('Start<br>export', 'share', exportFilm, () => exporting >= 0), ...['1080p', '4K', '720p'].map((r, i) => A(r, 'monitor', () => { P.res = i; return `Size ${r}`; }, () => P.res === i)),
    ...[['Wide', 'rectangle-horizontal', 0], ['Square', 'square', 1], ['Tall', 'rectangle-vertical', 2]].map(([l, i, r]) => A(l, i, () => { P.ratio = r; return `${l} frame`; }, () => P.ratio === r)), A('Whole film', 'film', () => { P.in = 0; P.out = total(); return 'Whole film'; }, () => P.in === 0 && P.out === total()),
    ...['MP4', 'MOV', 'WebM'].map((r, i) => A(r, 'file-video', () => { P.fmt = i; return `Format ${r}`; }, () => P.fmt === i)), A('Check film', 'play', () => { P.t = P.in; mon(); return play(true); })]] }
];
let live = false, LW = []; const sets = () => live ? LW : WS;
let ws = 0, page = 0, dpage = [0, 0], wpage = 0; const W = () => sets()[ws];

// ---------- clicks you hear and feel ----------
let ac = null, noise = null, lastTick = 0;
function wake() { if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); noise = ac.createBuffer(1, 1200, ac.sampleRate); const d = noise.getChannelData(0); for (let i = 0; i < 1200; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / 90); } if (ac.state !== 'running') ac.resume().catch(() => {}); }
function sound(freq, vol, q = 1.2) { if (!dev.snd || !ac || !dev.click) return; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; g.gain.value = vol * dev.click / 50; s.connect(f).connect(g).connect(ac.destination); s.start(); }
// Android can vibrate. iPads have no vibration motor, so there the click sound does this job.
const buzz = n => { if (navigator.vibrate && navigator.userActivation?.hasBeenActive) navigator.vibrate(n); };
const tick = (big) => { const n = performance.now(); if (n - lastTick < 14) return; lastTick = n; sound(big ? 2100 : 3200, .16); buzz(4); };
const thunk = () => { sound(620, .55, .8); sound(2400, .1); buzz(10); }, tap = () => { sound(1500, .22); buzz(8); };

// ---------- drawing the console ----------
const said = (k, n) => D[k].rel ? D[k].words[n > 0 ? 1 : 0] : `${D[k][0]} ${show(k)}`;
const say = s => { if (s) $('#say').textContent = s; };
const dials = []; // {el, side, row, ang}
['dl', 'dr'].forEach((id, side) => { for (let row = 0; row < 3; row++) { const e = el('dial', '<div class="body"><div class="drop"></div><div class="halo"></div><div class="knurl"></div><div class="lit"></div><div class="cap"></div><div class="spin"></div></div>'); e.tabIndex = 0; e.setAttribute('role', 'slider'); $('#' + id).append(e); const d = { e, side, row, ang: 0 }; dials.push(d); bindDial(d); } });
// phones get the pocket version: two dials, twelve tiles, four round buttons. Each dial's label swipes through every control
let lite = Math.min(innerWidth, innerHeight) < 600; document.body.classList.toggle('lite', lite);
const sides = () => W().dials.length * (lite ? 3 : 1);
const keyOf = d => { if (lite) { const i = dpage[d.side] % sides(); return W().dials[Math.floor(i / 3)][d.side * 3 + i % 3]; } const p = W().dials[dpage[d.side] % W().dials.length]; return p[d.side * 3 + d.row]; };

const strips = [...document.querySelectorAll('.strip')];
function drawStrips(flip) { strips.forEach((s, side) => { const n = sides(); s.innerHTML = (lite ? [0] : [0, 1, 2]).map(r => `<div class="v"><span></span><b></b><div class="bar"><i></i></div></div>`).join('') + (n > 1 ? `<div class="pg">${Array.from({ length: n }, (_, i) => `<i class="${i === dpage[side] % n ? 'on' : ''}"></i>`).join('')}</div>` : ''); if (flip === side || flip === true) { s.classList.remove('flip'); void s.offsetWidth; s.classList.add('flip'); } }); values(); }
function values() {
  for (const d of dials) { if (lite && d.row) continue;
    const k = keyOf(d), v = strips[d.side].children[d.row], a = num(D[k][1]), sh = share(k); if (!v) continue;
    const [n, b, bar] = v.children; if (n.textContent !== D[k][0]) n.textContent = D[k][0]; const t = show(k); if (b.textContent !== t) { b.textContent = t; b.style.fontSize = t.length > 8 ? '1.45rem' : ''; }
    const z = a < 0 && k !== 'mark' ? -a / (num(D[k][2]) - a) : 0, i = bar.firstChild; i.style.left = Math.min(z, sh) * 100 + '%'; i.style.width = Math.max(Math.abs(sh - z) * 100, a < 0 ? 4 : 0) + '%';
    bar.style.visibility = D[k].rel ? 'hidden' : ''; d.e.style.setProperty('--p', sh); d.e.style.setProperty('--n', sh > 0 ? Math.max(1, Math.round(sh * 7)) : 0); d.e.classList.toggle('abs', !D[k].rel); d.e.setAttribute('aria-label', D[k][0]); d.e.setAttribute('aria-valuetext', t); d.e.setAttribute('aria-valuemin', a); d.e.setAttribute('aria-valuemax', num(D[k][2])); d.e.setAttribute('aria-valuenow', +get(k).toFixed(2));
  }
}
function drawPages() {
  const tr = $('#track'); tr.innerHTML = '';
  for (const p of W().pages) { const g = el('page'); for (const a of p) { const b = el('t' + (a.f ? '' : ' off') + (a.i ? '' : ' txt'), (a.i ? ic(a.i) : '') + `<span>${a.l}</span>`, 'button'); b.a = a; if (!a.f) b.disabled = true; if (a.c) b.style.setProperty('--ac', a.c); g.append(b); } tr.append(g); }
  const m = el('page mon', live ? '<img id="pcs" alt="Your PC screen" draggable="false"><p id="pcm">Getting your screen…</p>' : '<canvas aria-label="Monitor"></canvas>'); tr.append(m);
  $('#dots').innerHTML = tr.innerHTML && [...tr.children].map(() => '<i></i>').join(''); goPage(page, false); lit();
}
function lit() { for (const b of document.querySelectorAll('#track .t')) b.classList.toggle('sel', !!(b.a.on && b.a.on())); }
function goPage(i, move) { const n = W().pages.length; page = clamp(i, 0, n); const t = $('#track'); t.classList.toggle('go', !!move); t.style.transform = `translateX(${-page * 100}%)`; [...$('#dots').children].forEach((d, j) => d.classList.toggle('on', j === page)); [...t.children].forEach((g, j) => g.inert = j !== page); if (page === n) hidePeek(); dirty = true; }
function goWs(i) { if (!sets()[i]) return `${i + 1} is free: add a page in Phone Deck`; ws = i; page = 0; dpage = [0, 0]; wpage = 0; quad = 0; document.body.style.setProperty('--ac', W().c); $('#wsName').textContent = W().n; drawPages(); drawStrips(true); drawWheel(); rounds.forEach((r, j) => { const me = lite ? j === i % 4 : j === i; r.classList.toggle('sel', me); r.firstChild.textContent = lite && me ? i + 1 : j + 1; }); hidePeek(); if (live) levels(); return `${W().n} controls`; }

// ---------- round buttons, with the Fn layer printed under them ----------
let fn = false, fnLock = false, held = {}; const rounds = [];
const FN = [['Tab', 'Tab', () => { goPage(page >= W().pages.length ? 0 : page + 1, true); }], [ic('arrow-big-up'), 'Shift', 'fine'], ['Ctrl', 'Ctrl', 'coarse'], ['Alt', 'Alt', 'alt'], [ic('command'), 'Command', 'cmd'], [ic('space'), 'Space', () => play()], [ic('trash-2'), 'Delete', () => edit(del)], [ic('delete'), 'Backspace', () => edit(() => step(-1) && del())]];
for (let i = 0; i < 8; i++) { const b = el('rb', `<span class="c">${i + 1}</span><span class="l">${FN[i][0]}</span>`, 'button'); b.setAttribute('aria-label', `${WS[i].n}, with Fn: ${FN[i][1]}`); $(i < 4 ? '#r1' : '#r2').append(b); rounds.push(b);
  press(b, long => { if (long) return say(goWs(i + 4)); if (!fn) return say(goWs(i)); if (live) { say(LIVEFN[i]()); drawHeld(); return fnUsed(); } const f = FN[i][2]; if (typeof f === 'function') say(f()); else { held[f] = !held[f]; if (held[f] && f === 'fine') held.coarse = false; if (held[f] && f === 'coarse') held.fine = false; say({ fine: held.fine ? 'Fine: dials turn 10× slower' : 'Fine off', coarse: held.coarse ? 'Big steps: dials turn 5× faster' : 'Big steps off', alt: held.alt ? 'Alt held (for your PC, no effect in the demo)' : 'Alt released', cmd: held.cmd ? 'Command held (for your PC, no effect in the demo)' : 'Command released' }[f]); drawHeld(); } fnUsed(); }, { get long() { return lite; } }); }
function drawHeld() { rounds.forEach((r, j) => r.classList.toggle('held', !!held[FN[j][2]])); }

// ---------- square keys ----------
const edit = f => { begin(); const s = f(); commit(); return s; };
const undo = () => { if (!hist.length) return 'Nothing to undo'; redo.push(JSON.stringify(P)); P = JSON.parse(hist.pop()); return 'Undone'; }, again = () => { if (!redo.length) return 'Nothing to redo'; hist.push(JSON.stringify(P)); P = JSON.parse(redo.pop()); return 'Redone'; };
const memo = (l, long) => { if (live) return appKey(l, long); if (long) { mems[l] = { ...Object.fromEntries(LOOK.map(k => [k, get(k)])), hi: P.hi, mid: P.mid, lo: P.lo }; return `Look stored in ${l}`; } if (!mems[l]) return `${l} is empty: hold it to store a look`; return edit(() => { applyLook(mems[l]); return `Look ${l}`; }); };
const M = (h, has) => `<span class="main${has ? ' has' : ''}">${h}</span>`, L = l => `<span class="alt">${l}</span>`;
const K = { kl: [['<span class="main teal">' + ic('circle') + '</span>', 'Home', () => { goWs(0); return 'Home'; }], [M('Undo'), 'Undo, with Fn: Redo', () => live ? tapKey(fn ? 'ctrl+y' : 'ctrl+z', fn ? 'Redo' : 'Undo') : fn ? again() : undo()], [M(ic('keyboard')), 'Type', () => live ? typePc() : typeTitle()], [M(ic('corner-down-left')), 'Enter', () => { if (live) return tapKey('enter', 'Enter'); if (playing) return play(false); P.t = P.in; return play(true); }], [M('Save'), 'Save', () => { if (live) return tapKey('ctrl+s', 'Save'); saved = snap(); return 'Saved'; }], ['fn']],
  kr: [[M(ic('triangle'), 1) + L('A'), 'Up (demo: previous cut), with Fn: A', () => live ? tapKey('up', 'Up') : edge(-1), 'A'], [M(`<i class="ic" style="--i:url(/icons/triangle.svg);transform:rotate(180deg)"></i>`, 1) + L('B'), 'Down (demo: next cut), with Fn: B', () => live ? tapKey('down', 'Down') : edge(1), 'B'], ['fn'], [M(`<i class="ic" style="--i:url(/icons/triangle.svg);transform:rotate(-90deg)"></i>`, 1) + L('C'), 'Left (demo: one frame back), with Fn: C', () => live ? tapKey('left', 'Left') : step(-1), 'C'], [M(`<i class="ic" style="--i:url(/icons/triangle.svg);transform:rotate(90deg)"></i>`, 1) + L('D'), 'Right (demo: one frame on), with Fn: D', () => live ? tapKey('right', 'Right') : step(1), 'D'], [L('E'), 'E: opens an app (demo: stored look)', null, 'E']] };
const fnKeys = [];
for (const side in K) for (const [h, name, f, mem] of K[side]) {
  if (h === 'fn') { const b = el('k fnk', M('Fn') + ic('lock'), 'button'); b.setAttribute('aria-label', 'Fn: second layer. Press both to lock'); fnKeys.push(b); $('#' + side).append(b); bindFn(b); continue; }
  const b = el('k', h, 'button'); b.setAttribute('aria-label', name); $('#' + side).append(b);
  const repeats = { valueOf: () => mem && f && (live || mem > 'B') ? 1 : 0 };
  press(b, long => { if (mem && (fn || !f)) { say(memo(mem, long)); fnUsed(); } else { say(f()); if (fn) fnUsed(); } render(); if (mem && f && !live) peek(); }, { long: !!mem, repeat: () => +repeats && !fn });
}
// Fn: hold it, or tap it for the next press only; both together lock the layer (red) until you press one again
const fnDown = new Set(); let fnUsedNow = false;
function setFn(on, lock = false) { fn = on; fnLock = lock; document.body.classList.toggle('fn', on); document.body.classList.toggle('fnlock', lock); fnKeys.forEach(b => b.classList.toggle('sel', on && !lock)); }
function fnUsed() { fnUsedNow = true; if (fn && !fnLock && !fnDown.size) setFn(false); }
function bindFn(b) {
  let was, t0; b.addEventListener('pointerdown', e => { wake(); thunk(); b.setPointerCapture(e.pointerId); b.classList.add('down'); was = fn; t0 = performance.now(); fnUsedNow = false; fnDown.add(b); if (fnDown.size === 2) { setFn(true, true); fnUsedNow = true; say('Second layer locked'); } else setFn(true, fnLock); });
  const up = () => { if (!fnDown.delete(b)) return; b.classList.remove('down'); if (fnLock) { if (!fnUsedNow && !fnDown.size) { setFn(false); say('Second layer off'); } return; } if (was || fnUsedNow || performance.now() - t0 > 450) setFn(false); else say('Second layer for the next press'); };
  b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('click', e => { if (e.detail === 0 && !e.pointerType) setFn(!fn); });
}
function press(b, f, o = {}) {
  let id = null, tm = 0, rep = 0, done = false;
  const end = () => { clearTimeout(tm); clearInterval(rep); id = null; b.classList.remove('down'); };
  b.addEventListener('pointerdown', e => { if (id !== null) return; id = e.pointerId; done = false; wake(); thunk(); b.classList.add('down'); b.setPointerCapture(id);
    if (o.repeat && o.repeat()) { f(false); done = true; tm = setTimeout(() => { rep = setInterval(() => { f(false); tick(); }, 60); }, 380); } else if (o.long) tm = setTimeout(() => { if (!fn && b.querySelector('.main')) return; done = true; tap(); f(true); }, 650); });
  b.addEventListener('pointerup', e => { if (e.pointerId !== id) return; const r = b.getBoundingClientRect(), m = 20, ok = e.clientX > r.left - m && e.clientX < r.right + m && e.clientY > r.top - m && e.clientY < r.bottom + m; end(); if (ok && !done) f(false); render(); });
  b.addEventListener('pointercancel', end); b.addEventListener('click', e => { if (e.detail === 0 && !e.pointerType) { f(false); render(); } });
}

// ---------- dials ----------
// Start on the rim and it turns with your finger, more finely the further out you go. Start on the cap and drag up or right.
function turnBy(k, n) { lastTurn = n; if (D[k].rel) return D[k].rel(n); const st = D[k][3] * n * (live ? 1 : held.fine ? .1 : held.coarse ? 5 : 1), whole = k === 'clip' || k === 'mark' || k === 'frame' || k === 'pin' || k === 'pout' || k === 'fps' || k === 'trim' || k === 'wt'; const v = get(k); set(k, whole ? v + Math.sign(n) * Math.max(D[k][3], Math.round(Math.abs(st) / D[k][3]) * D[k][3]) : v + st); }
function bindDial(d) {
  const e = d.e; let id = null, mode, cx, cy, a0, y0, x0, moved, acc, tL, k, off = 0;
  const spin = deg => { d.ang += deg; e.querySelector('.knurl').style.transform = e.querySelector('.spin').style.transform = `rotate(${d.ang}deg)`; };
  const feed = deg => { spin(deg); const now = performance.now(), sp = Math.abs(deg) / Math.max(4, now - tL); tL = now; acc += deg * dev.sens / 100; const per = D[k].det || 10, n = Math.trunc(acc / per); if (n) { acc -= n * per; const f = D[k].det || k === 'clip' || k === 'mark' || k === 'fps' ? 1 : 1 + clamp((sp - .35) * 3, 0, 5); turnBy(k, n * f); tick(); say(said(k, n)); render(); peek(k); } };
  const on = v => { clearTimeout(off); if (v) { e.classList.add('on'); strips[d.side].children[d.row].classList.add('on'); } else off = setTimeout(() => { e.classList.remove('on'); strips[d.side].children[d.row]?.classList.remove('on'); }, 500); };
  e.addEventListener('pointerdown', ev => { if (id !== null) return; ev.preventDefault(); wake(); id = ev.pointerId; e.setPointerCapture(id); const r = e.querySelector('.body').getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; x0 = ev.clientX; y0 = ev.clientY; mode = Math.hypot(x0 - cx, y0 - cy) > r.width * .3 ? 'rim' : 'line'; a0 = Math.atan2(y0 - cy, x0 - cx); moved = 0; acc = 0; tL = performance.now(); k = keyOf(d); begin(); on(true); e.classList.add('down'); });
  e.addEventListener('pointermove', ev => { if (ev.pointerId !== id) return; const dx = ev.clientX - x0, dy = ev.clientY - y0; if (moved < 6) { moved = Math.max(moved, Math.hypot(dx, dy)); if (moved < 6) return; e.classList.remove('down'); a0 = Math.atan2(ev.clientY - cy, ev.clientX - cx); x0 = ev.clientX; y0 = ev.clientY; return; }
    if (mode === 'rim') { const a = Math.atan2(ev.clientY - cy, ev.clientX - cx); let g = (a - a0) * 180 / Math.PI; g = g > 180 ? g - 360 : g < -180 ? g + 360 : g; a0 = a; feed(g); } else { feed((dx - dy) / rem() * 14); x0 = ev.clientX; y0 = ev.clientY; } });
  const up = ev => { if (ev.pointerId !== id) return; id = null; e.classList.remove('down'); on(false); if (moved < 6 && ev.type === 'pointerup') resetDial(k); commit(); render(); };
  e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up);
  e.addEventListener('wheel', ev => { ev.preventDefault(); k = keyOf(d); begin(); acc = acc || 0; tL = tL || 0; on(true); feed(-Math.sign(ev.deltaY) * (D[k].det || 10)); on(false); commit(); }, { passive: false });
  e.addEventListener('keydown', ev => { const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[ev.key]; k = keyOf(d); if (n) { ev.preventDefault(); begin(); turnBy(k, n); spin(n * 10); commit(); say(said(k, n)); render(); } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); begin(); resetDial(k); commit(); render(); } });
}
function resetDial(k) { thunk(); if (D[k].tap) return say(D[k].tap()); if (k === 'frame' || k === 'clip') return say(play()); if (k === 'mark') { const t = Math.round(P.t); if (P.marks.includes(t)) { P.marks = P.marks.filter(m => m !== t); return say('Marker removed'); } P.marks = [...P.marks, t].sort((a, b) => a - b); return say(`Marker at ${tc(t)}`); } if (k === 'pout') P.out = total(); else set(k, D[k][4]); say(`${D[k][0]} back to ${show(k)}`); peek(k); }

// ---------- the touch screen ----------
{ const box = $('#pages'); let id = null, x0, y0, b, drag, t0, w;
  const drop = () => { b && b.classList.remove('down'); b = null; };
  box.addEventListener('pointerdown', e => { if (id !== null) return; wake(); hidePeek(); id = e.pointerId; x0 = e.clientX; y0 = e.clientY; t0 = performance.now(); drag = false; w = box.clientWidth; b = e.target.closest('.t:not(.off)'); if (b) { b.classList.add('down'); tap(); } box.setPointerCapture(id); });
  box.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const dx = e.clientX - x0; if (!drag && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(e.clientY - y0)) { drag = true; drop(); $('#track').classList.remove('go'); } if (drag) { const last = W().pages.length, edge = (page === 0 && dx > 0) || (page === last && dx < 0); $('#track').style.transform = `translateX(calc(${-page * 100}% + ${edge ? dx * .25 : dx}px))`; dirty = true; } else if (b && Math.abs(e.clientY - y0) > 40) drop(); });
  const up = e => { if (e.pointerId !== id) return; id = null; if (drag) { const dx = e.clientX - x0, v = dx / (performance.now() - t0); goPage(page - (Math.abs(dx) > w * .3 || Math.abs(v) > .35 ? Math.sign(dx) : 0), true); } else if (live && page === W().pages.length && e.type === 'pointerup' && Math.hypot(e.clientX - x0, e.clientY - y0) < 12) clickPc(e, performance.now() - t0 > 500); else if (b && e.type === 'pointerup') { const a = b.a; drop(); say(edit(a.f)); render(); } drop(); };
  box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  box.addEventListener('click', e => { const t = e.target.closest('.t'); if (t && e.detail === 0 && !e.pointerType) { say(edit(t.a.f)); render(); } });
  box.addEventListener('wheel', e => { if (Math.abs(e.deltaX) > 30 && performance.now() - (box.w || 0) > 400) { box.w = performance.now(); goPage(page + Math.sign(e.deltaX), true); } }, { passive: true });
}
strips.forEach((s, side) => { let id = null, x, y; s.addEventListener('pointerdown', e => { wake(); id = e.pointerId; x = e.clientX; y = e.clientY; s.setPointerCapture(id); }); s.addEventListener('pointerup', e => { if (e.pointerId !== id) return; id = null; const dx = e.clientX - x, dy = e.clientY - y, m = Math.abs(dx) > Math.abs(dy) ? dx : dy; if (Math.abs(m) < 16) return; const n = sides(); if (n < 2) return say('One set of dials here'); dpage[side] = (dpage[side] + (m < 0 ? 1 : n - 1)) % n; s.style.setProperty('--dy', m < 0 ? '2rem' : '-2rem'); tap(); drawStrips(side); say('Dials changed'); }); });

// ---------- the wheel ----------
let wang = 0, quad = 0, coast = 0; const wh = $('#wheel'), CW = { hi: ['Highlights', 'lh'], mid: ['Midtones', 'lm'], lo: ['Shadows', 'll'] };
const mode = () => W().wheel[wpage];
function drawWheel() { const m = mode(), q = Array.isArray(m); $('#scr').classList.toggle('isquad', q); $('#quad').hidden = !q; $('#ring').hidden = $('#mid').hidden = q; $('#puck').hidden = !CW[m]; $('#ring').className = CW[m] ? 'hue' : m === 'jog' || D[m]?.rel ? 'ticks' : 'arc'; $('#mid').className = CW[m] ? 'color' : m === 'jog' ? 'jog' : '';
  $('#quad').innerHTML = q ? m.map((k, i) => `<div class="q${i === quad ? ' sel' : ''}"><span>${D[k][0]}</span><b></b></div>`).join('') : ''; $('#wd').innerHTML = W().wheel.map((_, i) => `<i class="${i === wpage ? 'on' : ''}"></i>`).join(''); wheelVals(); }
function wheelVals() { const m = mode(), r = $('#ring'), put = (a, b, c) => { $('#wn').textContent = a; $('#wv').textContent = b; $('#wh').textContent = c; }; wh.setAttribute('aria-valuetext', CW[m] ? CW[m][0] : m === 'jog' ? tc(P.t) : '');
  if (Array.isArray(m)) return m.forEach((k, i) => { $('#quad').children[i].lastChild.textContent = show(k); }); r.style.transform = m === 'jog' || D[m]?.rel ? `rotate(${wang}deg)` : '';
  if (CW[m]) { put(CW[m][0], 'Level ' + show(CW[m][1]), ''); const R = $('#scr').clientWidth * .38; $('#puck').style.transform = `translate(${P[m][0] * R}px, ${P[m][1] * R}px)`; } else if (m === 'jog') put(sel().n, tc(P.t), playing ? 'Playing' : 'Jog'); else { put(D[m][0], show(m), ''); r.style.setProperty('--p', share(m)); } }
function goWheel(d) { const n = W().wheel.length; wpage = (wpage + d + n) % n; quad = 0; tap(); drawWheel(); const m = mode(); say('Wheel: ' + (CW[m] ? CW[m][0] : m === 'jog' ? 'Jog' : Array.isArray(m) ? 'four controls' : D[m][0])); }
$('#wp').innerHTML = ic('chevron-left'); $('#wx').innerHTML = ic('chevron-right');
for (const [i, d] of [['#wp', -1], ['#wx', 1]]) { $(i).addEventListener('pointerdown', e => { e.stopPropagation(); wake(); }); $(i).addEventListener('click', () => goWheel(d)); }
let wacc = 0, wl = 0;
function wheelTurn(deg) { wang += deg; $('#rim').style.transform = `rotate(${wang}deg)`; const m = mode(), j = m === 'jog', wk = CW[m] ? CW[m][1] : Array.isArray(m) ? m[quad] : m, per = j ? 3.6 : D[wk]?.wdet || D[wk]?.det || 6, now = performance.now(), sp = Math.abs(deg) / Math.max(4, now - wl); wl = now; wacc += deg; const n = Math.trunc(wacc / per); if (!n) { if (j || D[m]?.rel) $('#ring').style.transform = `rotate(${wang}deg)`; return; } wacc -= n * per;
  if (j) { playing = false; const was = P.t; turnBy('frame', n * (1 + clamp((sp - .5) * 2, 0, 6))); if (P.tog.snap && sp > .25) { const c = starts().find(s => s > Math.min(was, P.t) && s < Math.max(was, P.t)); if (c !== undefined && Math.abs(P.t - c) < 6) P.t = c; } } else turnBy(CW[m] ? CW[m][1] : Array.isArray(m) ? m[quad] : m, n * (D[wk].det ? 1 : 1 + clamp((sp - .4) * 2, 0, 3)));
  const k = CW[m] ? CW[m][1] : Array.isArray(m) ? m[quad] : m; say(j ? tc(P.t) : said(k, n)); tick(true); render(); peek(k); }
{ let id = null, on, cx, cy, a0, x0, y0, m, p0, moved, R, v = 0, lt = 0, last = 0;
  const near = e => { const r = wh.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; R = r.width / 2; return Math.hypot(e.clientX - cx, e.clientY - cy); };
  wh.addEventListener('pointerdown', e => { const r = near(e); if (id !== null || r > R * 1.06) return; e.preventDefault(); wake(); coast = 0; v = 0; id = e.pointerId; wh.setPointerCapture(id); on = r < R * .66 ? 'scr' : 'rim'; x0 = e.clientX; y0 = e.clientY; a0 = Math.atan2(y0 - cy, x0 - cx); m = mode(); p0 = CW[m] ? [...P[m]] : null; moved = 0; wacc = 0; lt = wl = performance.now(); begin(); });
  wh.addEventListener('pointermove', e => { if (e.pointerId !== id) return; const dx = e.clientX - x0, dy = e.clientY - y0; moved = Math.max(moved, Math.hypot(dx, dy));
    if (on === 'rim') { const a = Math.atan2(e.clientY - cy, e.clientX - cx); let g = (a - a0) * 180 / Math.PI; g = g > 180 ? g - 360 : g < -180 ? g + 360 : g; a0 = a; const n = performance.now(); v = v * .6 + g / Math.max(4, n - lt) * .4; lt = n; wheelTurn(g); }
    else if (p0 && moved > 5) { const r = $('#scr').clientWidth * .38, f = held.fine ? .15 : .6; let x = p0[0] + dx / r * f, y = p0[1] + dy / r * f; const h = Math.hypot(x, y); if (h > 1) { x /= h; y /= h; } P[m] = [x, y]; say(`${CW[m][0]} colour ${Math.round(Math.min(1, h) * 100)}%`); render(); peek(); } });
  const up = e => { if (e.pointerId !== id) return; id = null; commit(); if (e.type !== 'pointerup') return; const dx = e.clientX - x0, n = performance.now();
    if (on === 'rim') { if ((mode() === 'jog' || mode() === 'L:scroll') && n - lt < 60 && Math.abs(v) > .25) coast = clamp(v, -1.6, 1.6); return; }
    if (moved < 8) { if (Array.isArray(m)) { quad = (e.clientX > cx ? 1 : 0) + (e.clientY > cy ? 2 : 0); tap(); drawWheel(); say(`Wheel turns ${D[m[quad]][0]}`); } else if (n - last < 350) { begin(); if (CW[m]) { P[m] = [0, 0]; set(CW[m][1], 0); } else if (D[m]?.tap) say(D[m].tap()); else if (m !== 'jog') set(m, D[m][4]); commit(); thunk(); if (!D[m]?.tap) say('Reset'); last = 0; } else { last = n; if (m === 'jog') { say(play()); tap(); } } render(); } else if (!p0 && Math.abs(dx) > 30) goWheel(dx < 0 ? 1 : -1); };
  wh.addEventListener('pointerup', up); wh.addEventListener('pointercancel', up);
  wh.addEventListener('wheel', e => { e.preventDefault(); begin(); wheelTurn(-Math.sign(e.deltaY) * 6); commit(); }, { passive: false });
  wh.addEventListener('keydown', e => { const n = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1 }[e.key]; if (n && e.target === wh) { e.preventDefault(); begin(); wacc = 0; wheelTurn(n * 6); commit(); } });
}

// ---------- the monitor: your hand covers the lower half, so the picture comes up while you turn ----------
let pk = 0, dirty = true; const pe = $('#peek');
function peek(k) { dirty = true; if (live || page === W().pages.length || dev.nopeek || ['light', 'keys', 'click', 'sens'].includes(k)) return; pe.classList.add('on'); clearTimeout(pk); pk = setTimeout(hidePeek, 1100); }
function hidePeek() { clearTimeout(pk); pe.classList.remove('on'); }
const R1 = n => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); }, wob = (x, s) => Math.sin(x * 1.7 + s) * .5 + Math.sin(x * 3.9 + s * 2.3) * .28 + Math.sin(x * 9.1 + s * 4.1) * .1;
const sky = (g, w, h, cs) => { const G = g.createLinearGradient(0, 0, 0, h); cs.forEach((c, i) => G.addColorStop(i / (cs.length - 1), c)); g.fillStyle = G; g.fillRect(0, 0, w, h); };
const ridge = (g, w, h, y, amp, s, x, col, f = 1) => { g.fillStyle = col; g.beginPath(); g.moveTo(0, h); for (let i = 0; i <= 80; i++) g.lineTo(w * i / 80, h * (y - amp * wob(i / 80 * 4 * f + x, s))); g.lineTo(w, h); g.fill(); };
const orb = (g, x, y, r, c, a) => { const G = g.createRadialGradient(x, y, 0, x, y, r); G.addColorStop(0, c); G.addColorStop(1, 'transparent'); g.globalAlpha = a; g.fillStyle = G; g.fillRect(x - r, y - r, r * 2, r * 2); g.globalAlpha = 1; };
const scenes = [
  (g, w, h, t) => { sky(g, w, h, ['#35507e', '#c98d7e', '#f8cf97']); const y = h * (.6 - t * .0009); orb(g, w * .62, y, h * .8, '#ffe2a6', .9); g.fillStyle = '#fff3cf'; g.beginPath(); g.arc(w * .62, y, h * .055, 0, 7); g.fill(); ridge(g, w, h, .58, .1, 1, t * .001, '#8d7587'); ridge(g, w, h, .68, .11, 4, t * .002, '#5d5870'); ridge(g, w, h, .8, .1, 7, t * .004, '#363c50'); ridge(g, w, h, .93, .08, 9, t * .008, '#1a2130'); },
  (g, w, h, t) => { sky(g, w, h, ['#7fb0cf', '#dbe9ec']); g.fillStyle = '#2f6d86'; g.fillRect(0, h * .55, w, h); for (let i = 0; i < 60; i++) { g.fillStyle = i % 3 ? '#4d8ea5' : '#a9d3da'; const y = R1(i), z = .56 + y * y * .44; g.fillRect(((R1(i + 9) * 1.2 + t * .0006 * (1 + y * 3)) % 1.2 - .1) * w, z * h, w * (.03 + y * .1), h * .004 * (1 + y * 2)); } ridge(g, w, h * .56, 1, .1, 3, 0, '#6e8f9c'); g.fillStyle = '#2f6d86'; g.fillRect(0, h * .56, w, h * .015); const x = w * (.25 + t * .0016), b = h * (.66 + Math.sin(t * .07) * .006); g.fillStyle = '#c2412d'; g.beginPath(); g.moveTo(x - w * .1, b); g.lineTo(x + w * .11, b); g.lineTo(x + w * .08, b + h * .08); g.lineTo(x - w * .07, b + h * .08); g.fill(); g.fillStyle = '#f7f1e2'; g.beginPath(); g.moveTo(x, b - h * .02); g.lineTo(x, b - h * .42); g.lineTo(x + w * .09, b - h * .02); g.fill(); g.fillStyle = '#e4d8be'; g.beginPath(); g.moveTo(x - w * .008, b - h * .02); g.lineTo(x - w * .008, b - h * .34); g.lineTo(x - w * .07, b - h * .02); g.fill(); },
  (g, w, h, t) => { sky(g, w, h, ['#0a0d1f', '#1c1d3f', '#50315a']); for (let i = 0; i < 26; i++) { const x = ((R1(i) * 1.3 - t * .0012 * (1 + i % 3)) % 1.3 + 1.3) % 1.3 - .15, H = .2 + R1(i + 5) * .35; g.fillStyle = ['#11142a', '#191b36', '#0c0f20'][i % 3]; g.fillRect(x * w, h * (.7 - H), w * .09, h * H); for (let k = 0; k < 18; k++) if (R1(i * 31 + k) > .5) { g.fillStyle = R1(i + k) > .4 ? '#ffd27d' : '#8fc7ff'; g.fillRect((x + .012 + k % 3 * .025) * w, h * (.72 - H + (k / 3 | 0) * .07), w * .012, h * .024); } } g.fillStyle = '#0a0b14'; g.fillRect(0, h * .7, w, h); for (let i = 0; i < 12; i++) { const p = ((i / 12 + t * .009) % 1) ** 2.4; g.fillStyle = '#e9e2c8'; g.fillRect(w * .5 - w * .008 * p, h * (.7 + p * .3), w * .016 * p + 1, h * .06 * p); orb(g, w * (.5 + (i % 2 ? .5 : -.42) * p), h * (.7 + p * .12), h * .16 * p + 1, i % 2 ? '#ff4a3a' : '#fff0c0', .9); } },
  (g, w, h, t) => { sky(g, w, h, ['#a9c0b2', '#e4e6cf']); orb(g, w * .3, h * .2, h * .9, '#fffbe0', .8); for (let L = 0; L < 4; L++) { g.fillStyle = ['#8ba995', '#5d8370', '#335a4b', '#143329'][L]; for (let i = 0; i < 13; i++) { const s = .35 + L * .17, x = ((i / 12 + R1(i + L * 20) * .06 - t * .0003 * (L + 1)) % 1.15 + 1.15) % 1.15 - .07, y = .8 + L * .08, H = s * (.8 + R1(i * 3 + L) * .5), q = w * .03 * (1 + L * .55); g.beginPath(); for (let k = 0; k < 4; k++) { const a = y - H + k * H * .2; g.moveTo(x * w, a * h); g.lineTo(x * w + q * (.5 + k * .28), (a + H * .34) * h); g.lineTo(x * w - q * (.5 + k * .28), (a + H * .34) * h); } g.fill(); } g.fillRect(0, h * (.78 + L * .075), w, h); } },
  (g, w, h, t) => { sky(g, w, h, ['#f2b98d', '#f7dcc0', '#dfe5dc']); g.fillStyle = '#4f97a1'; g.fillRect(0, h * .5, w, h); orb(g, w * .8, h * .42, h * .5, '#fff', .55); g.fillStyle = '#6a5a62'; g.beginPath(); g.moveTo(0, h * .2); g.lineTo(w * .2, h * .24); g.lineTo(w * .3, h * .4); g.lineTo(w * .42, h * .53); g.lineTo(0, h * .7); g.fill(); g.fillStyle = '#494150'; g.beginPath(); g.moveTo(0, h * .32); g.lineTo(w * .13, h * .38); g.lineTo(w * .24, h * .6); g.lineTo(0, h * .8); g.fill(); for (let i = 0; i < 4; i++) { const y = .66 + i * .06 + Math.sin(t * .05 - i) * .018; ridge(g, w, h, y, .018, i * 3, t * .006, ['#cfe7e4', '#f3f7f1', '#e8d2ae', '#dabd92'][i], 1.3); } }
];
const off = document.createElement('canvas'), nz = document.createElement('canvas'); nz.width = nz.height = 160; { const g = nz.getContext('2d'), d = g.createImageData(160, 160); for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = Math.random() * 255; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); }
// the wheel's ring: blue at the right, going round to violet at the bottom, red at the left, green at the top
const wheelHue = ([x, y]) => { const S = [200, 232, 275, 312, 360, 396, 414, 456, 516, 540, 560], a = ((Math.atan2(y, x) / Math.PI / 2 + 1) % 1) * 10, i = a | 0; return (S[i] + (S[i + 1] - S[i]) * (a - i)) % 360; };
function grade(px, m) { // one pass over the pixels: Safari has no canvas filters, and this keeps it exact
  const g = k => get(k) * m, ex = 2 ** (g('exp') * .7), c = 1 + g('con') / 70, sa = 1 + (get('sat') / 100 - 1) * m, te = g('temp') * .9, ti = g('tint') * .7, f = g('fade') * 1.3, H = g('lh') * 1.5, M = g('lm') * 1.5, S = g('ll') * 1.5, hu = g('hue') * Math.PI / 180, co = Math.cos(hu), si = Math.sin(hu);
  const T = ['lo', 'mid', 'hi'].map(k => { const a = Math.hypot(...P[k]) * 190 * m, h = wheelHue(P[k]) / 60, x = 1 - Math.abs(h % 2 - 1), r = [[1, x, 0], [x, 1, 0], [0, 1, x], [0, x, 1], [x, 0, 1], [1, 0, x]][h | 0] || [1, 0, 0], y = r[0] * .3 + r[1] * .59 + r[2] * .11; return r.map(v => (v - y) * a); });
  const d = px.data; for (let i = 0; i < d.length; i += 4) { let r = d[i] * ex + te + ti * .5, G = d[i + 1] * ex - ti * .6, b = d[i + 2] * ex - te + ti * .5; const l0 = clamp((r * .3 + G * .59 + b * .11) / 255, 0, 1), h = l0 * l0, s = (1 - l0) * (1 - l0), md = 4 * l0 * (1 - l0), li = H * h + M * md + S * s;
    r += li + T[0][0] * s + T[1][0] * md + T[2][0] * h; G += li + T[0][1] * s + T[1][1] * md + T[2][1] * h; b += li + T[0][2] * s + T[1][2] * md + T[2][2] * h;
    r = (r - 118) * c + 118; G = (G - 118) * c + 118; b = (b - 118) * c + 118; const y = r * .3 + G * .59 + b * .11; r = y + (r - y) * sa; G = y + (G - y) * sa; b = y + (b - y) * sa;
    if (hu) { const u = b - y, v = r - y, u2 = u * co - v * si, v2 = u * si + v * co; r = y + v2; b = y + u2; G = y - .51 * v2 - .186 * u2; }
    if (f) { r = f + r * (1 - f / 255); G = f + G * (1 - f / 255); b = f + b * (1 - f / 255); } d[i] = r; d[i + 1] = G; d[i + 2] = b; } }
function picture(g, x, y, w, h) {
  const q = Math.min(1, cap / w), W2 = off.width = Math.max(2, w * q | 0), H2 = off.height = Math.max(2, h * q | 0), o = off.getContext('2d', { willReadFrequently: true }), i = at(P.t), c = P.clips[i], lt = P.t - starts()[i], T = lt * c.speed + (c.from || 0), full = Math.max(W2, H2 * 1.78), fh = full / 1.78;
  o.fillStyle = '#000'; o.fillRect(0, 0, W2, H2); o.save(); const sh = P.tog.shake ? H2 * .012 : 0; o.translate(W2 / 2 + get('mx') / 100 * W2 + Math.sin(P.t * .5) * sh, H2 / 2 + get('my') / 100 * H2 + Math.cos(P.t * .37) * sh); o.rotate(get('rot') * Math.PI / 180); const s = get('sc') / 100 * (P.tog.push ? 1 + lt * .001 : 1) * (sh ? 1.03 : 1); o.scale(s * (P.tog.fx ? -1 : 1), s * (P.tog.fy ? -1 : 1)); o.translate(-full / 2, -fh / 2); o.beginPath(); o.rect(0, 0, full, fh); o.clip(); scenes[c.scene](o, full, fh, T); o.restore();
  const b = get('blur'); if (b) { const z = 1 / (1 + b * .7), t = document.createElement('canvas'); t.width = Math.max(4, W2 * z); t.height = Math.max(4, H2 * z); const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(off, 0, 0, t.width, t.height); o.imageSmoothingQuality = 'high'; o.drawImage(t, 0, 0, W2, H2); }
  if (!P.tog.gradeOff) { const x0 = P.tog.split ? W2 / 2 | 0 : 0, d = o.getImageData(x0, 0, W2 - x0, H2); grade(d, get('mix') / 100); o.putImageData(d, x0, 0); }
  const gl = get('glow'); if (gl) { const t = document.createElement('canvas'); t.width = 24; t.height = 14; t.getContext('2d').drawImage(off, 0, 0, 24, 14); o.globalCompositeOperation = 'screen'; o.globalAlpha = gl / 130; o.drawImage(t, 0, 0, W2, H2); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over'; }
  if (get('vig')) { const G = o.createRadialGradient(W2 / 2, H2 / 2, H2 * .3, W2 / 2, H2 / 2, W2 * .62); G.addColorStop(0, 'transparent'); G.addColorStop(1, `rgba(0,0,0,${get('vig') / 105})`); o.fillStyle = G; o.fillRect(0, 0, W2, H2); }
  if (get('grain')) { o.globalCompositeOperation = 'overlay'; o.globalAlpha = get('grain') / 180; const a = R1(P.t | 0) * 160, z = R1((P.t | 0) + 3) * 160; for (let yy = -z; yy < H2; yy += 160) for (let xx = -a; xx < W2; xx += 160) o.drawImage(nz, xx, yy); o.globalAlpha = 1; o.globalCompositeOperation = 'source-over'; }
  if (P.tog.split) { o.fillStyle = '#fff'; o.fillRect((W2 / 2 | 0) - 1, 0, 2, H2); }
  const fi = get('fin'), al = get('op') / 100 * (fi && lt < fi ? lt / fi : 1); g.fillStyle = '#000'; g.fillRect(x, y, w, h); g.globalAlpha = al; g.imageSmoothingQuality = 'high'; g.drawImage(off, x, y, w, h); g.globalAlpha = 1;
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip();
  if (P.tog.title && P.title) { const fs = Math.min(h, w * .72) * .15 * get('size') / 100; g.font = `${get('wt')} ${fs}px -apple-system, "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif`; try { g.letterSpacing = get('space') / 100 * fs + 'px'; } catch {} g.textAlign = P.align; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.globalAlpha = get('top') / 100; if (P.tog.shadow) { g.shadowColor = '#000c'; g.shadowBlur = fs * .3; g.shadowOffsetY = fs * .05; } g.fillText(P.tog.caps ? P.title.toUpperCase() : P.title, x + w * ({ left: .06, center: .5, right: .94 }[P.align] + get('tx') / 100), y + h * (.5 + get('ty') / 100)); }
  g.restore(); const bh = h * get('bars') / 100; g.fillStyle = '#000'; g.fillRect(x, y, w, bh); g.fillRect(x, y + h - bh, w, bh);
  g.strokeStyle = '#ffffff70'; g.lineWidth = 1; if (P.tog.grid) { g.beginPath(); for (const k of [1 / 3, 2 / 3]) { g.moveTo(x + w * k, y); g.lineTo(x + w * k, y + h); g.moveTo(x, y + h * k); g.lineTo(x + w, y + h * k); } g.stroke(); } if (P.tog.safe) g.strokeRect(x + w * .05, y + h * .05, w * .9, h * .9);
}
const rr = (g, x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, Math.min(r, Math.abs(w) / 2)) : g.rect(x, y, w, h); };
const COL = ['#a86b4f', '#3f7f96', '#54488c', '#4b7a5f', '#b48a54'], wave = f => .25 + .75 * Math.abs(wob(f * .11, 2) * .7 + wob(f * .53, 5) * .5);
// Keeps up on slower tablets: while things move the picture is worked out smaller if it takes too long, then redrawn sharp at rest.
let cap = 560, sharp = 0;
function paint(cv) { const t = performance.now(); paint2(cv); const ms = performance.now() - t, moving = playing || exporting >= 0 || coast; if (ms > 16 && cap > 280) cap *= .85; clearTimeout(sharp); if (cap < 560) sharp = setTimeout(() => { if (!playing && exporting < 0) { cap = 560; dirty = true; sharpNow = true; } }, moving ? 400 : 180); if (sharpNow) { sharpNow = false; cap = 560; clearTimeout(sharp); } }
let sharpNow = false;
function paint2(cv) {
  const r = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w) return; if (cv.width !== (w * r | 0) || cv.height !== (h * r | 0)) { cv.width = w * r; cv.height = h * r; }
  const g = cv.getContext('2d'), u = rem(); g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#08090a'; g.fillRect(0, 0, w, h);
  const th = u * (6.2 + get('th') * .07), fh = h - th - u * 1.6, ra = [16 / 9, 1, 9 / 16][P.ratio], side = u * 2.6, fw = Math.min(w - side * 2 - u, fh * ra), hh = fw / ra, fx = (w - fw) / 2, fy = (fh - hh) / 2 + u * .5; picture(g, fx, fy, fw, hh);
  // sound meters
  const lv = P.tog.sound ? wave(P.t) * get('vol') / 100 : 0, pa = get('pan') / 50; for (const s of [0, 1]) { const l = lv * (s ? 1 + Math.min(0, pa) : 1 - Math.max(0, pa)), X = w - u * 2.2 + s * u * .9, n = 22; for (let i = 0; i < n; i++) { g.fillStyle = i / n < l ? i > 18 ? '#ff5148' : i > 14 ? '#f3c13d' : '#37c978' : '#1d1f22'; g.fillRect(X, fy + hh - (i + 1) * hh / n, u * .7, hh / n - 1.5); } }
  // timeline
  const L = total(), z = get('zoom'), vis = L / z, v0 = clamp(P.t - vis / 2, 0, L - vis), X = f => u + (f - v0) / vis * (w - u * 2), ty = h - th + u * 1.7, H = th - u * 2.3, S = starts(); g.save(); g.beginPath(); g.rect(u * .4, 0, w - u * .8, h); g.clip();
  g.font = `500 ${u * 1.2}px -apple-system, "Segoe UI", sans-serif`; try { g.letterSpacing = '0px'; } catch {} g.textAlign = 'left'; g.textBaseline = 'middle';
  P.clips.forEach((c, i) => { const a = X(S[i]), b = X(S[i] + len(c)); if (b < 0 || a > w) return; g.fillStyle = COL[c.scene]; rr(g, a + 1, ty, b - a - 2, H, u * .5); g.fill(); g.fillStyle = '#0006'; const wy = ty + H * .48, wh2 = H * .46; rr(g, a + 1, wy, b - a - 2, H * .52, u * .4); g.fill(); g.fillStyle = P.tog.sound ? '#ffffffb8' : '#ffffff30'; for (let q = a + 4; q < b - 4; q += 3) { const k = wave((q - a) / (b - a) * len(c) + i * 70) * wh2 * get('vol') / 100; g.fillRect(q, wy + (wh2 - k) / 2 + H * .03, 1.6, k); } g.save(); g.beginPath(); g.rect(a, ty, b - a - 6, H); g.clip(); g.fillStyle = '#fff'; g.fillText(c.n + (c.speed !== 1 ? `  ${c.speed.toFixed(2)}×` : ''), a + u * .8, ty + H * .25); g.restore(); if (i === P.sel) { g.strokeStyle = '#fff'; g.lineWidth = 2; rr(g, a + 2, ty + 1, b - a - 4, H - 2, u * .5); g.stroke(); } });
  g.fillStyle = '#000a'; if (P.in > 0) g.fillRect(0, ty, X(P.in), H); if (P.out < L) g.fillRect(X(P.out), ty, w, H); g.fillStyle = '#5ad1ff'; for (const m of P.marks) { g.beginPath(); const x = X(m); g.moveTo(x - u * .45, ty - u * 1); g.lineTo(x + u * .45, ty - u * 1); g.lineTo(x, ty - u * .15); g.fill(); }
  const px = X(P.t); g.fillStyle = '#ff4b3e'; g.fillRect(px - 1, ty - u * 1.1, 2, H + u * 1.3); g.beginPath(); g.arc(px, ty - u * .9, u * .5, 0, 7); g.fill(); g.restore();
  g.fillStyle = '#e9ebee'; g.font = `600 ${u * 1.5}px -apple-system, "Segoe UI", sans-serif`; g.textAlign = 'left'; g.textBaseline = 'top'; if (fx > u * 9) { g.fillText(tc(P.t), u * .9, fy); g.fillStyle = '#9da1a7'; g.font = `500 ${u * 1.2}px -apple-system, "Segoe UI", sans-serif`; g.fillText('of ' + tc(L), u * .9, fy + u * 2); }
  if (exporting >= 0) { g.fillStyle = '#000b'; g.fillRect(fx, fy, fw, hh); g.fillStyle = '#fff'; g.textAlign = 'center'; g.font = `600 ${Math.min(u * 2.4, fw * .062)}px -apple-system, "Segoe UI", sans-serif`; g.fillText(`Exporting ${['1080p', '4K', '720p'][P.res]} ${['MP4', 'MOV', 'WebM'][P.fmt]}  ${Math.floor(exporting)}%`, w / 2, fy + hh * .4); g.fillStyle = '#444'; g.fillRect(fx + fw * .2, fy + hh * .57, fw * .6, u * .6); g.fillStyle = '#fff'; g.fillRect(fx + fw * .2, fy + hh * .57, fw * .6 * exporting / 100, u * .6); }
}
function render() { tidy(); values(); wheelVals(); lit(); dirty = true; $('#wsName').textContent = W().n + (live ? '' : snap() !== saved ? ' · not saved' : ''); }

// ---------- the clock ----------
let prev = performance.now(), lastV = 0;
function frame(n) { const dt = Math.min(100, n - prev); prev = n;
  if (Math.abs(coast) > .02) { wheelTurn(coast * dt); coast *= Math.pow(.996, dt); } else coast = 0;
  if (playing) { let t = P.t + dt / 1000 * FPS; const end = loop ? P.out : total(); if (t >= end) { if (loop) t = P.in; else { t = end - 1; playing = false; lit(); say('End of the film'); } } if ((P.t | 0) !== (t | 0)) dirty = true; P.t = t; P.sel = at(t); if (n - lastV > 80 || !playing) { lastV = n; values(); wheelVals(); } }
  if (exporting >= 0) { exporting += dt / 45; P.t = P.in + (P.out - P.in - 1) * Math.min(1, exporting / 100); P.sel = at(P.t); dirty = true; if (exporting >= 100) { exporting = -1; say('Exported (demo, no file is made)'); lit(); } }
  if (dirty) { dirty = false; const m = $('.page.mon canvas'); if (live) return requestAnimationFrame(frame); if (pe.classList.contains('on')) paint(pe.firstChild); if (page === W().pages.length || $('#track').style.transform.includes('calc')) paint(m); }
  requestAnimationFrame(frame); }

// ---------- odds and ends ----------
let typed = null;
function ask(kind, label, go, o = {}) { form = kind; const i = $('#ttl'); $('#typer label').textContent = label; $('#typer button').textContent = go; i.value = ''; i.maxLength = o.max || 28; i.inputMode = o.mode || 'text'; $('#typer').hidden = false; i.focus(); }
function typeTitle() { const f = $('#typer'); form = 'title'; $('#typer label').textContent = 'Title on the film'; $('#typer button').textContent = 'Done'; $('#ttl').maxLength = 28; $('#ttl').inputMode = 'text'; f.hidden = false; $('#ttl').value = P.title; $('#ttl').focus(); $('#ttl').select(); typed = JSON.stringify(P); return 'Type, then Done'; }
let form = 'title';
$('#ttl').addEventListener('input', e => { if (form !== 'title') return; P.title = e.target.value; P.tog.title = true; render(); peek(); });
const shut = () => { if ($('#typer').hidden) return; $('#typer').hidden = true; $('#ttl').blur(); scrollTo(0, 0); if (form !== 'title') return; if (typed && JSON.parse(typed).title !== P.title) { hist.push(typed); redo = []; } typed = null; say(P.title ? `Title: ${P.title}` : 'No title'); render(); };
$('#typer').addEventListener('submit', e => { e.preventDefault(); if (form === 'pin') return pair($('#ttl').value); if (form === 'type') return sendText(); shut(); }); $('#con').addEventListener('pointerdown', shut);
function full() { const d = document, on = d.fullscreenElement || d.webkitFullscreenElement; try { const p = on ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : (d.documentElement.requestFullscreen || d.documentElement.webkitRequestFullscreen).call(d.documentElement); p && p.catch && p.catch(() => {}); } catch { return 'Add it to the Home Screen for full screen'; } return on ? 'Full screen off' : 'Full screen'; }
$('#full').addEventListener('click', () => say(full())); $('#full').hidden = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
$('#snd').addEventListener('click', () => { wake(); dev.snd = !dev.snd; device(); render(); });
for (const n of ['contextmenu', 'gesturestart', 'dblclick', 'selectstart', 'dragstart']) document.addEventListener(n, e => { if (!e.target.closest('#typer')) e.preventDefault(); });
document.addEventListener('touchmove', e => { if (!e.target.closest?.('#typer')) e.preventDefault(); }, { passive: false });
addEventListener('resize', render);
document.addEventListener('visibilitychange', () => { if (document.hidden) playing = false; });
let lockS; const awake = async () => { try { lockS = await navigator.wakeLock?.request('screen'); } catch {} }; document.addEventListener('pointerup', () => { if (!lockS || lockS.released) awake(); });

// ---------- live: the same controls, working the PC ----------
let token = null; try { token = localStorage.getItem('pdToken'); } catch {}
let es = null, st = {}, cfg = null, lib = [], apps = [], up = false, levelsV = {}, waitWs = false;
const pcName = () => { try { return (JSON.parse(localStorage.pdConsolePc || '""')) || 'your PC'; } catch { return 'your PC'; } };
async function api(p, body, again) {
  const r = await fetch(p, { method: body ? 'POST' : 'GET', cache: 'no-store', headers: { 'content-type': 'application/json', 'x-token': token || '' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (r.status === 401 && p !== '/api/pair') {
    // maybe another computer's turn (over the internet they share one address): use the pairing kept for it
    const h = await (await fetch('/api/hello', { cache: 'no-store' })).json(), k = JSON.parse(localStorage.getItem('pdPCs') || '{}')[h.id];
    if (!again && k && k.token && k.token !== token) { token = k.token; localStorage.setItem('pdToken', token); localStorage.setItem('pdHello', JSON.stringify(h)); return api(p, body, true); }
    token = null; localStorage.removeItem('pdToken'); goDemo(); throw new Error('This tablet is no longer paired'); }
  const j = await r.json(); if (!r.ok) throw new Error(j.error || 'The PC said no'); return j;
}
const oops = e => { say(/fetch|network|timed|abort/i.test(e.message) ? 'Can’t reach your PC' : e.message); buzz([40, 40, 40]); };
const send = (p, b) => { if (!up) { say('Can’t reach your PC'); return Promise.resolve(); } return api(p, b).catch(oops); };
// turns can come faster than an app takes keys: one request at a time, a few steps in each, and no long tail once you stop
const line = []; let sending = false;
async function drain() { if (sending) return; sending = true; while (line.length) { const d = line[0]; let n = 0; while (n < 4 && line[0] === d) { line.shift(); n++; } await send('/api/press', { do: /[:;]/.test(d) ? d : Array(n).fill(d).join(' ') }); } sending = false; }
const steps = (d, n) => { for (let i = 0; i < Math.abs(n) && line.length < 6; i++) line.push(d); drain(); };
const keyDial = (k, n, neg, pos, words, o = {}) => { const d = D[k] = [n, 0, 1, 1, 0, () => o.sign || '− +', () => 0, () => {}]; d.rel = x => steps(x > 0 ? pos : neg, Math.abs(Math.round(x))); d.words = words; d.det = o.det || 20; d.tap = o.tap || (() => 'Turn this one'); return k; };
const press1 = (d, w) => { send('/api/press', { do: d }); return w; };
let sy = 0, st0 = 0;
const scroll = n => { sy += n; if (!st0) st0 = setTimeout(() => { st0 = 0; const v = Math.round(sy); sy = 0; if (v) send('/api/mouse', { w: [-v * 40, 0] }); }, 45); };
D['L:scroll'] = ['Scroll', 0, 1, 1, 0, () => '↑ ↓', () => 0, () => {}]; Object.assign(D['L:scroll'], { rel: scroll, words: ['Scrolling up', 'Scrolling down'], tap: () => press1('ctrl+home', 'Top of the page') });
// levels: shown at once, sent as fast as the PC takes them
const target = k => k === 'L:app' ? 'app:' + (st.app || '') : k.slice(2), wantL = {}, busyL = {};
async function pushLevel(k) { if (busyL[k]) return; busyL[k] = true; while (wantL[k] !== undefined) { const value = wantL[k], t = target(k); delete wantL[k]; await send('/api/level', { target: t, value }); } busyL[k] = false; }
async function readLevel(k) { if (busyL[k] || !up || (k === 'L:app' && !st.app)) return; try { const t = target(k), r = await api('/api/level?target=' + encodeURIComponent(t)); if (t === target(k) && !busyL[k]) levelsV[k] = r.value >= 0 ? r : null; } catch {} }
const level = (k, n) => { D[k] = [n, 0, 100, k === 'L:brightness' ? 2 : 1, 50, v => !levelsV[k] ? '–' : levelsV[k].muted ? 'Muted' : pc(v), () => levelsV[k] ? levelsV[k].value : 0, v => { if (!levelsV[k]) return; levelsV[k].value = v; levelsV[k].muted = false; wantL[k] = Math.round(v); pushLevel(k); }];
  D[k].tap = () => { if (k === 'L:brightness') return `Brightness ${show(k)}`; api('/api/level', { target: target(k), mute: true }).then(r => { levelsV[k] = r.value >= 0 ? r : null; render(); say(`${n} ${show(k)}`); }).catch(oops); return ''; }; };
level('L:volume', 'Volume'); level('L:mic', 'Microphone'); level('L:brightness', 'Brightness'); level('L:app', 'App volume');
async function levels(all) { const on = new Set(dials.map(keyOf).concat(W().wheel.flat())); await Promise.all([...new Set([...(all ? ['L:volume', 'L:app', 'L:mic', 'L:brightness'] : []), ...on])].filter(k => /^L:(volume|mic|brightness|app)/.test(k)).map(readLevel)); if (live) { values(); wheelVals(); } }
keyDial('L:zoom', 'Zoom', 'ctrl+-', 'ctrl+=', ['Zoom out', 'Zoom in'], { tap: () => press1('ctrl+0', 'Zoom back to 100%') });
keyDial('L:tabs', 'Tabs', 'ctrl+shift+tab', 'ctrl+tab', ['Previous tab', 'Next tab'], { sign: '‹ ›', det: 30, tap: () => press1('ctrl+t', 'New tab') });
keyDial('L:undo', 'History', 'ctrl+z', 'ctrl+y', ['Undo', 'Redo'], { sign: '↶ ↷', det: 30 });
keyDial('L:arrow', 'Left / right', 'left', 'right', ['Left', 'Right'], { sign: '← →', det: 12, tap: () => press1('space', 'Space') });
keyDial('L:page', 'Page', 'pgup', 'pgdn', ['Page up', 'Page down'], { sign: '↑ ↓', det: 30 });
keyDial('L:track', 'Track', 'prev', 'next', ['Previous track', 'Next track'], { sign: '‹ ›', det: 45, tap: () => press1('playpause', 'Play or pause') });
keyDial('L:desk', 'Desktops', 'ctrl+win+left', 'ctrl+win+right', ['Desktop to the left', 'Desktop to the right'], { sign: '← →', det: 45, tap: () => press1('win+tab', 'All windows') });

const HUE = { slate: '#64748b', blue: '#3b82f6', green: '#22a565', orange: '#e8712a', red: '#dc3d4b', purple: '#8b5cf6' }, esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const liveIcon = v => /^[a-z0-9-]+$/.test(v || '') ? v : v ? { emoji: v } : '';
function liveTile(b) {
  const l = esc(b.label || ''), c = HUE[b.color] || HUE.slate, t = A(l, liveIcon(b.icon), null); t.c = c;
  if (b.kind === 'toggle') { t.on = () => !!(st.toggles || {})[b.id]; t.f = () => { const on = !t.on(); (st.toggles || (st.toggles = {}))[b.id] = on; send('/api/press', { do: on ? b.do : b.off || b.do, toggle: b.id, on }); return `${b.label} ${on ? 'on' : 'off'}`; }; }
  else t.f = () => { if (b.ask && !confirm(b.ask)) return 'Not done'; send('/api/press', { do: b.do }); return b.label; };
  return t;
}
function liveSet(p, name) {
  const flat = [], walk = l => { for (const b of l || []) b.folder ? walk(b.buttons) : flat.push(b); }; walk(p.buttons);
  const own = []; flat.forEach((b, i) => { if (b.kind === 'dial' && b.left && b.right && !['ctrl+-', 'ctrl+shift+tab'].includes(b.left)) own.push(keyDial(`L:${p.id || p.name}:${i}`, b.label, b.left, b.right, [`${b.label} ‹`, `${b.label} ›`], { sign: '‹ ›', det: 24 })); else if (b.kind === 'slider' && b.target && b.target.startsWith('app:')) { const k = 'L:' + b.target; level(k, b.label); own.push(k); } });
  const tiles = flat.filter(b => b.kind !== 'dial' && b.kind !== 'slider' && b.kind !== 'status' && b.do).map(liveTile), pages = [];
  for (let i = 0; i < Math.max(1, tiles.length); i += 12) { const g = tiles.slice(i, i + 12); while (g.length < 12) g.push(A('', '', null)); pages.push(g); }
  const second = [...own, 'L:app', 'L:mic', 'L:brightness', 'L:page', 'L:track', 'L:desk'].slice(0, Math.max(6, Math.ceil((own.length) / 6) * 6));
  const dialsets = [['L:volume', 'L:zoom', 'L:tabs', 'L:scroll', 'L:arrow', 'L:undo']]; for (let i = 0; i < second.length; i += 6) if (second.length - i >= 6) dialsets.push(second.slice(i, i + 6));
  return { n: name || p.name, c: HUE[(flat.find(b => b.color && b.color !== 'slate') || {}).color] || HUE.blue, dials: dialsets, wheel: ['L:scroll', 'L:volume', 'L:arrow', ['L:zoom', 'L:tabs', 'L:undo', 'L:track']], pages };
}
const frontPage = () => { const a = (st.app || '').toLowerCase(), has = p => (p.apps || []).some(x => x.toLowerCase() === a); return cfg.pages.find(has) || lib.find(has) || cfg.pages.find(p => !(p.apps || []).length) || cfg.pages[0] || { name: 'PC', buttons: [] }; };
let sig = '';
function build() { // 1 follows the app in front; 2 to 8 are the pages from Phone Deck, in their order
  if (document.querySelector('.down, .dial.on, #lcd .down')) { waitWs = true; return; } waitWs = false;
  const f = frontPage(), s = JSON.stringify([f, cfg.pages]); if (s === sig && LW.length) { lit(); return; } sig = s;
  LW = [liveSet(f), ...cfg.pages.slice(0, 7).map(p => liveSet(p))]; if (!LW[ws]) ws = 0; const keep = [page, dpage, wpage]; goWs(ws); [page, dpage, wpage] = keep; wpage %= W().wheel.length; goPage(Math.min(page, W().pages.length), false); drawStrips(false); drawWheel();
  rounds.forEach((b, i) => { b.classList.toggle('free', !LW[i]); b.setAttribute('aria-label', LW[i] ? (i ? LW[i].n : 'The app in front') : 'Free'); });
}
function connect() {
  if (es) es.close(); es = new EventSource('/api/events?token=' + encodeURIComponent(token));
  es.onopen = () => { setUp(true); }; es.onerror = () => { setUp(false); if (es && es.readyState === 2) { clearTimeout(connect.t); connect.t = setTimeout(() => { if (live) api('/api/me').then(connect).catch(() => { if (live) connect.t = setTimeout(connect, 3000); }); }, 3000); } };
  es.addEventListener('find', e => { if (parent === window) { say(JSON.parse(e.data).name); try { navigator.vibrate([180, 90, 180, 90, 320]); } catch {} } });   // inside the deck, the deck shows it
  es.onmessage = async ev => { const was = st.app; st = JSON.parse(ev.data); setUp(true); try { cfg = await api('/api/config'); } catch { if (!cfg) return; } if (!live) return; build(); if (st.app !== was) { levelsV['L:app'] = null; levels(); } };
}
function setUp(v) { if (up === v) return; up = v; document.body.classList.toggle('lost', live && !v); $('#mode').textContent = !live ? (token ? 'Go live' : 'Connect to PC') : v ? `Live on ${pcName()}` : 'Reconnecting…'; if (live) say(v ? `Working ${pcName()}` : 'Can’t reach your PC'); if (v) levels(true); }
async function goLive() {
  say('Connecting…'); try { const [h, c, l, a] = await Promise.all([api('/api/hello'), api('/api/config'), api('/api/library').catch(() => []), api('/api/apps').catch(() => ({ apps: [] }))]); localStorage.pdConsolePc = JSON.stringify(h.pc || h.name || ''); cfg = c; lib = l; apps = a.apps || []; } catch (e) { return oops(e); }
  playing = false; exporting = -1; held = {}; drawHeld(); live = true; up = false; sig = ''; ws = page = 0; dev.live = true; device(); document.body.classList.add('live'); FNL.forEach((t, i) => { rounds[i].querySelector('.l').innerHTML = t; }); $('#mode').textContent = 'Reconnecting…'; build(); connect(); screenLoop();
}
function goDemo() { live = false; up = false; if (es) es.close(); es = null; line.length = 0; coast = 0; dev.live = false; device(); document.body.classList.remove('live', 'lost'); held = {}; drawHeld(); FN.forEach((f, i) => { rounds[i].querySelector('.l').innerHTML = f[0]; rounds[i].classList.remove('free'); }); $('#mode').textContent = token ? 'Go live' : 'Connect to PC'; goWs(0); render(); say('Demo: nothing reaches your PC'); }
$('#mode').addEventListener('click', () => { if (live) return goDemo(); if (token) return goLive(); ask('pin', 'PIN from the Phone Deck page on your PC', 'Connect', { max: 8, mode: 'numeric' }); });
async function pair(pin) { try { const { token: t } = await api('/api/pair', { pin: pin.trim(), name: 'Console' }); token = t; localStorage.setItem('pdToken', t); shut(); goLive(); } catch (e) { $('#typer label').textContent = e.message + '. Try again'; $('#ttl').select(); } }

// keys, with Shift, Ctrl, Alt and Win from the second layer held for the next one
const FNL = ['Tab', ic('arrow-big-up'), 'Ctrl', 'Alt', 'Win', ic('space'), ic('trash-2'), ic('delete')], MOD = { coarse: 'ctrl', alt: 'alt', fine: 'shift', cmd: 'win' }, MODN = { coarse: 'Ctrl', alt: 'Alt', fine: 'Shift', cmd: 'Win' };
function tapKey(k, word) { const m = Object.keys(MOD).filter(x => held[x]); held = {}; drawHeld(); steps([...m.map(x => MOD[x]), k].join('+'), 1); return [...m.map(x => MODN[x]), word].join(' + '); }
const hold = f => () => { held[f] = !held[f]; return held[f] ? `${MODN[f]} held for the next key` : `${MODN[f]} released`; };
const LIVEFN = [() => tapKey('tab', 'Tab'), hold('fine'), hold('coarse'), hold('alt'), hold('cmd'), () => tapKey('space', 'Space'), () => tapKey('delete', 'Delete'), () => tapKey('backspace', 'Backspace')];
// A to E bring apps forward: your most used ones, until you hold a letter to give it the app in front
function appKey(l, long) { let mine = {}; try { mine = JSON.parse(localStorage.pdConsoleApps || '{}'); } catch {} const nm = a => (apps.find(x => x.app === a) || {}).name || a; if (long) { if (!st.app) return 'No app in front'; mine[l] = st.app; localStorage.pdConsoleApps = JSON.stringify(mine); return `${l} now opens ${nm(st.app)}`; } const app = mine[l] || (apps['ABCDE'.indexOf(l)] || {}).app; if (!app) return `Hold ${l} to give it the app in front`; send('/api/launch', { app }); return `Opening ${nm(app)}`; }
function typePc() { ask('type', `Text for ${pcName()}`, 'Send', { max: 5000 }); return 'Goes where the cursor is on your PC'; }
function sendText() { const t = $('#ttl').value; if (!t) return shut(); send('/api/type', { text: t }); $('#ttl').value = ''; say('Sent'); }

// your PC's screen on the last page: tap to click there, hold for a right-click
let scr = null, looping = false, shown = null;
async function screenLoop() { if (looping) return; looping = true; let tag = 0, idle = 0;
  while (live) { const im = $('#pcs'); if (!im || page !== W().pages.length || document.hidden || !up) { await new Promise(r => setTimeout(r, 200)); tag = 0; continue; }
    try { const r = await fetch(`/api/screen?w=1280&cw=0&ch=0&since=${im.src ? tag : 0}`, { headers: { 'x-token': token || '' }, cache: 'no-store', signal: AbortSignal.timeout(8000) }); if (r.status === 503) { $('#pcm').hidden = false; $('#pcm').textContent = 'The PC is locked or its screen is off'; im.removeAttribute('src'); idle = 9; } else if (r.ok) { const h = (r.headers.get('x-cursor') || '').split(',').map(Number); scr = { W: h[6] || h[2], H: h[7] || h[3] }; if (r.status === 200) { const u = URL.createObjectURL(await r.blob()); im.src = u; if (shown) URL.revokeObjectURL(shown); shown = u; $('#pcm').hidden = true; tag = h[h.length - 1]; idle = 0; } else idle++; } } catch { idle = 9; }
    await new Promise(r => setTimeout(r, idle > 8 ? 900 : 160)); } looping = false; }
async function clickPc(e, right) { const im = $('#pcs'); if (!im || !im.naturalWidth || !scr) return; const r = im.getBoundingClientRect(), k = Math.min(r.width / im.naturalWidth, r.height / im.naturalHeight), w = im.naturalWidth * k, h = im.naturalHeight * k, x = (e.clientX - r.left - (r.width - w) / 2) / w, y = (e.clientY - r.top - (r.height - h) / 2) / h; if (x < 0 || y < 0 || x > 1 || y > 1) return; tap(); say(right ? 'Right-click' : 'Click'); await send('/api/mouse', { p: [x * scr.W, y * scr.H] }); await send('/api/mouse', { b: right ? 'r' : 'l', a: 'c' }); }
setInterval(() => { if (!live || document.hidden) return; if (waitWs) build(); }, 400); setInterval(() => { if (live && up && !document.hidden && !document.querySelector('.dial.on')) levels(); }, 5000);

P.out = total(); saved = snap(); device(); goWs(0); render(); say('Turn a dial, or swipe the screen'); requestAnimationFrame(frame);
$('#mode').textContent = token ? 'Go live' : 'Connect to PC'; 
// inside the app this is one of its views: always on the PC, with a way back to the buttons
const inApp = parent !== self; if (!inApp && token) location.replace('/#console'); // old bookmarks open the app on this view
 $('#exit').hidden = !inApp; $('#exit').addEventListener('click', () => { wake(); parent.closeConsole(); });
if (token && (inApp || dev.live !== false)) goLive();
addEventListener('resize', () => { const l = Math.min(innerWidth, innerHeight) < 600; if (l === lite || document.activeElement === $('#ttl')) return; lite = l; document.body.classList.toggle('lite', l); dpage = [0, 0]; goWs(ws); render(); });
})();
