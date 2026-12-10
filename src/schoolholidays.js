// Schulferien von der OpenHolidays API (https://www.openholidaysapi.org, Daten unter ODbL-Lizenz).
// Abruf höchstens einmal pro Woche (Ferientermine ändern sich selten), nach Fehlern frühestens nach 1 h erneut.
import { json, HttpError } from './http.js';
import { requireMember } from './auth.js';
import { isDate, toDays, addDays } from './recurrence.js';
import { holidaysBetween } from './holidays.js';
import { deadlinesBetween } from './household.js';

const DAY = 86400000;
const REFRESH_EVERY = 7 * DAY;
const RETRY_AFTER = 3600000;

const region = (env) => env.HOLIDAY_REGION || 'DE-BY';

export async function refreshSchoolHolidays(env, { now = Date.now(), force = false } = {}) {
  const r = region(env);
  await env.DB.prepare('INSERT OR IGNORE INTO school_holiday_sources (region) VALUES (?)').bind(r).run();
  const claim = await env.DB.prepare(
    `UPDATE school_holiday_sources SET last_attempt_at = ?1
      WHERE region = ?2 AND (?3 = 1 OR ((fetched_at IS NULL OR fetched_at < ?4) AND (last_attempt_at IS NULL OR last_attempt_at < ?5)))`,
  ).bind(now, r, force ? 1 : 0, now - REFRESH_EVERY, now - RETRY_AFTER).run();
  if (!claim.meta.changes) return { skipped: true };
  try {
    const base = (env.SCHOOL_HOLIDAYS_API || 'https://openholidaysapi.org').replace(/\/$/, '');
    const today = new Date(now).toISOString().slice(0, 10);
    const from = addDays(today, -366);
    const to = addDays(today, 730); // die API erlaubt höchstens drei Jahre pro Abfrage
    const [country] = r.split('-');
    const url = `${base}/SchoolHolidays?countryIsoCode=${country}&subdivisionCode=${encodeURIComponent(r)}&languageIsoCode=DE&validFrom=${from}&validTo=${to}`;
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'familienkalender (privates Familienprojekt)' } });
    if (!res.ok) throw new Error(`OpenHolidays antwortet mit HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Unerwartetes Antwortformat');
    const rows = data
      .filter((x) => isDate(x.startDate) && isDate(x.endDate) && x.endDate >= x.startDate)
      .map((x) => ({
        start: x.startDate, end: x.endDate,
        name: String((x.name || []).find((n) => n.language === 'DE')?.text || x.name?.[0]?.text || 'Ferien').slice(0, 60),
      }));
    if (!rows.length) throw new Error('Keine Ferientermine erhalten');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM school_holidays WHERE region = ?').bind(r),
      ...rows.map((x) => env.DB.prepare('INSERT OR REPLACE INTO school_holidays (region, start_date, end_date, name) VALUES (?, ?, ?, ?)')
        .bind(r, x.start, x.end, x.name)),
      env.DB.prepare('UPDATE school_holiday_sources SET fetched_at = ?, last_error = NULL WHERE region = ?').bind(now, r),
    ]);
    return { stored: rows.length };
  } catch (err) {
    console.error('Schulferien abrufen fehlgeschlagen', err);
    await env.DB.prepare('UPDATE school_holiday_sources SET last_error = ? WHERE region = ?')
      .bind(String(err.message || err).slice(0, 300), r).run();
    return { error: String(err.message || err) };
  }
}

export function registerExtrasRoutes(router) {
  // Feiertage, besondere Tage und Schulferien für einen Zeitraum.
  router.on('GET', '/api/calendar-extras', async (req, env, _p, _ctx, url) => {
    const me = await requireMember(req, env);
    const from = url.searchParams.get('from');
    const to = url.searchParams.get('to');
    if (!isDate(from) || !isDate(to) || to < from || toDays(to) - toDays(from) > 400) throw new HttpError(400, 'Ungültiger Zeitraum');
    await refreshSchoolHolidays(env); // greift nur, wenn die Daten älter als eine Woche sind
    const r = region(env);
    const { results } = await env.DB.prepare(
      'SELECT start_date, end_date, name FROM school_holidays WHERE region = ? AND start_date <= ? AND end_date >= ? ORDER BY start_date',
    ).bind(r, to, from).all();
    const src = await env.DB.prepare('SELECT fetched_at, last_error FROM school_holiday_sources WHERE region = ?').bind(r).first();
    return json({
      region: r,
      holidays: holidaysBetween(from, to),
      deadlines: await deadlinesBetween(env, me.family_id, from, to),
      schoolHolidays: results.map((x) => ({ start: x.start_date, end: x.end_date, name: x.name })),
      schoolHolidaysSource: { name: 'OpenHolidays API', url: 'https://www.openholidaysapi.org', license: 'ODbL', updated: src?.fetched_at || null, error: src?.fetched_at ? null : src?.last_error || null },
    });
  });
}
