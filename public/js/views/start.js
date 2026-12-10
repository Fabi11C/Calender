// Begrüßung: anmelden, Familie anlegen, per Einladung beitreten, weiteres Gerät, Passwort zurücksetzen.
import { api, h, colorPicker, showError, state, restart, fill, openDialog } from '../core.js';

function goHome() {
  restart('#/kalender');
}

const privacyNote = () => h('p', { class: 'small muted center' },
  'Deine E-Mail-Adresse dient nur zur Anmeldung und ist für andere unsichtbar. ' +
  'Das Passwort wird nur verschlüsselt (als Hash) gespeichert. Deine Familie sieht deinen Benutzernamen und deine Farbe.');

const field = (id, label, input) => h('div', { class: 'field' }, h('label', { for: id }, label), input);
const emailField = () => field('em', 'E-Mail-Adresse', h('input', { id: 'em', name: 'email', type: 'email', required: true, maxlength: 200, autocomplete: 'email', inputmode: 'email' }));
const newPasswordField = () => field('pw', 'Passwort (mind. 8 Zeichen)', h('input', { id: 'pw', name: 'password', type: 'password', required: true, minlength: 8, maxlength: 200, autocomplete: 'new-password' }));
const usernameField = () => field('un', 'Benutzername (sehen alle in der Familie)', h('input', { id: 'un', name: 'name', required: true, maxlength: 40, autocomplete: 'nickname', placeholder: 'z. B. Papa oder Fabian' }));

function submitTo(form, path, extra = {}) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      await api('POST', path, { ...extra, ...Object.fromEntries(new FormData(form)) });
      goHome();
    } catch (err) { showError(err); } finally { btn.disabled = false; }
  });
  return form;
}

function forgotPassword() {
  const loginMail = document.getElementById('em')?.value || '';
  const result = h('div', {});
  openDialog('Passwort vergessen', h('div', {},
    h('p', { class: 'small muted' }, 'Gib die E-Mail-Adresse deines Kontos ein. Wir schicken dir einen Link, mit dem du ein neues Passwort festlegen kannst.'),
    field('fm', 'E-Mail-Adresse', h('input', { id: 'fm', name: 'email', type: 'email', required: true, maxlength: 200, autocomplete: 'email', value: loginMail })),
    result), {
    submitLabel: 'Link schicken',
    onSubmit: async (fd) => {
      try {
        const r = await api('POST', '/api/password-forgot', { email: fd.get('email') });
        fill(result, h('p', { class: 'banner' , role: 'status' }, '✉️ ', r.message));
      } catch (e) {
        fill(result, h('p', { class: 'banner warn', role: 'status' }, e.message));
      }
      return false; // Dialog offen lassen, damit die Meldung lesbar ist
    },
  });
}

export function startView() {
  let mode = 'login';
  const body = h('div', {});
  const seg = h('div', { class: 'seg', role: 'tablist' });

  const loginForm = () => submitTo(h('form', { class: 'card stack' },
    h('h2', {}, 'Anmelden'),
    emailField(),
    field('lp', 'Passwort', h('input', { id: 'lp', name: 'password', type: 'password', required: true, maxlength: 200, autocomplete: 'current-password' })),
    h('button', { type: 'submit', class: 'primary full' }, 'Anmelden'),
    h('button', { type: 'button', class: 'ghost full', onclick: forgotPassword }, 'Passwort vergessen?'),
  ), '/api/login');

  const createForm = () => submitTo(h('form', { class: 'card stack' },
    h('h2', {}, 'Neue Familie anlegen'),
    field('fn', 'Name der Familie', h('input', { id: 'fn', name: 'familyName', required: true, maxlength: 60, placeholder: 'z. B. Familie Müller' })),
    emailField(),
    newPasswordField(),
    usernameField(),
    h('div', { class: 'field' }, h('label', {}, 'Deine Farbe'), colorPicker()),
    h('button', { type: 'submit', class: 'primary full' }, 'Familie anlegen'),
    h('p', { class: 'small muted' }, 'Du wurdest eingeladen? Dann öffne einfach den Einladungslink, den du bekommen hast.'),
  ), '/api/families');

  const render = () => {
    fill(seg, [['login', 'Anmelden'], ['create', 'Neue Familie']].map(([k, l]) =>
      h('button', { type: 'button', 'aria-pressed': String(mode === k), onclick: () => { mode = k; render(); } }, l)));
    fill(body, mode === 'login' ? loginForm() : createForm());
  };
  render();
  return h('div', {},
    h('div', { class: 'hero' }, h('div', { class: 'logo' }, '👪'), h('h1', {}, 'Familienkalender'),
      h('p', { class: 'muted' }, 'Termine und Einkaufslisten für die ganze Familie.')),
    seg, body, privacyNote());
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
  const form = submitTo(h('form', { class: 'card stack' },
    h('h2', {}, `Einladung zu „${info.familyName}“`),
    state.me ? h('p', { class: 'banner warn' }, 'Achtung: Dieses Gerät ist schon angemeldet. Wenn du beitrittst, wechselst du zum neuen Konto.') : null,
    h('p', { class: 'small muted' }, 'Lege dein Konto an:'),
    emailField(),
    newPasswordField(),
    usernameField(),
    h('div', { class: 'field' }, h('label', {}, 'Deine Farbe'), colorPicker()),
    h('button', { type: 'submit', class: 'primary full' }, 'Konto anlegen und beitreten'),
    h('p', { class: 'small muted' }, 'Schon Mitglied? ', h('a', { href: '#/' }, 'Hier anmelden')),
  ), '/api/join', { token });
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

export function resetView(token) {
  const form = h('form', { class: 'card stack' },
    h('h2', {}, 'Neues Passwort festlegen'),
    newPasswordField(),
    field('pw2', 'Passwort wiederholen', h('input', { id: 'pw2', name: 'repeat', type: 'password', required: true, minlength: 8, maxlength: 200, autocomplete: 'new-password' })),
    h('button', { type: 'submit', class: 'primary full' }, 'Passwort speichern und anmelden'));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    if (fd.get('password') !== fd.get('repeat')) return showError(new Error('Die Passwörter stimmen nicht überein'));
    try {
      await api('POST', '/api/password-reset', { token, password: fd.get('password') });
      goHome();
    } catch (err) { showError(err); }
  });
  return h('div', {}, h('div', { class: 'hero' }, h('div', { class: 'logo' }, '🔑'), h('h1', {}, 'Passwort zurücksetzen')), form,
    h('p', { class: 'small muted center' }, 'Danach bist du auf allen anderen Geräten abgemeldet.'));
}
