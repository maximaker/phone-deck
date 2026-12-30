// What kind of device a paired phone is, from what its browser says: phone, tablet or computer, the system, and its model.
// Browsers give a code ("SM-S921B"); the common ones get the name people know. Unknown codes are shown as they are.
const SAMSUNG = {
  G990: 'Galaxy S21 FE', G991: 'Galaxy S21', G996: 'Galaxy S21+', G998: 'Galaxy S21 Ultra', S901: 'Galaxy S22', S906: 'Galaxy S22+', S908: 'Galaxy S22 Ultra',
  S911: 'Galaxy S23', S916: 'Galaxy S23+', S918: 'Galaxy S23 Ultra', S711: 'Galaxy S23 FE', S921: 'Galaxy S24', S926: 'Galaxy S24+', S928: 'Galaxy S24 Ultra', S721: 'Galaxy S24 FE',
  S931: 'Galaxy S25', S936: 'Galaxy S25+', S938: 'Galaxy S25 Ultra', F936: 'Galaxy Z Fold4', F946: 'Galaxy Z Fold5', F956: 'Galaxy Z Fold6', F966: 'Galaxy Z Fold7',
  F721: 'Galaxy Z Flip4', F731: 'Galaxy Z Flip5', F741: 'Galaxy Z Flip6', F766: 'Galaxy Z Flip7',
  A336: 'Galaxy A33', A346: 'Galaxy A34', A356: 'Galaxy A35', A366: 'Galaxy A36', A536: 'Galaxy A53', A546: 'Galaxy A54', A556: 'Galaxy A55', A566: 'Galaxy A56',
  X700: 'Galaxy Tab S8', X706: 'Galaxy Tab S8', X800: 'Galaxy Tab S8+', X900: 'Galaxy Tab S8 Ultra', X710: 'Galaxy Tab S9', X716: 'Galaxy Tab S9', X810: 'Galaxy Tab S9+', X910: 'Galaxy Tab S9 Ultra', X820: 'Galaxy Tab S10+', X920: 'Galaxy Tab S10 Ultra',
};
const HONOR = { PGT: 'Honor Magic5 Pro', BVL: 'Honor Magic6 Pro', PTP: 'Honor Magic7 Pro' };
function modelName(code = '') {
  const s = code.match(/^SM-([A-Z]\d{3})/), h = code.match(/^([A-Z]{3})-[A-Z]{1,2}\d{2}$/);
  return (s && SAMSUNG[s[1]]) || (h && HONOR[h[1]]) || code;
}
const browserOf = (ua = '') => (/SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA?\/|EdgiOS/.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : '');
// a: what the page adds, for what the browser's own line hides (tablets often ask for the desktop site and then call themselves a Mac or Linux)
function describe(ua = '', a = {}) {
  const touch = Number(a.touch) > 1, w = Math.max(0, Math.min(9999, Math.round(Number(a.w) || 0))), h = Math.max(0, Math.min(9999, Math.round(Number(a.h) || 0)));
  let os = /Android/.test(ua) ? 'Android' : /iPhone|iPod/.test(ua) ? 'iOS' : /iPad/.test(ua) || (/Macintosh/.test(ua) && touch) ? 'iPadOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? (touch ? 'Android' : 'Linux') : '';
  const kind = os === 'iOS' ? 'phone' : os === 'iPadOS' ? 'tablet' : os === 'Android' ? (/Mobile/.test(ua) && !(Math.min(w, h) >= 600) ? 'phone' : 'tablet') : os ? 'computer' : '';
  const inUa = ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/), code = String(a.model || (inUa && !/^K$/.test(inUa[1].trim()) && !/^(Mobile|Tablet)$/.test(inUa[1].trim()) ? inUa[1] : '')).replace(/[^\w .()+-]/g, '').trim().slice(0, 40);
  const major = String(a.osv || '').match(/^\d{1,2}(?=\.|$)/), real = ua.match(/Version\/(\d{2})/);   // Android's own line always says 10
  const osv = os === 'Android' ? (major && Number(major[0]) > 0 ? major[0] : '') : /^(iOS|iPadOS)$/.test(os) && real ? real[1] : '';
  return { kind, os, osv, browser: browserOf(ua), model: modelName(code), app: !!a.app, w, h };
}
const nameFor = d => d.model || (d.os === 'iOS' ? 'iPhone' : d.os === 'iPadOS' ? 'iPad' : d.os === 'macOS' ? 'Mac' : d.kind === 'computer' ? d.os + ' computer' : d.os && d.kind ? `${d.os} ${d.kind}` : 'Phone');
const AUTO = /^(Android phone|Android tablet|iPhone|iPad|Mac|(Windows|Linux|ChromeOS) computer|Phone)( \(\d+\)| \d+)?$/;   // names we gave, not ones someone typed
module.exports = { describe, nameFor, modelName, AUTO };
