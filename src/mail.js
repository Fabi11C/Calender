// E-Mail-Versand über Cloudflare Email Service (Binding "EMAIL").
// Voraussetzungen (siehe ANLEITUNG.md): eigene Domain bei Cloudflare, für E-Mail-Versand freigeschaltet,
// und die Variable MAIL_FROM (z. B. "kalender@deine-domain.de").
// Im kostenlosen Workers-Tarif kommen Mails nur bei bestätigten Empfängeradressen an.

export function mailEnabled(env) {
  return !!(env.EMAIL && env.MAIL_FROM);
}

export async function sendMail(env, { to, subject, text, html }) {
  if (!mailEnabled(env)) throw new Error('E-Mail-Versand ist nicht eingerichtet');
  try {
    return await env.EMAIL.send({
      from: { email: env.MAIL_FROM, name: 'Familienkalender' },
      to,
      subject,
      text,
      html,
    });
  } catch (err) {
    // Fehler nur protokollieren (ohne Empfängeradresse), der Aufrufer entscheidet über die Antwort.
    console.error('E-Mail-Versand fehlgeschlagen:', err?.code || '', err?.message || err);
    throw err;
  }
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function resetMail({ name, url, minutes }) {
  const text = `Hallo ${name},

du hast ein neues Passwort für den Familienkalender angefordert.
Öffne diesen Link, um ein neues Passwort festzulegen (gültig ${minutes} Minuten, nur einmal):

${url}

Wenn du das nicht warst, kannst du diese E-Mail ignorieren. Dein Passwort bleibt dann unverändert.
`;
  const html = `<p>Hallo ${escapeHtml(name)},</p>
<p>du hast ein neues Passwort für den Familienkalender angefordert.</p>
<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 16px;background:#2f6fde;color:#fff;border-radius:8px;text-decoration:none">Neues Passwort festlegen</a></p>
<p>Der Link gilt ${minutes} Minuten und nur einmal.</p>
<p style="color:#667085">Wenn du das nicht warst, kannst du diese E-Mail ignorieren. Dein Passwort bleibt dann unverändert.</p>`;
  return { subject: 'Neues Passwort für den Familienkalender', text, html };
}
