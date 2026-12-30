/* Verbindung zum lokalen Server und die Dinge, die früher das Programmfenster übernommen hat. */
(function () {
  'use strict';
  const listeners = {};
  const emit = (name, data) => (listeners[name] || []).forEach((fn) => fn(data));

  async function post(path, body) {
    let res;
    try {
      res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Lacuna': '1' }, body: JSON.stringify(body === undefined ? null : body) });
    } catch {
      throw new Error('Lacuna Notes läuft nicht mehr. Bitte das Programm neu starten.');
    }
    if (!res.ok) throw new Error('Die Sitzung ist abgelaufen. Bitte Lacuna Notes neu starten.');
    const out = await res.json();
    if (!out.ok) throw new Error(out.error || 'Unbekannter Fehler');
    return out.data;
  }

  const toBase64 = (buffer) =>
    new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.readAsDataURL(new Blob([buffer]));
    });

  window.electron = {
    async invoke(channel, payload) {
      if (channel === 'open:external') {
        if (/^https?:/i.test(payload)) await post('/api/' + channel, payload); // öffnet im Standardbrowser
        return;
      }
      if (channel === 'app:closeNow') return;
      if (channel === 'attach:save') payload = { ...payload, data: await toBase64(payload.data) };
      const data = await post('/api/' + channel, payload);
      if (channel === 'export:notebook' && data && data.url) {
        window.open(data.url, '_blank');
        return null;
      }
      if (channel === 'settings:set' && payload && 'lang' in payload) location.reload();
      return data;
    },
    on(channel, fn) {
      (listeners[channel] = listeners[channel] || []).push(fn);
      return () => (listeners[channel] = listeners[channel].filter((x) => x !== fn));
    },
  };

  // Kein Link darf das Programmfenster selbst auf eine andere Seite schicken
  for (const type of ['click', 'auxclick']) {
    document.addEventListener(type, (e) => e.target.closest && e.target.closest('a[href], area[href]') && e.preventDefault(), true);
  }

  // Änderungen von außen abholen
  setInterval(() => post('/api/events').then((diff) => diff && emit('index-changed', diff)).catch(() => {}), 4000);
})();
