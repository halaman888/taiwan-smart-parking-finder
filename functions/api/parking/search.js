import {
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
  const brandHint = typeof body?.brand === 'string' ? body.brand : 'all';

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

  const chainQueryMap = {
    dodohome: '嘟嘟房 停車場',
    'taiwan-parking': '台灣聯通 停車場',
    '24tps': '24TPS 永固 便利停車',
    all: '嘟嘟房 台灣聯通 24TPS 停車場',
  };
  const chainTextQuery = chainQueryMap[brandHint] || chainQueryMap.all;

  try {
    const city = nearestTdxCity(center.latitude, center.longitude);

    const [nearbyResp, chainResp, liveResult] = await Promise.all([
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
      }),
      callPlacesApi(env, {
        url: 'https://places.googleapis.com/v1/places:searchText',
        fieldMask: parkingFieldMask,
        body: {
          textQuery: chainTextQuery,
          pageSize: 12,
          languageCode: 'zh-TW',
          regionCode: 'TW',
          locationBias: {
            circle: { center, radius },
          },
        },
      }).catch(() => ({ places: [] })),
      fetchTdxCityAvailability(env, city.code).catch(() => ({
        configured: false,
        sourceLabel: '無即時車位資訊',
        cityCode: city.code,
        items: [],
        fetchedAt: null,
      })),
    ]);

    const byId = new Map();
    for (const p of [...(nearbyResp?.places || []), ...(chainResp?.places || [])]) {
      if (!p?.id || !p?.location) continue;
      const dist = haversineMeters(
        center.latitude,
        center.longitude,
        p.location.latitude,
        p.location.longitude
      );
      if (dist > Math.max(radius * 2.2, 2600)) continue;
      if (!byId.has(p.id)) {
        byId.set(p.id, { place: p, straightMeters: dist });
      }
    }

    const lots = [];
    for (const [placeId, { place, straightMeters }] of byId.entries()) {
      const name = place.displayName?.text || '未命名停車場';
      const address = place.formattedAddress || '';
      const lat = place.location.latitude;
      const lng = place.location.longitude;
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
        id: placeId,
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

    lots.sort((a, b) => a.walkingMeters - b.walkingMeters);

    return jsonResponse({
      lots,
      city: city.label,
      tdxConfigured: Boolean(liveResult.configured),
      liveSourceLabel: liveResult.sourceLabel || '',
      tdxFetchedAt: liveResult.fetchedAt,
    });
  } catch (err) {
    return jsonResponse({ error: err.message }, err.status || 502);
  }
}
