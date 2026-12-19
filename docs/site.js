// Tap a tile on the hero phone: show which keys the PC would get.
(function () {
  var sent = document.getElementById('sent');
  if (!sent) return;
  var timer;
  document.querySelectorAll('.hero .t').forEach(function (t) {
    t.addEventListener('click', function () {
      t.classList.remove('pressed'); void t.offsetWidth; t.classList.add('pressed');
      sent.textContent = t.dataset.key;
      sent.classList.remove('flash'); void sent.offsetWidth; sent.classList.add('flash');
      clearTimeout(timer);
      timer = setTimeout(function () { t.classList.remove('pressed'); }, 400);
    });
  });

  // Reveal sections as they scroll in.
  if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var els = document.querySelectorAll('.reveal');
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
  }, { rootMargin: '0px 0px -10% 0px' });
  document.documentElement.classList.add('js');
  els.forEach(function (el) { io.observe(el); });
})();

// A shared page: someone sent a link that carries a Phone Deck page. Say what it is and how to add it.
(function () {
  var m = location.hash.match(/[#&]p=([\w-]+)/);
  if (!m || !window.DecompressionStream) return;
  var bytes = Uint8Array.from(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')), function (c) { return c.charCodeAt(0); });
  new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text().then(function (t) {
    var o = JSON.parse(t);
    var count = 0; (function walk(l) { l.forEach(function (b) { count++; if (b.buttons) walk(b.buttons); }); })(o.b || []);
    var box = document.createElement('section');
    box.className = 'shared';
    box.setAttribute('aria-label', 'Shared page');
    box.innerHTML = '<div><h2></h2><p></p><ol><li>Open Phone Deck on your phone.</li><li>Tap <b>Edit</b>, then <b>＋ Page</b>.</li><li>Under <b>Start from</b>, choose <b>A page someone shared</b> and paste this link.</li></ol></div><div class="row"><button class="btn ghost" type="button">Copy link</button></div>';
    box.querySelector('h2').textContent = 'Someone shared a page: ' + String(o.n || 'Phone Deck page');
    box.querySelector('p').textContent = count + ' buttons' + (o.a && o.a.length ? ', shown when ' + o.a[0] + ' is in front.' : '.') + ' No Phone Deck yet? Download it below, it is free.';
    box.querySelector('button').onclick = function () {
      navigator.clipboard.writeText(location.href).then(function () { box.querySelector('button').textContent = 'Copied'; });
    };
    document.querySelector('.hero').before(box);
  }).catch(function () {});
})();
