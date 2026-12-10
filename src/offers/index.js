// Angebote: täglicher Abruf, Zwischenspeicher in D1, Suche und Abgleich mit Einkaufslisten.
import { json } from '../http.js';
import { requireMember } from '../auth.js';
import { RETAILERS, categoryName, available } from './retailers.js';
import { sampleOffers } from './sample.js';
import { normalize, itemTokens, matchesItem } from './normalize.js';

const HOUR = 3600000;
const MAX_AGE = 24 * HOUR;      // Preise höchstens 24 h anzeigen (Bedingungen der Quelle)
const RETRY_AFTER = HOUR;       // nach einem Fehler frühestens nach 1 h erneut versuchen

export function berlinDay(now = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(now));
}

const useSample = (env) => env.OFFERS_SOURCE === 'beispiel';

// Holt neue Angebote, aber höchstens einmal pro Kalendertag (deutsche Zeit) erfolgreich.
export async function refreshOffers(env, { now = Date.now(), force = false } = {}) {
  const today = berlinDay(now);
  const sample = useSample(env);
  const results = [];
  for (const r of RETAILERS) {
    if (!available(env, r)) {
      results.push({ retailer: r.id, skipped: 'kostenloser Schlüssel nötig' });
      continue;
    }
    const src = await env.DB.prepare('SELECT * FROM offer_sources WHERE retailer = ?').bind(r.id).first();
    if (!force && src?.last_success_day === today && !!src.is_sample === sample) {
      results.push({ retailer: r.id, skipped: 'heute schon abgerufen' });
      continue;
    }
    // Abruf „reservieren“, damit parallele Anfragen nicht doppelt abrufen.
    await env.DB.prepare('INSERT OR IGNORE INTO offer_sources (retailer) VALUES (?)').bind(r.id).run();
    const claim = await env.DB.prepare(
      'UPDATE offer_sources SET last_attempt_at = ?1 WHERE retailer = ?2 AND (?3 = 1 OR last_attempt_at IS NULL OR last_attempt_at < ?4)',
    ).bind(now, r.id, force ? 1 : 0, now - RETRY_AFTER).run();
    if (!claim.meta.changes) {
      results.push({ retailer: r.id, skipped: 'Abruf läuft bereits oder letzter Versuch < 1 h' });
      continue;
    }
    try {
      const offers = sample ? sampleOffers(today, r.id) : await r.fetch(env);
      await storeOffers(env, r.id, offers, now, today, sample);
      results.push({ retailer: r.id, stored: offers.length });
    } catch (err) {
      console.error('Angebote abrufen fehlgeschlagen', r.id, err);
      await env.DB.prepare('UPDATE offer_sources SET last_error = ? WHERE retailer = ?')
        .bind(String(err.message || err).slice(0, 300), r.id).run();
      results.push({ retailer: r.id, error: String(err.message || err) });
    }
  }
  return results;
}

async function storeOffers(env, retailer, offers, now, today, sample) {
  const stmts = [env.DB.prepare('DELETE FROM offers WHERE retailer = ?').bind(retailer)];
  const seen = new Set();
  const rows = offers.filter((o) => !seen.has(o.id) && seen.add(o.id));
  // Mehrere Zeilen pro INSERT (D1 erlaubt max. 100 Parameter pro Anweisung).
  for (let i = 0; i < rows.length; i += 5) {
    const chunk = rows.slice(i, i + 5);
    const sql = 'INSERT INTO offers (id, retailer, name, brand, price, original_price, quantity, unit_price, unit, valid_from, valid_until, valid_until_estimated, category, product_url, search, is_sample, fetched_at, image_url, savings_percentage) VALUES '
      + chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
    const params = chunk.flatMap((o) => [
      `${retailer}:${o.id}`, retailer, o.name, o.brand, o.price, o.originalPrice, o.quantity, o.unitPrice, o.unit,
      o.validFrom, o.validUntil, o.validUntilEstimated ? 1 : 0, o.category, o.productUrl,
      normalize(`${o.name} ${o.brand || ''}`), sample ? 1 : 0, now, o.imageUrl || null, o.savingsPercentage ?? null,
    ]);
    stmts.push(env.DB.prepare(sql).bind(...params));
  }
  stmts.push(env.DB.prepare(
    'UPDATE offer_sources SET last_success_day = ?, last_success_at = ?, last_error = NULL, offer_count = ?, is_sample = ? WHERE retailer = ?',
  ).bind(today, now, rows.length, sample ? 1 : 0, retailer));
  await env.DB.batch(stmts);
}

