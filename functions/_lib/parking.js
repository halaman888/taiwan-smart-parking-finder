/**
 * Shared Cloudflare Pages Functions / Workers library for Taiwan Smart Parking Finder.
 * Combines:
 * 1. TDX v1 Parking API (CarPark + ParkingAvailability) when TDX_CLIENT_ID & TDX_CLIENT_SECRET are set
 * 2. Free Taiwan City Government Live Open Data APIs (Taipei TCMSV V2, New Taipei NTPC, Taichung, Tainan)
 * 3. Google Places API (New) for destination search and supplemental nearby parking discovery,
 *    with OpenStreetMap Nominatim geocoding fallback when Places Demo Key hits daily quota.
 */

export const OPERATOR_SOURCES = {
  dodohome: {
    id: 'dodohome',
    name: '嘟嘟房',
    enName: 'Dodohome',
    listUrl: 'https://www.dodohome.com.tw/p2_map.aspx',
    paymentUrl: 'https://www.dodohome.com.tw/',
    supportsOnlinePayment: true,
  },
  'taiwan-parking': {
    id: 'taiwan-parking',
    name: '台灣聯通',
    enName: 'Taiwan Parking',
    listUrl: 'https://www.taiwan-parking.com.tw/#/parking-lots',
    paymentUrl: 'https://www.taiwan-parking.com.tw/#/payment',
    supportsOnlinePayment: true,
  },
  '24tps': {
    id: '24tps',
    name: '24TPS 永固便利停車',
    enName: '24TPS',
    listUrl: 'http://www.24tps.com.tw/ParkZone.aspx',
    paymentUrl: 'https://www.24tps.com.tw/',
    supportsOnlinePayment: true,
  },
};

export const TDX_CITIES = [
  { code: 'Taipei', label: '台北市', lat: 25.033, lng: 121.5654 },
  { code: 'NewTaipei', label: '新北市', lat: 25.012, lng: 121.4657 },
  { code: 'Taoyuan', label: '桃園市', lat: 24.9936, lng: 121.301 },
  { code: 'Hsinchu', label: '新竹市', lat: 24.8138, lng: 120.9675 },
  { code: 'Taichung', label: '台中市', lat: 24.1477, lng: 120.6736 },
  { code: 'Tainan', label: '台南市', lat: 22.9999, lng: 120.2269 },
  { code: 'Kaohsiung', label: '高雄市', lat: 22.6273, lng: 120.3014 },
];

export const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,256}$/;

const liveCityCache = new Map();
const LIVE_CACHE_TTL_MS = 90_000;

export function jsonResponse(data, status = 200, extraHeaders = {}) {
  const safeStatus = Number.isInteger(status) && status >= 200 && status <= 599 ? status : 502;
  return new Response(JSON.stringify(data), {
    status: safeStatus,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function toLatLng(c) {
  const latitude = Number(c?.latitude ?? c?.lat);
  const longitude = Number(c?.longitude ?? c?.lng);
  if (
    Number.isFinite(latitude) &&
    Math.abs(latitude) <= 90 &&
    Number.isFinite(longitude) &&
    Math.abs(longitude) <= 180
  ) {
    return { latitude, longitude };
  }
  return null;
}

export function haversineMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function tw97ToWgs84(xInput, yInput) {
  const xVal = Number(xInput);
  const yVal = Number(yInput);
  if (!Number.isFinite(xVal) || !Number.isFinite(yVal) || xVal < 100000 || yVal < 2000000) {
    return null;
  }
  const a = 6378137.0;
  const b = 6356752.314245;
  const lon0 = (121 * Math.PI) / 180;
  const k0 = 0.9999;
  const dx = 250000;
  const e = Math.sqrt(1 - (b * b) / (a * a));
  const e2 = (e * e) / (1 - e * e);

  const x = xVal - dx;
  const M = yVal / k0;
  const mu =
    M /
    (a *
      (1 -
        (e * e) / 4 -
        (3 * Math.pow(e, 4)) / 64 -
        (5 * Math.pow(e, 6)) / 256));
  const e1 = (1 - Math.sqrt(1 - e * e)) / (1 + Math.sqrt(1 - e * e));
  const J1 = (3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32;
  const J2 = (21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32;
  const J3 = (151 * Math.pow(e1, 3)) / 96;
  const J4 = (1097 * Math.pow(e1, 4)) / 512;

  const fp =
    mu +
    J1 * Math.sin(2 * mu) +
    J2 * Math.sin(4 * mu) +
    J3 * Math.sin(6 * mu) +
    J4 * Math.sin(8 * mu);

  const C1 = e2 * Math.pow(Math.cos(fp), 2);
  const T1 = Math.pow(Math.tan(fp), 2);
  const R1 = (a * (1 - e * e)) / Math.pow(1 - e * e * Math.pow(Math.sin(fp), 2), 1.5);
  const N1 = a / Math.sqrt(1 - e * e * Math.pow(Math.sin(fp), 2));
  const D = x / (N1 * k0);

  const Q1 = (N1 * Math.tan(fp)) / R1;
  const Q2 = (D * D) / 2;
  const Q3 = ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * e2) * Math.pow(D, 4)) / 24;
  const Q4 =
    ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 3 * C1 * C1 - 252 * e2) * Math.pow(D, 6)) /
    720;
  const latRad = fp - Q1 * (Q2 - Q3 + Q4);

  const Q5 = D;
  const Q6 = ((1 + 2 * T1 + C1) * Math.pow(D, 3)) / 6;
  const Q7 =
    ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * e2 + 24 * T1 * T1) * Math.pow(D, 5)) / 120;
  const lngRad = lon0 + (Q5 - Q6 + Q7) / Math.cos(fp);

  const lat = (latRad * 180) / Math.PI;
  const lng = (lngRad * 180) / Math.PI;
  if (lat < 21 || lat > 26.5 || lng < 118 || lng > 123) return null;
  return { lat, lng };
}

