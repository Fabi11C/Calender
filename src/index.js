// Einstiegspunkt des Workers: API unter /api/*, alles andere sind statische Dateien (PWA).
import { Router, HttpError, json } from './http.js';
import { checkOrigin } from './auth.js';
import { registerFamilyRoutes } from './families.js';
import { registerListRoutes } from './lists.js';
import { registerEventRoutes } from './events.js';
import { registerOfferRoutes, enrichItemsWithOffers, scheduledRefresh } from './offers/index.js';
import { setItemEnricher } from './lists.js';
import { registerExtrasRoutes, refreshSchoolHolidays } from './schoolholidays.js';
import { registerHouseholdRoutes } from './household.js';

const router = new Router();
registerFamilyRoutes(router);
registerListRoutes(router);
registerEventRoutes(router);
registerOfferRoutes(router);
registerExtrasRoutes(router);
registerHouseholdRoutes(router);
setItemEnricher(enrichItemsWithOffers);

async function handleApi(request, env, ctx) {
  const url = new URL(request.url);
  try {
    checkOrigin(request);
    const found = router.match(request.method, url.pathname);
    if (!found) throw new HttpError(404, 'Nicht gefunden');
    if (found === 'method') throw new HttpError(405, 'Methode nicht erlaubt');
    return await found.handler(request, env, found.params, ctx, url);
  } catch (err) {
    if (err instanceof HttpError) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: 'Interner Fehler' }, 500);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handleApi(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
  // Cron-Trigger: einmal täglich Angebote abrufen (siehe wrangler.jsonc).
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(Promise.all([scheduledRefresh(env), refreshSchoolHolidays(env)]));
  },
};
