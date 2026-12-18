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
