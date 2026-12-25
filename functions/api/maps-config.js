import { jsonResponse } from '../_lib/parking.js';

/**
 * Exposes public browser-only Google Maps Client Key (HTTP-referrer restricted)
 * so Cloudflare Workers deployments work whether the key is configured as a
 * Build Variable OR a Runtime Variable / Secret. Never exposes GOOGLE_MAPS_API_KEY.
 */
export async function onRequestGet({ env }) {
  return jsonResponse({
    apiKey: env?.VITE_GOOGLE_MAPS_API_KEY || env?.GOOGLE_MAPS_CLIENT_KEY || '',
    mapId: env?.VITE_GOOGLE_MAPS_MAP_ID || env?.GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
  });
}
