// Familie: Mitglieder, Einladungslink, eigenes Konto, weiteres Gerät, Datenschutz.
import { api, h, state, avatar, colorPicker, openDialog, confirmDialog, toast, showError, setTitle, watchChanges, loadMe, restart, recoveryCodeBox } from '../core.js';

async function share(url, title) {
  if (navigator.share) {
    try { await navigator.share({ title, url }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link kopiert');
  } catch {
    openDialog('Link', h('input', { value: url, readonly: true, onfocus: (e) => e.target.select() }));
  }
}

export async function familyView(root) {
  const render = () => {
    const { me, family, members } = state;
    setTitle(family.name);
    const inviteUrl = `${location.origin}/#/einladung/${family.inviteToken}`;

    const memberList = h('ul', { class: 'list' }, members.map((m) => h('li', {},
      avatar(m),
      h('div', { class: 'grow' }, h('div', {}, m.name, m.id === me.id ? ' (du)' : ''),
        m.isOwner ? h('div', { class: 'small muted' }, 'hat die Familie angelegt') : null),
      me.isOwner && m.id !== me.id
        ? h('button', { class: 'icon ghost', 'aria-label': `Passwort-Link für ${m.name}`, title: 'Passwort vergessen? Link zum Zurücksetzen', onclick: () => resetLink(m) }, '🔑')
        : null,
      me.isOwner && m.id !== me.id
        ? h('button', { class: 'icon ghost', 'aria-label': `${m.name} entfernen`, onclick: async () => {
          if (!(await confirmDialog(`${m.name} entfernen?`, `${m.name} verliert den Zugriff auf alle Daten der Familie.`, 'Entfernen'))) return;
          try { await api('DELETE', '/api/family/members/' + m.id); await refresh(); } catch (e) { showError(e); }
        } }, '✕')
        : null,
    )));

    const editMe = () => {
      const picker = colorPicker(me.color);
      openDialog('Mein Profil', h('div', {},
        h('div', { class: 'field' }, h('label', { for: 'pn' }, 'Benutzername (sehen alle in der Familie)'), h('input', { id: 'pn', name: 'name', value: me.name, required: true, maxlength: 40 })),
        h('div', { class: 'field' }, h('label', {}, 'Farbe'), picker)), {
        onSubmit: async (fd) => { await api('PATCH', '/api/me', Object.fromEntries(fd)); await refresh(); },
      });
    };

    const editCredentials = () => openDialog('E-Mail und Passwort', h('div', {},
      h('div', { class: 'field' }, h('label', { for: 'ce' }, 'E-Mail-Adresse (nur für dich sichtbar)'),
        h('input', { id: 'ce', name: 'email', type: 'email', value: me.email || '', required: true, maxlength: 200, autocomplete: 'email' })),
      h('div', { class: 'field' }, h('label', { for: 'cn' }, 'Neues Passwort (leer lassen = unverändert)'),
        h('input', { id: 'cn', name: 'newPassword', type: 'password', minlength: 8, maxlength: 200, autocomplete: 'new-password' })),
      me.hasPassword ? h('div', { class: 'field' }, h('label', { for: 'cc' }, 'Aktuelles Passwort zur Bestätigung'),
        h('input', { id: 'cc', name: 'currentPassword', type: 'password', required: true, maxlength: 200, autocomplete: 'current-password' })) : null,
      h('p', { class: 'small muted' }, 'Nach einem neuen Passwort wirst du auf allen anderen Geräten abgemeldet.')), {
      onSubmit: async (fd) => {
        await api('PUT', '/api/me/credentials', Object.fromEntries(fd));
        await refresh();
        toast('Gespeichert');
      },
    });

    const newRecoveryCode = () => openDialog('Neuer Wiederherstellungscode', h('div', {},
      h('p', { class: 'small muted' }, 'Mit dem Code setzt du ein vergessenes Passwort selbst zurück. Ein neuer Code macht den alten ungültig.'),
      h('div', { class: 'field' }, h('label', { for: 'rp' }, 'Dein Passwort zur Bestätigung'),
        h('input', { id: 'rp', name: 'currentPassword', type: 'password', required: true, maxlength: 200, autocomplete: 'current-password' }))), {
      submitLabel: 'Code erstellen',
      onSubmit: async (fd) => {
        const { recoveryCode } = await api('POST', '/api/me/recovery-code', Object.fromEntries(fd));
        await loadMe();
        render();
        openDialog('Dein neuer Wiederherstellungscode', h('div', { class: 'stack' },
          recoveryCodeBox(recoveryCode),
          h('p', { class: 'small muted' }, 'Speichere ihn jetzt (Screenshot, Passwort-Manager oder Papier). Er wird nur dieses eine Mal angezeigt.')));
        return false; // der Dialog zeigt jetzt den Code
      },
    });

    const resetLink = async (m) => {
      try {
        const { token, minutes } = await api('POST', `/api/family/members/${m.id}/reset-link`);
        const url = `${location.origin}/#/passwort/${token}`;
        openDialog(`Neues Passwort für ${m.name}`, h('div', { class: 'stack' },
          h('p', {}, `Schick ${m.name} diesen Link. Damit kann ${m.name} ein neues Passwort festlegen. Er gilt ${minutes} Minuten und nur einmal.`),
          h('input', { value: url, readonly: true, onfocus: (e) => e.target.select() }),
          h('button', { type: 'button', class: 'full', onclick: () => share(url, 'Passwort zurücksetzen') }, 'Teilen / Kopieren')));
      } catch (e) { showError(e); }
    };

    const renameFamily = () => openDialog('Familie umbenennen',
      h('div', { class: 'field' }, h('label', { for: 'fnn' }, 'Name'), h('input', { id: 'fnn', name: 'name', value: family.name, required: true, maxlength: 60 })), {
        onSubmit: async (fd) => { await api('PATCH', '/api/family', { name: fd.get('name') }); await refresh(); },
      });

    const newInvite = async () => {
      if (!(await confirmDialog('Neuen Einladungslink erstellen?', 'Der bisherige Link funktioniert danach nicht mehr. Wer schon Mitglied ist, bleibt es.', 'Neuer Link'))) return;
      try { await api('POST', '/api/family/invite'); await refresh(); toast('Neuer Link erstellt'); } catch (e) { showError(e); }
    };

    const deviceLink = async () => {
      try {
        const { token, minutes } = await api('POST', '/api/me/device-link');
        const url = `${location.origin}/#/geraet/${token}`;
        openDialog('Weiteres Gerät anmelden', h('div', { class: 'stack' },
          h('p', {}, `Öffne diesen Link auf deinem anderen Gerät. Er gilt ${minutes} Minuten und nur einmal. Gib ihn nicht weiter, sonst kann jemand als du angemeldet werden.`),
          h('input', { value: url, readonly: true, onfocus: (e) => e.target.select() }),
          h('button', { type: 'button', class: 'full', onclick: () => share(url, 'Anmeldelink') }, 'Teilen / Kopieren')));
      } catch (e) { showError(e); }
    };

    const leave = async () => {
      const last = members.length === 1;
      if (!(await confirmDialog('Familie verlassen?', last
        ? 'Du bist das letzte Mitglied. Dabei werden alle Daten der Familie endgültig gelöscht.'
        : 'Dein Profil wird gelöscht und du verlierst den Zugriff auf die Daten der Familie.', 'Verlassen'))) return;
      try { await api('DELETE', '/api/me'); restart('#/'); } catch (e) { showError(e); }
    };

    const deleteAll = async () => {
      if (!(await confirmDialog('Familie endgültig löschen?', 'Alle Termine, Listen und Mitglieder werden sofort und unwiderruflich gelöscht.', 'Alles löschen'))) return;
      try { await api('DELETE', '/api/family'); restart('#/'); } catch (e) { showError(e); }
    };

    const logout = async () => {
      if (!(await confirmDialog('Auf diesem Gerät abmelden?', 'Du kannst dich jederzeit wieder mit E-Mail und Passwort anmelden.', 'Abmelden'))) return;
      try { await api('POST', '/api/logout'); restart('#/'); } catch (e) { showError(e); }
    };

    root.replaceChildren(
      h('section', { class: 'card' },
        h('div', { class: 'row' }, h('h2', { class: 'grow' }, 'Mitglieder'),
          me.isOwner ? h('button', { class: 'ghost small', onclick: renameFamily }, 'Umbenennen') : null),
        memberList),
      h('section', { class: 'card stack' },
        h('h2', {}, 'Jemanden einladen'),
        h('p', { class: 'small muted' }, 'Wer diesen Link öffnet, kann der Familie beitreten. Teile ihn nur mit Familienmitgliedern.'),
        h('button', { class: 'primary full', onclick: () => share(inviteUrl, `Einladung: ${family.name}`) }, 'Einladungslink teilen'),
        me.isOwner ? h('button', { class: 'full', onclick: newInvite }, 'Link erneuern') : null),
      h('section', { class: 'card stack' },
        h('h2', {}, 'Ich'),
        h('div', { class: 'row' }, avatar(me), h('div', { class: 'grow' }, h('div', {}, me.name), h('div', { class: 'small muted' }, me.email || 'noch keine E-Mail hinterlegt')),
          h('button', { onclick: editMe }, 'Bearbeiten')),
        h('button', { class: 'full' + (me.hasPassword ? '' : ' primary'), onclick: editCredentials }, me.hasPassword ? 'E-Mail oder Passwort ändern' : 'E-Mail und Passwort festlegen'),
        me.hasRecoveryCode ? null : h('p', { class: 'banner warn' }, 'Du hast noch keinen Wiederherstellungscode. Ohne ihn kannst du ein vergessenes Passwort nicht selbst zurücksetzen.'),
        h('button', { class: 'full' + (me.hasRecoveryCode ? '' : ' primary'), onclick: newRecoveryCode }, 'Neuen Wiederherstellungscode erstellen'),
        h('button', { class: 'full', onclick: deviceLink }, 'Auf weiterem Gerät anmelden'),
        h('button', { class: 'full', onclick: logout }, 'Auf diesem Gerät abmelden')),
      h('section', { class: 'card stack' },
        h('h2', {}, 'Datenschutz'),
        h('p', { class: 'small muted' }, 'Gespeichert werden nur: Benutzernamen und Farben, eure Termine und Einkaufslisten sowie für jedes Konto die E-Mail-Adresse (nur zur Anmeldung, für andere unsichtbar) und das Passwort als Hash, also nicht lesbar. Keine IP-Adressen. Nur Mitglieder eurer Familie sehen eure Daten.'),
        h('button', { class: 'full danger', onclick: leave }, 'Familie verlassen'),
        me.isOwner ? h('button', { class: 'full danger', onclick: deleteAll }, 'Familie und alle Daten löschen') : null),
    );
  };

  const refresh = async () => { await loadMe(); render(); };
  render();
  watchChanges(refresh, root);
}
