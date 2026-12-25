import {
  buildLotsFromLiveData,
  callPlacesApi,
  detectChainBrand,
  fetchTdxCityAvailability,
  haversineMeters,
  inferParkingSpecs,
  jsonResponse,
  matchLiveParkingRecord,
  nearestTdxCity,
  toLatLng,
} from '../../_lib/parking.js';

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const center = toLatLng(body?.center);
  if (!center) {
    return jsonResponse({ error: '請提供有效的目的地經緯度座標。' }, 400);
  }

  const radius = Math.min(Math.max(Number(body?.radiusMeters) || 1200, 200), 5000);

  const parkingFieldMask = [
    'places.id',
    'places.displayName',
    'places.formattedAddress',
    'places.location',
    'places.businessStatus',
    'places.currentOpeningHours.openNow',
    'places.regularOpeningHours.weekdayDescriptions',
    'places.rating',
    'places.userRatingCount',
    'places.googleMapsUri',
    'places.evChargeOptions.connectorCount',
    'places.parkingOptions',
  ].join(',');

  try {
    const city = nearestTdxCity(center.latitude, center.longitude);

    // Fetch live TDX / City Open Data (primary) + optional Google Places Nearby (never consumes SearchText quota)
    const [liveResult, nearbyResp] = await Promise.all([
      fetchTdxCityAvailability(env, city.code).catch(() => ({
        source: 'none',
        sourceLabel: '無即時車位資訊',
        configured: false,
        cityCode: city.code,
        items: [],
        fetchedAt: null,
      })),
      callPlacesApi(env, {
        url: 'https://places.googleapis.com/v1/places:searchNearby',
        fieldMask: parkingFieldMask,
        body: {
          includedTypes: ['parking'],
          maxResultCount: 20,
          rankPreference: 'DISTANCE',
          languageCode: 'zh-TW',
          regionCode: 'TW',
          locationRestriction: {
            circle: { center, radius },
          },
        },
      }).catch(() => ({ places: [] })),
    ]);

    const lots = [];
    for (const place of nearbyResp?.places || []) {
      if (!place?.id || !place?.location) continue;
      const lat = place.location.latitude;
      const lng = place.location.longitude;
      const straightMeters = haversineMeters(center.latitude, center.longitude, lat, lng);
      const name = place.displayName?.text || '未命名停車場';
      const address = place.formattedAddress || '';
      const brand = detectChainBrand(name, address);
      const inferred = inferParkingSpecs(name, brand);
      const liveMatch = matchLiveParkingRecord(name, lat, lng, liveResult.items);

      const walkingMeters = Math.round(straightMeters * 1.25);
      const walkingMinutes = Math.max(1, Math.round(walkingMeters / 75));
      const placesEv = Number(place.evChargeOptions?.connectorCount || 0);
      const evConnectors = Math.max(placesEv, Number(liveMatch?.evCount || 0));
      const hasOfficialRate =
        liveMatch?.weekdayRatePerHour != null || liveMatch?.holidayRatePerHour != null;

      lots.push({
        id: place.id,
        name,
        address,
        lat,
        lng,
        brand,
        walkingMeters,
        walkingMinutes,
        isOpenNow: place.currentOpeningHours?.openNow ?? null,
        businessStatus: place.businessStatus || 'OPERATIONAL',
        openingHours: place.regularOpeningHours?.weekdayDescriptions || [],
        rating: typeof place.rating === 'number' ? place.rating : null,
        userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : 0,
        googleMapsUri:
          place.googleMapsUri ||
          `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`,
        parkingType: liveMatch?.parkingTypeHint || inferred.parkingType,
        heightLimitCm: inferred.heightLimitCm,
        weekdayRatePerHour: liveMatch?.weekdayRatePerHour ?? inferred.weekdayRatePerHour,
        holidayRatePerHour: liveMatch?.holidayRatePerHour ?? inferred.holidayRatePerHour,
        dailyMaxWeekday: inferred.dailyMaxWeekday,
        dailyMaxHoliday: inferred.dailyMaxHoliday,
        rateNote: liveMatch?.rateNote || '',
        rateSource: hasOfficialRate ? liveResult.source : 'reference',
        availableSpaces: liveMatch?.availableSpaces ?? -1,
        totalSpaces: liveMatch?.totalSpaces ?? -1,
        availabilityUpdatedAt: liveMatch?.updatedAt || null,
        hasEvCharging: evConnectors > 0,
        evConnectorCount: evConnectors,
        supportsOnlinePayment: inferred.supportsOnlinePayment,
        paymentUrl: inferred.paymentUrl,
      });
    }

    // Add all nearby TDX / City Open Data lots (including Dodohome / Taiwan Parking / 24TPS & public lots)
    const directLiveLots = buildLotsFromLiveData(center, radius, liveResult, lots);
    lots.push(...directLiveLots);

    lots.sort((a, b) => a.walkingMeters - b.walkingMeters);

    return jsonResponse({
      lots: lots.slice(0, 60),
      city: city.label,
      tdxConfigured: Boolean(liveResult.configured),
      liveSourceLabel: liveResult.sourceLabel || '',
      tdxFetchedAt: liveResult.fetchedAt,
    });
  } catch (err) {
    return jsonResponse({ error: err.message }, err.status || 502);
  }
}