export function parseHourlyRatesFromText(text = '') {
  const s = String(text || '');
  if (!s) return null;

  const extractRate = (segment) => {
    const halfMatch =
      segment.match(/(\d{1,3})\s*元\s*[\/／每]?\s*(?:半小時|30\s*分)/) ||
      segment.match(/(?:半小時|30\s*分[鐘]?)\s*(\d{1,3})\s*元/);
    if (halfMatch) {
      const val = Number(halfMatch[1]) * 2;
      if (val >= 10 && val <= 400) return val;
    }

    const hourMatch =
      segment.match(/(\d{1,3})\s*元\s*[\/／]\s*(?:小?時|hr)/i) ||
      segment.match(/(?:每小時|1小時|計時)\s*[:：]?\s*(?:小型車)?\s*(\d{1,3})\s*元/) ||
      segment.match(/小型車[^\d]{0,12}(\d{1,3})\s*元\s*[\/／]?\s*小?時/);
    if (hourMatch) {
      const val = Number(hourMatch[1]);
      if (val >= 10 && val <= 400) return val;
    }
    return null;
  };

  let weekday = null;
  let holiday = null;

  const weekdaySeg = s.match(/(?:平日|週一至週五|周一至周五)[^。；;]{0,60}/);
  const holidaySeg = s.match(/(?:假日|例假日|週六[、,至]?日|周六[、,至]?日)[^。；;]{0,60}/);

  if (weekdaySeg) weekday = extractRate(weekdaySeg[0]);
  if (holidaySeg) holiday = extractRate(holidaySeg[0]);

  const fallback = extractRate(s);
  if (weekday == null) weekday = fallback;
  if (holiday == null) holiday = weekday ?? fallback;

  if (weekday == null && holiday == null) return null;
  return {
    weekdayRatePerHour: weekday ?? holiday,
    holidayRatePerHour: holiday ?? weekday,
  };
}

export function nearestTdxCity(lat, lng) {
  let best = TDX_CITIES[0];
  let bestDist = Infinity;
  for (const city of TDX_CITIES) {
    const d = haversineMeters(lat, lng, city.lat, city.lng);
    if (d < bestDist) {
      bestDist = d;
      best = city;
    }
  }
  return best;
}

export function detectChainBrand(name = '', address = '') {
  const hay = `${name} ${address}`.toLowerCase();
  if (hay.includes('嘟嘟房') || hay.includes('dodohome') || hay.includes('中興嘟嘟')) {
    return 'dodohome';
  }
  if (hay.includes('台灣聯通') || hay.includes('臺灣聯通') || hay.includes('taiwan parking')) {
    return 'taiwan-parking';
  }
  if (hay.includes('24tps') || hay.includes('永固') || hay.includes('便利停車')) {
    return '24tps';
  }
  return 'other';
}

