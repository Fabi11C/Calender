// Familie: Mitglieder, Einladungslink, eigenes Profil, weiteres Gerät, Datenschutz.
import { api, h, state, avatar, colorPicker, openDialog, confirmDialog, toast, showError, setTitle, watchChanges, loadMe } from '../core.js';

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
        ? h('button', { class: 'icon ghost', 'aria-label': `${m.name} entfernen`, onclick: async () => {
          if (!(await confirmDialog(`${m.name} entfernen?`, `${m.name} verliert den Zugriff auf alle Daten der Familie.`, 'Entfernen'))) return;
          try { await api('DELETE', '/api/family/members/' + m.id); await refresh(); } catch (e) { showError(e); }
        } }, '✕')
        : null,
    )));

    const editMe = () => {
      const picker = colorPicker(me.color);
      openDialog('Mein Profil', h('div', {},
        h('div', { class: 'field' }, h('label', { for: 'pn' }, 'Name'), h('input', { id: 'pn', name: 'name', value: me.name, required: true, maxlength: 40 })),
        h('div', { class: 'field' }, h('label', {}, 'Farbe'), picker)), {
        onSubmit: async (fd) => { await api('PATCH', '/api/me', Object.fromEntries(fd)); await refresh(); },
      });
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
      try { await api('DELETE', '/api/me'); location.hash = '#/'; location.reload(); } catch (e) { showError(e); }
    };

    const deleteAll = async () => {
      if (!(await confirmDialog('Familie endgültig löschen?', 'Alle Termine, Listen und Mitglieder werden sofort und unwiderruflich gelöscht.', 'Alles löschen'))) return;
      try { await api('DELETE', '/api/family'); location.hash = '#/'; location.reload(); } catch (e) { showError(e); }
    };

    const logout = async () => {
      if (!(await confirmDialog('Auf diesem Gerät abmelden?', 'Ohne einen Geräte-Link von einem anderen angemeldeten Gerät kommst du danach nicht mehr in dein Profil. Erstelle vorher einen Geräte-Link, wenn du später wieder hinein willst.', 'Abmelden'))) return;
      try { await api('POST', '/api/logout'); location.hash = '#/'; location.reload(); } catch (e) { showError(e); }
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
        h('div', { class: 'row' }, avatar(me), h('div', { class: 'grow' }, me.name), h('button', { onclick: editMe }, 'Bearbeiten')),
        h('button', { class: 'full', onclick: deviceLink }, 'Auf weiterem Gerät anmelden'),
        h('button', { class: 'full', onclick: logout }, 'Auf diesem Gerät abmelden')),
      h('section', { class: 'card stack' },
        h('h2', {}, 'Datenschutz'),
        h('p', { class: 'small muted' }, 'Gespeichert werden nur: Namen und Farben der Mitglieder, eure Termine und Einkaufslisten. Keine E-Mail-Adressen, keine Passwörter, keine IP-Adressen. Nur Mitglieder eurer Familie sehen diese Daten.'),
        h('button', { class: 'full danger', onclick: leave }, 'Familie verlassen'),
        me.isOwner ? h('button', { class: 'full danger', onclick: deleteAll }, 'Familie und alle Daten löschen') : null),
    );
  };

  const refresh = async () => { await loadMe(); render(); };
  render();
  watchChanges(refresh);
}
