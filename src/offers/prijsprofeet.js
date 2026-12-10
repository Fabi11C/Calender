// Datenquelle: PrijsProfeet Supermarkt-API (https://www.prijsprofeet.de/api).
// Bedingungen (Stand 12/2026): Abruf der laufenden Angebote über /products erlaubt,
// Preise max. 24 h zwischenspeichern, Quellenangabe „Angebote über PrijsProfeet“ mit Link Pflicht.
// Der optionale API-Schlüssel (Secret PRIJSPROFEET_API_KEY) bleibt auf dem Server.

const PAGE_SIZE = 100; // Höchstwert der API
const MAX_PAGES = 20;

export async function fetchPrijsProfeet(env, retailerId) {
  const base = (env.OFFERS_API_BASE || 'https://www.prijsprofeet.de/api/v1').replace(/\/$/, '');
  const headers = { accept: 'application/json', 'user-agent': 'familienkalender (privates Familienprojekt)' };
  if (env.PRIJSPROFEET_API_KEY) headers['X-API-Key'] = env.PRIJSPROFEET_API_KEY;
  const all = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${base}/products?retailer=${encodeURIComponent(retailerId)}&page_size=${PAGE_SIZE}&page=${page}`;
    const res = await fetch(url, { headers });
    if (res.status === 401) throw new Error('Für diesen Markt ist ein kostenloser PrijsProfeet-Schlüssel nötig');
    if (!res.ok) throw new Error(`PrijsProfeet antwortet mit HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data.products)) throw new Error('Unerwartetes Antwortformat');
    all.push(...data.products);
    if (data.products.length < PAGE_SIZE || all.length >= (data.total ?? 0)) break;
  }
  return all.map((p) => ({
    id: String(p.product_id),
    name: String(p.name || '').slice(0, 200),
    brand: p.brand ? String(p.brand).slice(0, 100) : null,
    price: typeof p.price === 'number' ? p.price : null,
    originalPrice: typeof p.original_price === 'number' ? p.original_price : null,
    quantity: p.quantity ? String(p.quantity).slice(0, 50) : null,
    unitPrice: typeof p.unit_price === 'number' ? p.unit_price : null,
    unit: p.unit ? String(p.unit).slice(0, 20) : null,
    validFrom: p.valid_from || null,
    validUntil: p.valid_until || null,
    validUntilEstimated: !!p.valid_until_estimated,
    category: p.unified_category || null,
    productUrl: typeof p.product_url === 'string' && p.product_url.startsWith('https://') ? p.product_url : null,
    // Produktfotos liegen bei der Kette selbst; wir speichern nur den Link (Bedingungen von PrijsProfeet).
    imageUrl: typeof p.image_url === 'string' && p.image_url.startsWith('https://') ? p.image_url.slice(0, 500) : null,
    savingsPercentage: typeof p.savings_percentage === 'number' && p.savings_percentage > 0 && p.savings_percentage < 100 ? p.savings_percentage : null,
  })).filter((o) => o.name && o.price !== null);
}