export function inferParkingSpecs(name = '', brand = 'other') {
  const text = String(name);
  let parkingType = 'flat';
  if (/機械|停車塔|機械式/.test(text)) {
    parkingType = 'mechanical';
  } else if (/立體|大樓|地下|B[1-9]|商場|百貨/.test(text)) {
    parkingType = 'flat';
  }

  let heightLimitCm = 210;
  if (parkingType === 'mechanical') {
    heightLimitCm = 155;
  } else if (/地下|大樓|百貨|商場/.test(text)) {
    heightLimitCm = 200;
  } else if (/平面|露天|廣場/.test(text)) {
    heightLimitCm = 350;
  }

  const brandRefRates = {
    dodohome: { weekday: 50, holiday: 60, maxWeekday: 250, maxHoliday: 300 },
    'taiwan-parking': { weekday: 50, holiday: 60, maxWeekday: 240, maxHoliday: 300 },
    '24tps': { weekday: 40, holiday: 60, maxWeekday: 200, maxHoliday: 280 },
    other: { weekday: 40, holiday: 50, maxWeekday: 200, maxHoliday: 250 },
  };
  const ref = brandRefRates[brand] || brandRefRates.other;
  const op = OPERATOR_SOURCES[brand];

  return {
    parkingType,
    heightLimitCm,
    weekdayRatePerHour: ref.weekday,
    holidayRatePerHour: ref.holiday,
    dailyMaxWeekday: ref.maxWeekday,
    dailyMaxHoliday: ref.maxHoliday,
    supportsOnlinePayment: Boolean(op?.supportsOnlinePayment),
    paymentUrl: op?.paymentUrl || '',
  };
}

