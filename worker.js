import { onRequestGet as handleHealth } from './functions/api/health.js';
import { onRequestGet as handleMapsConfig } from './functions/api/maps-config.js';
import { onRequestPost as handleAutocomplete } from './functions/api/places/autocomplete.js';
import { onRequestPost as handlePlacesSearch } from './functions/api/places/search.js';
import { onRequestGet as handlePlaceDetails } from './functions/api/places/[placeId].js';
import { onRequestPost as handleParkingSearch } from './functions/api/parking/search.js';
import { onRequestPost as handleSyncOperators } from './functions/api/sync/operators.js';
import { jsonResponse, runOperatorAndTdxSync } from './functions/_lib/parking.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health' && request.method === 'GET') {
      return handleHealth({ request, env });
    }
    if (pathname === '/api/maps-config' && request.method === 'GET') {
      return handleMapsConfig({ request, env });
    }
    if (pathname === '/api/places/autocomplete' && request.method === 'POST') {
      return handleAutocomplete({ request, env });
    }
    if (pathname === '/api/places/search' && request.method === 'POST') {
      return handlePlacesSearch({ request, env });
    }
    if (pathname.startsWith('/api/places/') && request.method === 'GET') {
      const placeId = decodeURIComponent(pathname.slice('/api/places/'.length));
      if (placeId && !placeId.includes('/')) {
        return handlePlaceDetails({ request, env, params: { placeId } });
      }
    }
    if (pathname === '/api/parking/search' && request.method === 'POST') {
      return handleParkingSearch({ request, env });
    }
    if (pathname === '/api/sync/operators' && request.method === 'POST') {
      return handleSyncOperators({ request, env });
    }
    if (pathname.startsWith('/api/')) {
      return jsonResponse({ error: 'Not Found' }, 404);
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response('Static assets binding missing.', { status: 500 });
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runOperatorAndTdxSync(env));
  },
};