function offerOut(o, today) {
  const retailer = RETAILERS.find((r) => r.id === o.retailer);
  return {
    id: o.id, retailer: o.retailer, retailerName: retailer?.name || o.retailer,
    name: o.name, brand: o.brand, price: o.price, originalPrice: o.original_price,
    quantity: o.quantity, unitPrice: o.unit_price, unit: o.unit,
    validFrom: o.valid_from, validUntil: o.valid_until, validUntilEstimated: !!o.valid_until_estimated,
    active: !o.valid_from || o.valid_from <= today,
    category: o.category, categoryName: categoryName(o.category), productUrl: o.product_url,
    imageUrl: o.image_url || null,
    savingsPercentage: o.savings_percentage
      ?? (o.original_price > o.price ? Math.round((1 - o.price / o.original_price) * 100) : null),
    sample: !!o.is_sample,
  };
}

// Nur gültige und frische Angebote (nicht abgelaufen, höchstens 24 h alt).
async function currentOffers(env, now = Date.now()) {
  const today = berlinDay(now);
  const { results } = await env.DB.prepare(
    `SELECT * FROM offers WHERE (valid_until IS NULL OR valid_until >= ?1) AND (is_sample = 1 OR fetched_at >= ?2)
      ORDER BY CASE WHEN valid_from <= ?1 THEN 0 ELSE 1 END, valid_from, name`,
  ).bind(today, now - MAX_AGE).all();
  return results.map((o) => offerOut(o, today));
}

// Kleiner Zwischenspeicher im Worker-Speicher, damit die Einkaufsliste nicht jedes Mal alle Angebote liest.
let memo = { key: null, offers: [] };
async function cachedOffers(env) {
  const { results } = await env.DB.prepare('SELECT retailer, last_success_at FROM offer_sources').all();
  const key = results.map((r) => `${r.retailer}:${r.last_success_at}`).join('|') + '|' + berlinDay() + '|' + Math.floor(Date.now() / HOUR);
  if (memo.key !== key) {
    const offers = await currentOffers(env);
    memo = { key, offers: offers.map((o) => ({ ...o, _search: normalize(`${o.name} ${o.brand || ''}`) })) };
  }
  return memo.offers;
}

// Ergänzt offene Einkaufsartikel um passende Angebote (max. 3 je Artikel).
// markets: Liste der Märkte, die die Person ausgewählt hat (leer = alle).
export async function enrichItemsWithOffers(env, items, markets = []) {
  const open = items.filter((i) => !i.checked);
  if (!open.length) return items;
  const all = await cachedOffers(env);
  const offers = markets.length ? all.filter((o) => markets.includes(o.retailer)) : all;
  if (!offers.length) return items;
  for (const item of open) {
    const tokens = itemTokens(item.name);
    const hits = offers.filter((o) => matchesItem(tokens, o._search));
    if (hits.length) {
      hits.sort((a, b) => (b.active - a.active) || (a.price - b.price));
      item.offers = hits.slice(0, 3).map(({ _search, ...o }) => o);
    }
  }
  return items;
}

async function sourcesStatus(env, now = Date.now()) {
  const { results } = await env.DB.prepare('SELECT * FROM offer_sources').all();
  return RETAILERS.map((r) => {
    const s = results.find((x) => x.retailer === r.id) || {};
    return {
      id: r.id, name: r.name, note: r.note || null,
      attribution: r.attribution,
      available: available(env, r),
      needsKey: !available(env, r),
      lastUpdate: s.last_success_at || null,
      fresh: !!s.last_success_at && (s.is_sample === 1 || now - s.last_success_at < MAX_AGE),
      sample: s.is_sample === 1,
      error: s.last_error || null,
      count: s.offer_count || 0,
    };
  });
}

export function registerOfferRoutes(router) {
  router.on('GET', '/api/offers', async (req, env, _p, _ctx, url) => {
    await requireMember(req, env); // nur für Mitglieder, die App ist kein offener Datenfeed
    await refreshOffers(env);      // greift nur, wenn heute noch nicht erfolgreich abgerufen
    const q = normalize(url.searchParams.get('q') || '').slice(0, 60);
    const category = url.searchParams.get('category') || '';
    const retailer = url.searchParams.get('retailer') || '';
    let offers = await currentOffers(env);
    if (retailer) offers = offers.filter((o) => o.retailer === retailer);
    // Kategorien des gewählten Markts (vor Kategorie- und Suchfilter)
    const categories = [...new Map(offers.map((o) => [o.category, o.categoryName])).entries()]
      .map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    if (category) offers = offers.filter((o) => o.category === category);
    if (q) {
      const words = q.split(' ').filter(Boolean);
      offers = offers.filter((o) => {
        const s = normalize(`${o.name} ${o.brand || ''} ${o.categoryName}`);
        return words.every((w) => s.includes(w));
      });
    }
    return json({ sources: await sourcesStatus(env), categories, offers: offers.slice(0, 300), total: offers.length });
  });
}

// Für den Cron-Trigger (einmal täglich).
export async function scheduledRefresh(env) {
  const res = await refreshOffers(env);
  console.log('Angebote aktualisiert', JSON.stringify(res));
  return res;
}
