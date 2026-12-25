/**
 * Node.js / Express Sync Service — re-exports the shared pure-JS TDX v1 +
 * Taiwan City Open Data live availability engine from `functions/_lib/parking.js`
 * so local dev, Cloud Run, Cloudflare Pages, and Cloudflare Workers behave identically.
 */
export {
  OPERATOR_SOURCES,
  TDX_CITIES,
  detectChainBrand,
  inferParkingSpecs,
  haversineMeters,
  nearestTdxCity,
  matchLiveParkingRecord,
  matchTdxAvailability,
  parseHourlyRatesFromText,
  tw97ToWgs84,
  buildLotsFromLiveData,
  geocodeTaiwanDestination,
} from '../functions/_lib/parking.js';

import {
  fetchTdxCityAvailability as edgeFetchAvailability,
  runOperatorAndTdxSync as edgeRunSync,
} from '../functions/_lib/parking.js';

export async function fetchTdxCityAvailability(cityCode) {
  return edgeFetchAvailability(process.env, cityCode);
}

export async function runOperatorAndTdxSync() {
  return edgeRunSync(process.env);
}
