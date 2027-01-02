// Calls: which meeting app is using the microphone right now. The helper asks Windows' sound system which programs are
// recording (or, without one, the record behind Settings > Privacy > Microphone); this works out which app it is and
// which page fits.
const APPS = [
  { name: 'Zoom', procs: ['Zoom'], page: 'Zoom', title: /meeting|webinar/i },
  { name: 'Teams', procs: ['ms-teams', 'Teams'], pkg: /^MSTeams_|^MicrosoftTeams_/i, page: 'Teams', title: /meeting|call/i },
  { name: 'Discord', procs: ['Discord'], page: 'Discord' },
  { name: 'Slack', procs: ['slack'], pkg: /SlackTechnologies/i },
  { name: 'Webex', procs: ['CiscoCollabHost', 'Webex', 'atmgr'] },
  { name: 'WhatsApp', procs: ['WhatsApp', 'WhatsApp.Root'], pkg: /WhatsAppDesktop/i },
];
// In a browser only the tab in front of a window shows in its title, so a call starts to count when its tab does.
const BROWSERS = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi'];
const SITES = [
  { name: 'Google Meet', page: 'Google Meet', title: /^(meet( [-\u2013\u2014]|$)|google meet)/i },
  { name: 'Teams', page: 'Teams', title: /\| microsoft teams/i, need: /meeting|call/i },
  { name: 'Zoom', page: 'Zoom', title: /^zoom meeting|zoom webinar/i },
];
const NAMES = [...new Set([...APPS.flatMap(a => a.procs), ...BROWSERS])];

function parse(text) {
  const r = { mic: [], procs: new Set(), wins: [] };
  for (const l of String(text || '').split('\n')) {
    if (l.startsWith('M ')) r.mic.push(l.slice(2));
    else if (l.startsWith('P ')) r.procs.add(l.slice(2).toLowerCase());
    else if (l.startsWith('W ')) { const m = l.match(/^W (\d+) (\S+) (.*)$/); if (m) r.wins.push({ h: m[1], proc: m[2].toLowerCase(), title: m[3] }); }
  }
  return r;
}
// key: "#Zoom.exe" or "C:#Users#me#AppData#Zoom.exe" for ordinary programs, "MSTeams_8wekyb3d8bbwe" for Store apps
const exeOf = key => (key.match(/#([^#]+)\.exe$/i) || [])[1];

// -> { name, page, h } or null. `was` is the call so far: a browser call goes on while its tab is out of sight.
function detect(text, was) {
  const r = parse(text);
  for (const key of r.mic) {
    const exe = (exeOf(key) || '').toLowerCase();
    const app = APPS.find(a => exe ? a.procs.some(p => p.toLowerCase() === exe) : a.pkg && a.pkg.test(key));
    if (app) {
      const procs = app.procs.map(p => p.toLowerCase());
      if (!procs.some(p => r.procs.has(p))) continue;   // left over from a crash: the app isn't running
      const wins = r.wins.filter(w => procs.includes(w.proc));
      const w = (app.title && wins.find(x => app.title.test(x.title))) || wins[0];
      return { name: app.name, page: app.page || null, h: w ? w.h : null };
    }
    if (BROWSERS.includes(exe) && r.procs.has(exe)) {
      for (const s of SITES) {
        const w = r.wins.find(x => x.proc === exe && s.title.test(x.title) && (!s.need || s.need.test(x.title)));
        if (w) return { name: s.name, page: s.page, h: w.h, via: exe };
      }
      if (was && was.via === exe) return { ...was, h: null };
    }
  }
  return null;
}
module.exports = { NAMES, detect };
