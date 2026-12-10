// Begrüßung: Familie anlegen, per Einladung beitreten, weiteres Gerät anmelden.
import { api, h, colorPicker, showError, state } from '../core.js';

function goHome() {
  state.me = null;
  location.hash = '#/kalender';
  location.reload();
}

const privacyNote = () => h('p', { class: 'small muted center' },
  'Gespeichert werden nur der Name und die Farbe, die du hier eingibst. Kein Passwort, keine E-Mail-Adresse. ' +
  'Angemeldet bleibst du über ein Cookie auf diesem Gerät.');

export function startView() {
  const form = h('form', { class: 'card stack' },
    h('h2', {}, 'Neue Familie anlegen'),
    h('div', { class: 'field' }, h('label', { for: 'fn' }, 'Name der Familie'),
      h('input', { id: 'fn', name: 'familyName', required: true, maxlength: 60, placeholder: 'z. B. Familie Müller' })),
    h('div', { class: 'field' }, h('label', { for: 'mn' }, 'Dein Name'),
      h('input', { id: 'mn', name: 'name', required: true, maxlength: 40, placeholder: 'z. B. Papa oder Fabian', autocomplete: 'given-name' })),
    h('div', { class: 'field' }, h('label', {}, 'Deine Farbe'), colorPicker()),
    h('button', { type: 'submit', class: 'primary full' }, 'Familie anlegen'),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    try {
      await api('POST', '/api/families', Object.fromEntries(fd));
      goHome();
    } catch (err) { showError(err); }
  });
  return h('div', {},
    h('div', { class: 'hero' }, h('div', { class: 'logo' }, '👪'), h('h1', {}, 'Familienkalender'),
      h('p', { class: 'muted' }, 'Termine und Einkaufslisten für die ganze Familie.')),
    form,
    h('div', { class: 'card small muted' },
      'Du wurdest eingeladen? Öffne einfach den Einladungslink, den du bekommen hast.'),
    privacyNote(),
  );
}

export async function joinView(token) {
  let info;
  try {
    info = await api('GET', '/api/invite/' + encodeURIComponent(token));
  } catch (e) {
    return h('div', { class: 'card center stack' }, h('h2', {}, 'Einladung ungültig'),
      h('p', {}, 'Dieser Einladungslink funktioniert nicht mehr. Bitte frag nach einem neuen Link.'),
      h('a', { class: 'btn', href: '#/' }, 'Zur Startseite'));
  }
  const form = h('form', { class: 'card stack' },
    h('h2', {}, `Einladung zu „${info.familyName}“`),
    state.me ? h('p', { class: 'banner warn' }, 'Achtung: Dieses Gerät ist schon in einer Familie angemeldet. Wenn du beitrittst, wechselst du zur neuen Familie.') : null,
    h('div', { class: 'field' }, h('label', { for: 'jn' }, 'Dein Name'),
      h('input', { id: 'jn', name: 'name', required: true, maxlength: 40, autocomplete: 'given-name' })),
    h('div', { class: 'field' }, h('label', {}, 'Deine Farbe'), colorPicker()),
    h('button', { type: 'submit', class: 'primary full' }, 'Beitreten'),
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('POST', '/api/join', { token, ...Object.fromEntries(new FormData(form)) });
      goHome();
    } catch (err) { showError(err); }
  });
  return h('div', {}, h('div', { class: 'hero' }, h('div', { class: 'logo' }, '👋'), h('h1', {}, 'Willkommen!')), form, privacyNote());
}

export async function deviceLoginView(token) {
  const btn = h('button', { class: 'primary full' }, 'Auf diesem Gerät anmelden');
  btn.addEventListener('click', async () => {
    try {
      await api('POST', '/api/device-login', { token });
      goHome();
    } catch (err) { showError(err); }
  });
  return h('div', {},
    h('div', { class: 'hero' }, h('div', { class: 'logo' }, '📱'), h('h1', {}, 'Weiteres Gerät')),
    h('div', { class: 'card stack' },
      h('p', {}, 'Mit diesem Link meldest du dich als dieselbe Person auf diesem Gerät an. Der Link gilt nur einmal und nur kurz.'),
      btn));
}
