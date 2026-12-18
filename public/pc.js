async function refresh() {
  try {
    const i = await (await fetch('/api/pcinfo')).json();
    const qr = document.getElementById('qr');
    qr.src = i.qr; qr.hidden = false;
    document.getElementById('link').textContent = i.link;
    document.getElementById('nameLink').textContent = i.nameLink;
    document.getElementById('pin').textContent = i.pin;
    document.getElementById('app').textContent = i.app || '…';
    document.getElementById('phones').textContent = i.phones;
  } catch {}
}
refresh();
setInterval(refresh, 2000);