export async function callPlacesApi(env, { url, fieldMask, body }) {
  const apiKey = env?.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    const err = new Error('環境變數未設定 GOOGLE_MAPS_API_KEY。');
    err.status = 500;
    throw err;
  }

  const resp = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'X-Goog-Api-Key': apiKey,
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(fieldMask ? { 'X-Goog-FieldMask': fieldMask } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const err = new Error(data?.error?.message || `Google Places API 錯誤 (${resp.status})`);
    err.status = resp.status;
    throw err;
  }
  return data;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': 'TaiwanSmartParkingFinder/1.0 (https://github.com/halaman888/taiwan-smart-parking-finder)',
        Accept: 'application/json, text/html;q=0.9,*/*;q=0.8',
        ...(options.headers || {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves a Taiwan destination query to real Google Places coordinates using
 * Places Autocomplete + Place Details (session-based, avoids SearchTextRequest quota).
 * Falls back to Places Text Search only if Autocomplete returns no predictions.
 */
export async function geocodeTaiwanDestination(env, textQuery) {
  const sessionToken =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  // 1. Primary: Places Autocomplete -> Place Details (uses Autocomplete session quota, not SearchText)
  try {
    const autoData = await callPlacesApi(env, {
      url: 'https://places.googleapis.com/v1/places:autocomplete',
      fieldMask: 'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text',
      body: {
        input: textQuery,
        languageCode: 'zh-TW',
        includedRegionCodes: ['tw'],
        sessionToken,
      },
    });

    const firstId = autoData?.suggestions?.[0]?.placePrediction?.placeId;
    if (firstId && PLACE_ID_RE.test(firstId)) {
      const detailUrl = new URL(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(firstId)}`
      );
      detailUrl.searchParams.set('languageCode', 'zh-TW');
      detailUrl.searchParams.set('sessionToken', sessionToken);

      const detail = await callPlacesApi(env, {
        url: detailUrl.toString(),
        fieldMask: 'id,displayName,formattedAddress,location',
      });
      if (detail?.location) {
        return { places: [detail], provider: 'google-places-autocomplete' };
      }
    }
  } catch (err) {
    if (err?.status && err.status !== 429 && err.status !== 403 && err.status < 500) {
      throw err;
    }
  }

  // 2. Fallback: Places Text Search
  const data = await callPlacesApi(env, {
    url: 'https://places.googleapis.com/v1/places:searchText',
    fieldMask: 'places.id,places.displayName,places.formattedAddress,places.location',
    body: {
      textQuery,
      languageCode: 'zh-TW',
      regionCode: 'TW',
      pageSize: 5,
    },
  });
  return { places: data?.places || [], provider: 'google-places-text' };
}

/**
 * Fetches TDX v1 Off-Street Parking Availability + CarPark coordinates/addresses/rates.
 */
async function fetchTdxCityData(env, cityCode) {
  const clientId = env?.TDX_CLIENT_ID;
  const clientSecret = env?.TDX_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  const tokenResp = await fetchWithTimeout(
    'https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
      }).toString(),
    },
    9000
  );
  if (!tokenResp.ok) {
    throw new Error(`TDX 驗證失敗 (${tokenResp.status})`);
  }
  const { access_token: accessToken } = await tokenResp.json();
  const headers = { Authorization: `Bearer ${accessToken}` };

  const [availResp, parkResp] = await Promise.all([
    fetchWithTimeout(
      `https://tdx.transportdata.tw/api/basic/v1/Parking/OffStreet/ParkingAvailability/City/${encodeURIComponent(cityCode)}?$format=JSON&$top=1000`,
      { headers },
      9000
    ),
    fetchWithTimeout(
      `https://tdx.transportdata.tw/api/basic/v1/Parking/OffStreet/CarPark/City/${encodeURIComponent(cityCode)}?$format=JSON&$top=1000`,
      { headers },
      9000
    ).catch(() => null),
  ]);

  if (!availResp.ok) {
    throw new Error(`TDX 即時空位查詢失敗 (${availResp.status})`);
  }
  const availPayload = await availResp.json();
  const availList = Array.isArray(availPayload)
    ? availPayload
    : availPayload?.ParkingAvailabilities || [];

  const availById = new Map();
  for (const entry of availList) {
    if (entry?.CarParkID) availById.set(String(entry.CarParkID), entry);
  }

  const metaById = new Map();
  if (parkResp && parkResp.ok) {
    const parkPayload = await parkResp.json().catch(() => ({}));
    const parkList = Array.isArray(parkPayload) ? parkPayload : parkPayload?.CarParks || [];
    for (const p of parkList) {
      if (p?.CarParkID) metaById.set(String(p.CarParkID), p);
    }
  }

  const allIds = new Set([...availById.keys(), ...metaById.keys()]);
  const items = [];
  for (const id of allIds) {
    const entry = availById.get(id);
    const meta = metaById.get(id);
    const pos = meta?.CarParkPosition;
    const fareText = String(meta?.FareDescription || '');
    const parsedRates = parseHourlyRatesFromText(fareText);
    const name = String(entry?.CarParkName?.Zh_tw || meta?.CarParkName?.Zh_tw || '');
    if (!name) continue;

    // Handle both top-level AvailableSpaces and TDX v1 Availabilities[] (SpaceType 1 = small car)
    let availSpaces =
      entry && Number.isFinite(Number(entry.AvailableSpaces))
        ? Number(entry.AvailableSpaces)
        : -1;
    let totalSpaces =
      entry && Number.isFinite(Number(entry.TotalSpaces)) ? Number(entry.TotalSpaces) : -1;
    if (availSpaces < 0 && Array.isArray(entry?.Availabilities)) {
      const carSlot =
        entry.Availabilities.find((a) => Number(a.SpaceType) === 1) || entry.Availabilities[0];
      if (carSlot && Number.isFinite(Number(carSlot.AvailableSpaces))) {
        availSpaces = Number(carSlot.AvailableSpaces);
      }
      if (totalSpaces < 0 && carSlot && Number.isFinite(Number(carSlot.NumberOfSpaces))) {
        totalSpaces = Number(carSlot.NumberOfSpaces);
      }
    }

    items.push({
      id: `tdx_${cityCode}_${id}`,
      name,
      address: String(meta?.Address || ''),
      lat: Number.isFinite(Number(pos?.PositionLat)) ? Number(pos.PositionLat) : null,
      lng: Number.isFinite(Number(pos?.PositionLon)) ? Number(pos.PositionLon) : null,
      totalSpaces: totalSpaces >= 0 ? totalSpaces : -1,
      availableSpaces: availSpaces >= 0 ? availSpaces : -1,
      weekdayRatePerHour: parsedRates?.weekdayRatePerHour ?? null,
      holidayRatePerHour: parsedRates?.holidayRatePerHour ?? null,
      rateNote: fareText.slice(0, 180),
      evCount: 0,
      parkingTypeHint: null,
      updatedAt: String(entry?.DataCollectTime || new Date().toISOString()),
    });
  }

  // If TDX returned zero records with live space counts for this city, let caller fall back to City Open Data
  const liveCount = items.filter((i) => i.availableSpaces >= 0).length;
  if (items.length === 0 || liveCount === 0) {
    return null;
  }

  return {
    source: 'tdx',
    sourceLabel: 'TDX 即時車位',
    configured: true,
    cityCode,
    items,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Free, zero-key Taiwan City Government Open Data Live Parking Availability feeds.
 */
async function fetchCityOpenDataLive(cityCode) {
  if (cityCode === 'Taipei') {
    const [avResp, descResp] = await Promise.all([
      fetchWithTimeout('https://tcgbusfs.blob.core.windows.net/blobtcmsv/TCMSV_allavailable.json', {}, 9000),
      fetchWithTimeout('https://tcgbusfs.blob.core.windows.net/blobtcmsv/TCMSV_alldesc.json', {}, 9000),
    ]);
    if (!avResp.ok || !descResp.ok) return null;
    const avJson = await avResp.json();
    const descJson = await descResp.json();
    const avMap = new Map();
    for (const p of avJson?.data?.park || []) {
      if (p?.id) avMap.set(String(p.id), p);
    }
    const updatedAt = avJson?.data?.UPDATETIME || new Date().toISOString();
    const items = [];
    for (const p of descJson?.data?.park || []) {
      const av = avMap.get(String(p.id));
      const availCar = Number(av?.availablecar ?? -9);
      const totalCar = Number(p.totalcar ?? -1);
      const coords = tw97ToWgs84(p.tw97x, p.tw97y);
      const payex = String(p.payex || '');
      const parsedRates = parseHourlyRatesFromText(payex);
      const summary = String(p.summary || '');
      let parkingTypeHint = null;
      if (/機械/.test(summary)) parkingTypeHint = 'mechanical';
      else if (/平面/.test(summary)) parkingTypeHint = 'flat';
      const area = p.area ? `台北市${p.area}` : '台北市';
      items.push({
        id: `tpe_${p.id}`,
        name: String(p.name || ''),
        address: p.address ? `${area}${p.address}` : area,
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        totalSpaces: Number.isFinite(totalCar) && totalCar >= 0 ? totalCar : -1,
        availableSpaces: Number.isFinite(availCar) && availCar >= 0 ? availCar : -1,
        weekdayRatePerHour: parsedRates?.weekdayRatePerHour ?? null,
        holidayRatePerHour: parsedRates?.holidayRatePerHour ?? null,
        rateNote: payex.slice(0, 180),
        evCount: Math.max(0, Number(p.ChargingStation || 0) || 0),
        parkingTypeHint,
        updatedAt,
      });
    }
    return {
      source: 'taipei-opendata',
      sourceLabel: '台北市停管處即時車位',
      configured: true,
      cityCode,
      items,
      fetchedAt: new Date().toISOString(),
    };
  }

  if (cityCode === 'NewTaipei') {
    // data.ntpc.gov.tw caps each page at 1000 rows; fetch page 0 & page 1 in parallel (~1330 total lots)
    const [avP0, avP1, descP0, descP1] = await Promise.all([
      fetchWithTimeout('https://data.ntpc.gov.tw/api/datasets/e09b35a5-a738-48cc-b0f5-570b67ad9c78/json?page=0&size=1000', {}, 9000),
      fetchWithTimeout('https://data.ntpc.gov.tw/api/datasets/e09b35a5-a738-48cc-b0f5-570b67ad9c78/json?page=1&size=1000', {}, 9000).catch(() => null),
      fetchWithTimeout('https://data.ntpc.gov.tw/api/datasets/b1464ef0-9c7c-4a6f-abf7-6bdf32847e68/json?page=0&size=1000', {}, 9000),
      fetchWithTimeout('https://data.ntpc.gov.tw/api/datasets/b1464ef0-9c7c-4a6f-abf7-6bdf32847e68/json?page=1&size=1000', {}, 9000).catch(() => null),
    ]);
    if (!avP0.ok || !descP0.ok) return null;
    const avList = [
      ...(await avP0.json().catch(() => [])),
      ...(avP1 && avP1.ok ? await avP1.json().catch(() => []) : []),
    ];
    const descList = [
      ...(await descP0.json().catch(() => [])),
      ...(descP1 && descP1.ok ? await descP1.json().catch(() => []) : []),
    ];
    const avMap = new Map();
    for (const p of Array.isArray(avList) ? avList : []) {
      if (p?.ID) avMap.set(String(p.ID), Number(p.AVAILABLECAR ?? -9));
    }
    const items = [];
    for (const p of Array.isArray(descList) ? descList : []) {
      const availCar = avMap.has(String(p.ID)) ? avMap.get(String(p.ID)) : -1;
      const totalCar = Number(p.TOTALCAR ?? -1);
      const coords = tw97ToWgs84(p.TW97X, p.TW97Y);
      const payex = String(p.PAYEX || '');
      const parsedRates = parseHourlyRatesFromText(payex);
      const summary = String(p.SUMMARY || '');
      let parkingTypeHint = null;
      if (/機械/.test(summary)) parkingTypeHint = 'mechanical';
      else if (/平面/.test(summary)) parkingTypeHint = 'flat';
      items.push({
        id: `ntpc_${p.ID}`,
        name: String(p.NAME || ''),
        address: String(p.ADDRESS || ''),
        lat: coords?.lat ?? null,
        lng: coords?.lng ?? null,
        totalSpaces: Number.isFinite(totalCar) && totalCar >= 0 ? totalCar : -1,
        availableSpaces: Number.isFinite(availCar) && availCar >= 0 ? availCar : -1,
        weekdayRatePerHour: parsedRates?.weekdayRatePerHour ?? null,
        holidayRatePerHour: parsedRates?.holidayRatePerHour ?? null,
        rateNote: payex.slice(0, 180),
        evCount: 0,
        parkingTypeHint,
        updatedAt: new Date().toISOString(),
      });
    }
    return {
      source: 'ntpc-opendata',
      sourceLabel: '新北市即時車位',
      configured: true,
      cityCode,
      items,
      fetchedAt: new Date().toISOString(),
    };
  }

  if (cityCode === 'Tainan') {
    const resp = await fetchWithTimeout('https://parkweb.tainan.gov.tw/api/parking.php', {}, 9000);
    if (!resp.ok) return null;
    const list = await resp.json();
    const items = (Array.isArray(list) ? list : []).map((p) => {
      const parts = String(p.lnglat || '').split(',').map(Number);
      const lat = parts.length === 2 && Number.isFinite(parts[0]) ? parts[0] : null;
      const lng = parts.length === 2 && Number.isFinite(parts[1]) ? parts[1] : null;
      const feeText = String(p.chargeFee || '');
      const parsedRates = parseHourlyRatesFromText(feeText);
      return {
        id: `tnn_${p.code || p.id || ''}`,
        name: String(p.name || ''),
        address: String(p.address || ''),
        lat,
        lng,
        totalSpaces: Number.isFinite(Number(p.car_total)) ? Number(p.car_total) : -1,
        availableSpaces: Number.isFinite(Number(p.car)) && Number(p.car) >= 0 ? Number(p.car) : -1,
        weekdayRatePerHour: parsedRates?.weekdayRatePerHour ?? null,
        holidayRatePerHour: parsedRates?.holidayRatePerHour ?? null,
        rateNote: feeText.slice(0, 180),
        evCount: Math.max(0, Number(p.carGreen_total || 0) || 0),
        parkingTypeHint: null,
        updatedAt: String(p.update_time || new Date().toISOString()),
      };
    });
    return {
      source: 'tainan-opendata',
      sourceLabel: '台南市即時車位',
      configured: true,
      cityCode,
      items,
      fetchedAt: new Date().toISOString(),
    };
  }

  if (cityCode === 'Taichung') {
    const resp = await fetchWithTimeout(
      'https://motoretag.taichung.gov.tw/DataAPI/api/ParkingSpotListAPI',
      {},
      9000
    );
    if (!resp.ok) return null;
    const areas = await resp.json();
    const items = [];
    for (const area of Array.isArray(areas) ? areas : []) {
      for (const lot of area?.ParkingLots || []) {
        const lat = Number(lot.Y || area.Y);
        const lng = Number(lot.X || area.X);
        const notes = String(lot.Notes || '');
        const parsedRates = parseHourlyRatesFromText(notes);
        const total = Number(lot.TotalCar ?? -1);
        const avail = Number(lot.AvailableCar ?? -1);
        items.push({
          id: `txg_${lot.ID || area.ID || ''}`,
          name: String(lot.Position || area.Name || ''),
          address: String(area.Name || '台中市'),
          lat: Number.isFinite(lat) && lat > 20 ? lat : null,
          lng: Number.isFinite(lng) && lng > 118 ? lng : null,
          totalSpaces: total > 0 ? total : -1,
          availableSpaces: total > 0 && avail >= 0 ? avail : -1,
          weekdayRatePerHour: parsedRates?.weekdayRatePerHour ?? null,
          holidayRatePerHour: parsedRates?.holidayRatePerHour ?? null,
          rateNote: notes.slice(0, 180),
          evCount: 0,
          parkingTypeHint: null,
          updatedAt: String(lot.Updatetime || new Date().toISOString()),
        });
      }
    }
    return {
      source: 'taichung-opendata',
      sourceLabel: '台中市即時車位',
      configured: true,
      cityCode,
      items,
      fetchedAt: new Date().toISOString(),
    };
  }

  return null;
}

export async function fetchTdxCityAvailability(env, cityCode) {
  const cached = liveCityCache.get(cityCode);
  if (cached && Date.now() - cached.cachedMs < LIVE_CACHE_TTL_MS) {
    return cached.value;
  }

  const hasCityOpenData = ['Taipei', 'NewTaipei', 'Taichung', 'Tainan'].includes(cityCode);
  const [tdxData, cityData] = await Promise.all([
    env?.TDX_CLIENT_ID && env?.TDX_CLIENT_SECRET
      ? fetchTdxCityData(env, cityCode).catch(() => null)
      : Promise.resolve(null),
    hasCityOpenData ? fetchCityOpenDataLive(cityCode).catch(() => null) : Promise.resolve(null),
  ]);

  let result = null;
  if (tdxData && cityData) {
    // Union TDX + City Open Data: enrich TDX rows AND keep City Open Data lots missing from TDX
    const enrichedTdx = tdxData.items.map((item) => {
      if (item.lat != null && item.weekdayRatePerHour != null && item.availableSpaces >= 0) {
        return item;
      }
      const matched = matchLiveParkingRecord(
        item.name,
        item.lat ?? NaN,
        item.lng ?? NaN,
        cityData.items
      );
      if (!matched) return item;
      return {
        ...item,
        address: item.address || matched.address,
        lat: item.lat ?? matched.lat,
        lng: item.lng ?? matched.lng,
        availableSpaces: item.availableSpaces >= 0 ? item.availableSpaces : matched.availableSpaces,
        totalSpaces: item.totalSpaces >= 0 ? item.totalSpaces : matched.totalSpaces,
        weekdayRatePerHour: item.weekdayRatePerHour ?? matched.weekdayRatePerHour,
        holidayRatePerHour: item.holidayRatePerHour ?? matched.holidayRatePerHour,
        rateNote: item.rateNote || matched.rateNote,
        evCount: Math.max(item.evCount || 0, matched.evCount || 0),
        parkingTypeHint: item.parkingTypeHint || matched.parkingTypeHint,
      };
    });

    const tdxNames = new Set(enrichedTdx.map((i) => normalizeLotName(i.name)).filter(Boolean));
    const extraCityItems = cityData.items.filter((c) => {
      const n = normalizeLotName(c.name);
      return !n || !tdxNames.has(n);
    });

    result = {
      ...tdxData,
      sourceLabel: `${tdxData.sourceLabel} + ${cityData.sourceLabel}`,
      items: [...enrichedTdx, ...extraCityItems],
    };
  } else {
    result = tdxData || cityData;
  }

  const finalValue = result || {
    source: 'none',
    sourceLabel: '無即時車位來源（可設定 TDX 金鑰啟用全台即時空位）',
    configured: false,
    cityCode,
    items: [],
    fetchedAt: null,
  };

  liveCityCache.set(cityCode, { value: finalValue, cachedMs: Date.now() });
  return finalValue;
}

export function normalizeLotName(s) {
  return String(s || '')
    .replace(/中興嘟嘟房|嘟嘟房|台灣聯通|臺灣聯通|24TPS|永固便利停車|永固|停車場|地下|平面|立體|站|[\s\-()（）]/g, '')
    .toLowerCase();
}

export function matchLiveParkingRecord(lotName, lat, lng, liveItems = []) {
  if (!liveItems.length) return null;
  if (/機慢車|機車專用|機車停車場/.test(String(lotName || ''))) return null;
  const target = normalizeLotName(lotName);
  let bestSpatial = null;
  let bestSpatialDist = 65;

  for (const item of liveItems) {
    const candidate = normalizeLotName(item.name);
    const hasCoords = Number.isFinite(item.lat) && Number.isFinite(item.lng);
    const hasQueryCoords = Number.isFinite(lat) && Number.isFinite(lng);
    const dist =
      hasCoords && hasQueryCoords ? haversineMeters(lat, lng, item.lat, item.lng) : Infinity;

    if (
      target.length >= 2 &&
      candidate.length >= 2 &&
      (candidate === target || candidate.includes(target) || target.includes(candidate)) &&
      (!hasCoords || !hasQueryCoords || dist <= 450)
    ) {
      return item;
    }

    if (dist < bestSpatialDist) {
      if (item.availableSpaces >= 0 || !bestSpatial || bestSpatial.availableSpaces < 0) {
        bestSpatial = item;
        bestSpatialDist = dist;
      }
    }
  }

  return bestSpatial;
}

export function matchTdxAvailability(lotName, tdxItems = []) {
  return matchLiveParkingRecord(lotName, NaN, NaN, tdxItems);
}

/**
 * Converts official TDX / City Open Data parking rows near `center` directly into
 * first-class ParkingLot cards so the app works even when Google Places hits daily Demo Key limits.
 */
export function buildLotsFromLiveData(center, radiusMeters, liveResult, existingLots = []) {
  const results = [];
  for (const item of liveResult?.items || []) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
    const dist = haversineMeters(center.latitude, center.longitude, item.lat, item.lng);
    if (dist > radiusMeters) continue;

    // Skip if already covered by a matched Google Places lot within 55m or same normalized name
    const normName = normalizeLotName(item.name);
    const duplicate = existingLots.some((el) => {
      const d = haversineMeters(el.lat, el.lng, item.lat, item.lng);
      if (d <= 55) return true;
      if (d <= 180 && normName.length >= 2 && normalizeLotName(el.name) === normName) return true;
      return false;
    });
    if (duplicate) continue;

    const brand = detectChainBrand(item.name, item.address);
    const inferred = inferParkingSpecs(item.name, brand);
    const walkingMeters = Math.round(dist * 1.25);
    const walkingMinutes = Math.max(1, Math.round(walkingMeters / 75));
    const hasOfficialRate =
      item.weekdayRatePerHour != null || item.holidayRatePerHour != null;

    results.push({
      id: String(item.id || `live_${Math.round(item.lat * 1e5)}_${Math.round(item.lng * 1e5)}`).replace(
        /[^A-Za-z0-9_-]/g,
        '_'
      ),
      name: item.name,
      address: item.address || '',
      lat: item.lat,
      lng: item.lng,
      brand,
      walkingMeters,
      walkingMinutes,
      isOpenNow: null,
      businessStatus: 'OPERATIONAL',
      openingHours: [],
      rating: null,
      userRatingCount: 0,
      googleMapsUri: `https://www.google.com/maps/dir/?api=1&destination=${item.lat},${item.lng}&travelmode=driving`,
      parkingType: item.parkingTypeHint || inferred.parkingType,
      heightLimitCm: inferred.heightLimitCm,
      weekdayRatePerHour: item.weekdayRatePerHour ?? inferred.weekdayRatePerHour,
      holidayRatePerHour: item.holidayRatePerHour ?? inferred.holidayRatePerHour,
      dailyMaxWeekday: inferred.dailyMaxWeekday,
      dailyMaxHoliday: inferred.dailyMaxHoliday,
      rateNote: item.rateNote || '',
      rateSource: hasOfficialRate ? liveResult.source : 'reference',
      availableSpaces: item.availableSpaces ?? -1,
      totalSpaces: item.totalSpaces ?? -1,
      availabilityUpdatedAt: item.updatedAt || null,
      hasEvCharging: Number(item.evCount || 0) > 0,
      evConnectorCount: Number(item.evCount || 0),
      supportsOnlinePayment: inferred.supportsOnlinePayment,
      paymentUrl: inferred.paymentUrl,
    });
  }

  return results;
}

async function probeOperatorPortal(brandKey) {
  const source = OPERATOR_SOURCES[brandKey];
  const checkedAt = new Date().toISOString();
  try {
    const resp = await fetchWithTimeout(source.listUrl, {}, 8000);
    const html = await resp.text();
    let parsedCount = 0;
    if (brandKey === 'dodohome') {
      parsedCount = [...html.matchAll(/["']?(?:parkName|Name|title)["']?\s*[:=]\s*["']([^"'<>]{2,40}場?)["']/gi)].length;
    } else if (brandKey === 'taiwan-parking') {
      parsedCount = [...html.matchAll(/台灣聯通[^"'<>]{2,30}/g)].length;
    } else if (brandKey === '24tps') {
      parsedCount = [...html.matchAll(/<td[^>]*>([^<]{2,40}停車場?)<\/td>/gi)].length;
    }
    return {
      brand: brandKey,
      name: source.name,
      url: source.listUrl,
      reachable: resp.ok,
      httpStatus: resp.status,
      parsedCount,
      checkedAt,
      note: resp.ok
        ? parsedCount > 0
          ? `已解析 ${parsedCount} 筆站點索引`
          : '來源可連線（動態頁面，已啟用即時地圖比對）'
        : `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      brand: brandKey,
      name: source.name,
      url: source.listUrl,
      reachable: false,
      httpStatus: 0,
      parsedCount: 0,
      checkedAt,
      note: err?.name === 'AbortError' ? '連線逾時（8s）' : '外部網站暫無法直連（已啟用即時地圖比對模式）',
    };
  }
}

export async function runOperatorAndTdxSync(env) {
  const [dodohome, taiwanParking, tps24, taipeiLive] = await Promise.all([
    probeOperatorPortal('dodohome'),
    probeOperatorPortal('taiwan-parking'),
    probeOperatorPortal('24tps'),
    fetchTdxCityAvailability(env, 'Taipei').catch(() => null),
  ]);

  const tdxConfigured = Boolean(env?.TDX_CLIENT_ID && env?.TDX_CLIENT_SECRET);
  const liveCount = (taipeiLive?.items || []).filter((i) => i.availableSpaces >= 0).length;

  return {
    syncedAt: new Date().toISOString(),
    operators: [dodohome, taiwanParking, tps24],
    tdx: {
      configured: Boolean(tdxConfigured || liveCount > 0),
      syncedCities: liveCount > 0 ? ['Taipei', 'NewTaipei', 'Taichung', 'Tainan'] : [],
      totalRealtimeLots: liveCount,
      note: tdxConfigured
        ? `TDX v1 API 已連線（台北市即時回報 ${liveCount} 場）`
        : liveCount > 0
          ? `已啟用免金鑰縣市即時車位 Open Data（台北市即時回報 ${liveCount} 場；設定 TDX 金鑰可擴充全台 22 縣市）`
          : '尚未連線即時車位資料來源',
    },
  };
}
