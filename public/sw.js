// Lets the phone install Phone Deck as an app (browsers ask for a service worker to do that).
// It keeps nothing: every request goes to the PC as usual, so buttons always act on the live PC.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
