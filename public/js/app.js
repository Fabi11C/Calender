// Einstieg der App: Anmeldestatus prüfen und Ansichten anhand der URL (#/…) wählen.
import { state, stopWatching, setTitle, h, loadMe } from './core.js';
import { startView, joinView, deviceLoginView } from './views/start.js';
import { familyView } from './views/family.js';

const views = {
  kalender: () => import('./views/calendar.js').then((m) => m.calendarView),
  einkauf: () => import('./views/lists.js').then((m) => m.listsView),
  angebote: () => import('./views/offers.js').then((m) => m.offersView),
  familie: async () => familyView,
};

let currentCleanup = null;

async function route() {
  stopWatching();
  if (typeof currentCleanup === 'function') currentCleanup();
  currentCleanup = null;
  const root = document.getElementById('view');
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [name, ...rest] = parts;
  const shell = (on) => {
    document.getElementById('topbar').hidden = !on;
    document.getElementById('tabbar').hidden = !on;
  };

  try {
    // Einladungs- und Geräte-Links funktionieren auch ohne Anmeldung.
    if (name === 'einladung' && rest[0]) {
      shell(false);
      return void root.replaceChildren(await joinView(rest[0]));
    }
    if (name === 'geraet' && rest[0]) {
      shell(false);
      return void root.replaceChildren(await deviceLoginView(rest[0]));
    }
    if (!state.me && !(await loadMe())) {
      shell(false);
      return void root.replaceChildren(startView());
    }
    if (!views[name]) {
      location.replace('#/kalender');
      return;
    }
    shell(true);
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === name));
    setTitle('');
    const view = await views[name]();
    root.replaceChildren(h('p', { class: 'loading' }, 'Lädt …'));
    const result = await view(root, rest);
    currentCleanup = result?.cleanup || null;
  } catch (e) {
    root.replaceChildren(h('div', { class: 'card center' },
      h('p', {}, e.message || 'Fehler beim Laden'),
      h('button', { onclick: () => route() }, 'Erneut versuchen')));
  }
}

window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
