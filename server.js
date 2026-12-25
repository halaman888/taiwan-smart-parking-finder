import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import {
  OPERATOR_SOURCES,
  detectChainBrand,
  inferParkingSpecs,
  haversineMeters,
  nearestTdxCity,
  fetchTdxCityAvailability,
  matchLiveParkingRecord,
  runOperatorAndTdxSync,
} from './services/syncService.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
try {
  process.loadEnvFile?.(path.join(__dirname, '.env'));
} catch (err) {
  if (err?.code !== 'ENOENT') throw err;
}

const firebaseConfigPath = path.join(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf8'));

const adminApp = getApps().length
  ? getApps()[0]
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);
const adminAuth = getAuth(adminApp);

const app = express();
app.use(express.json({ limit: '64kb' }));

const PLACE_ID_RE = /^[A-Za-z0-9_-]{1,256}$/;
const VALID_BRANDS = new Set(['dodohome', 'taiwan-parking', '24tps', 'other']);
const VALID_PARKING_TYPES = new Set(['flat', 'mechanical', 'mixed']);

function toLatLng(c) {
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

async function callPlacesApi({ url, fieldMask, body }) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY;
  if (!apiKey) {
    const err = new Error('伺服器未設定 GOOGLE_MAPS_API_KEY。');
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

async function verifyBearerUser(req) {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return null;
  return adminAuth.verifyIdToken(idToken);
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    tdxConfigured: Boolean(process.env.TDX_CLIENT_ID && process.env.TDX_CLIENT_SECRET),
    operators: Object.values(OPERATOR_SOURCES).map((op) => ({
      id: op.id,
      name: op.name,
      listUrl: op.listUrl,
    })),
  });
});

app.get('/api/maps-config', (_req, res) => {
  res.json({
    apiKey: process.env.VITE_GOOGLE_MAPS_API_KEY || process.env.GOOGLE_MAPS_CLIENT_KEY || '',
    mapId: process.env.VITE_GOOGLE_MAPS_MAP_ID || process.env.GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID',
  });
});

// 1. Places (New) Autocomplete proxy for Taiwan destinations
app.post('/api/places/autocomplete', async (req, res) => {
  const input = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
  if (input.length < 1 || input.length > 200) {
    return res.status(400).json({ error: '請輸入 1 到 200 字的目的地關鍵字。' });
  }
  const sessionToken =
    typeof req.body?.sessionToken === 'string' && req.body.sessionToken.length <= 128
      ? req.body.sessionToken
      : undefined;

  try {
    const data = await callPlacesApi({
      url: 'https://places.googleapis.com/v1/places:autocomplete',
      fieldMask:
        'suggestions.placePrediction.placeId,suggestions.placePrediction.text.text,suggestions.placePrediction.structuredFormat.mainText.text,suggestions.placePrediction.structuredFormat.secondaryText.text',
      body: {
        input,
        languageCode: 'zh-TW',
        includedRegionCodes: ['tw'],
        ...(sessionToken ? { sessionToken } : {}),
      },
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.status || 502).json({ error: err.message });
  }
});

// 2. Places (New) Place Details proxy
app.get('/api/places/:placeId', async (req, res) => {
  const placeId = String(req.params.placeId).replace(/^places\//, '');
  if (!PLACE_ID_RE.test(placeId)) {
    return res.status(400).json({ error: '無效的 placeId。' });
  }
  const u = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}`);
  u.searchParams.set('languageCode', 'zh-TW');
  if (typeof req.query.sessionToken === 'string' && req.query.sessionToken.length <= 128) {
    u.searchParams.set('sessionToken', req.query.sessionToken);
  }

  try {
    const data = await callPlacesApi({
      url: u.toString(),
      fieldMask: 'id,displayName,formattedAddress,location,viewport',
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.status || 502).json({ error: err.message });
  }
});

// 3. Places (New) Destination Text Search proxy
app.post('/api/places/search', async (req, res) => {
  const textQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!textQuery || textQuery.length > 200) {
    return res.status(400).json({ error: '請提供有效搜尋關鍵字。' });
  }

  try {
    const data = await callPlacesApi({
      url: 'https://places.googleapis.com/v1/places:searchText',
      fieldMask: 'places.id,places.displayName,places.formattedAddress,places.location',
      body: {
        textQuery,
        languageCode: 'zh-TW',
        regionCode: 'TW',
        pageSize: 5,
      },
    });
    return res.json(data);
  } catch (err) {
    return res.status(err.status || 502).json({ error: err.message });
  }
});

// 4. Smart Parking Search: Live Google Places API (New) + Firestore Supplements + TDX Real-Time Availability
app.post('/api/parking/search', async (req, res) => {
  const center = toLatLng(req.body?.center);
  if (!center) {
    return res.status(400).json({ error: '請提供有效的目的地經緯度座標。' });
  }
  const radius = Math.min(Math.max(Number(req.body?.radiusMeters) || 1200, 200), 5000);
  const brandHint = typeof req.body?.brand === 'string' ? req.body.brand : 'all';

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

    const [nearbyResp, chainResp, tdxResult] = await Promise.all([
      callPlacesApi({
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
      callPlacesApi({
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
      fetchTdxCityAvailability(city.code).catch(() => ({
        configured: Boolean(process.env.TDX_CLIENT_ID && process.env.TDX_CLIENT_SECRET),
        cityCode: city.code,
        items: [],
        fetchedAt: null,
      })),
    ]);

    // Merge & deduplicate live Google Places parking lots
    const byId = new Map();
    for (const p of [...(nearbyResp?.places || []), ...(chainResp?.places || [])]) {
      if (!p?.id || !p?.location) continue;
      const dist = haversineMeters(
        center.latitude,
        center.longitude,
        p.location.latitude,
        p.location.longitude
      );
      // Exclude distant text-search outliers outside 2.2x radius
      if (dist > Math.max(radius * 2.2, 2600)) continue;
      if (!byId.has(p.id)) {
        byId.set(p.id, { place: p, straightMeters: dist });
      }
    }

    const placeIds = [...byId.keys()];

    // Fetch matching Firestore supplements in batch via Admin SDK
    const supplementsMap = new Map();
    if (placeIds.length > 0) {
      const docRefs = placeIds.map((id) => adminDb.collection('parkingLotSupplements').doc(id));
      const snaps = await adminDb.getAll(...docRefs).catch(() => []);
      for (const snap of snaps) {
        if (snap.exists) {
          supplementsMap.set(snap.id, snap.data());
        }
      }
    }

    const lots = [];
    for (const [placeId, { place, straightMeters }] of byId.entries()) {
      const name = place.displayName?.text || '未命名停車場';
      const address = place.formattedAddress || '';
      const lat = place.location.latitude;
      const lng = place.location.longitude;
      const detectedBrand = detectChainBrand(name, address);
      const supplement = supplementsMap.get(placeId);
      const brand = supplement?.brand && VALID_BRANDS.has(supplement.brand) ? supplement.brand : detectedBrand;
      const inferred = inferParkingSpecs(name, brand);
      const liveMatch = matchLiveParkingRecord(name, lat, lng, tdxResult.items);

      const walkingMeters = Math.round(straightMeters * 1.25);
      const walkingMinutes = Math.max(1, Math.round(walkingMeters / 75));

      const evConnectors = Math.max(
        Number(place.evChargeOptions?.connectorCount || 0),
        Number(liveMatch?.evCount || 0)
      );
      const hasEvCharging = Boolean(supplement?.hasEvCharging || evConnectors > 0);

      const availableSpaces =
        liveMatch?.availableSpaces ??
        (typeof supplement?.availableSpaces === 'number' && supplement.availableSpaces >= 0
          ? supplement.availableSpaces
          : -1);
      const totalSpaces =
        liveMatch?.totalSpaces ??
        (typeof supplement?.totalSpaces === 'number' && supplement.totalSpaces >= 0
          ? supplement.totalSpaces
          : -1);

      const supportsOnlinePayment =
        typeof supplement?.supportsOnlinePayment === 'boolean'
          ? supplement.supportsOnlinePayment
          : inferred.supportsOnlinePayment;
      const paymentUrl = supportsOnlinePayment
        ? supplement?.paymentUrl || inferred.paymentUrl
        : '';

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
        parkingType: supplement?.parkingType || liveMatch?.parkingTypeHint || inferred.parkingType,
        heightLimitCm: Number(supplement?.heightLimitCm || inferred.heightLimitCm),
        weekdayRatePerHour: Number(
          supplement?.weekdayRatePerHour ??
            liveMatch?.weekdayRatePerHour ??
            inferred.weekdayRatePerHour
        ),
        holidayRatePerHour: Number(
          supplement?.holidayRatePerHour ??
            liveMatch?.holidayRatePerHour ??
            inferred.holidayRatePerHour
        ),
        dailyMaxWeekday: Number(supplement?.dailyMaxWeekday ?? inferred.dailyMaxWeekday),
        dailyMaxHoliday: Number(supplement?.dailyMaxHoliday ?? inferred.dailyMaxHoliday),
        rateNote: supplement?.rateNote || liveMatch?.rateNote || '',
        rateSource: supplement
          ? supplement.source
          : hasOfficialRate
            ? tdxResult.source || 'opendata'
            : 'reference',
        availableSpaces,
        totalSpaces,
        availabilityUpdatedAt:
          liveMatch?.updatedAt || supplement?.availabilityUpdatedAt || null,
        hasEvCharging,
        evConnectorCount: evConnectors,
        supportsOnlinePayment,
        paymentUrl,
      });
    }

    lots.sort((a, b) => a.walkingMeters - b.walkingMeters);

    return res.json({
      lots,
      city: city.label,
      tdxConfigured: Boolean(tdxResult.configured),
      liveSourceLabel: tdxResult.sourceLabel || '',
      tdxFetchedAt: tdxResult.fetchedAt,
    });
  } catch (err) {
    return res.status(err.status || 502).json({ error: err.message });
  }
});

// 5. Authenticated endpoint for drivers to submit/verify parking lot specs (persisted to Firestore via Admin SDK)
app.post('/api/parking/supplements', async (req, res) => {
  try {
    const decoded = await verifyBearerUser(req);
    if (!decoded?.uid) {
      return res.status(401).json({ error: '請先登入 Google 帳號後再更新場站規格。' });
    }

    const lotId = typeof req.body?.lotId === 'string' ? req.body.lotId.trim() : '';
    if (!PLACE_ID_RE.test(lotId)) {
      return res.status(400).json({ error: '無效的場站 ID。' });
    }

    const brand = VALID_BRANDS.has(req.body?.brand) ? req.body.brand : 'other';
    const parkingType = VALID_PARKING_TYPES.has(req.body?.parkingType)
      ? req.body.parkingType
      : 'flat';
    const heightLimitCm = Math.min(Math.max(Math.round(Number(req.body?.heightLimitCm) || 200), 120), 450);
    const weekdayRatePerHour = Math.min(Math.max(Math.round(Number(req.body?.weekdayRatePerHour) || 40), 0), 500);
    const holidayRatePerHour = Math.min(Math.max(Math.round(Number(req.body?.holidayRatePerHour) || 50), 0), 500);
    const dailyMaxWeekday = Math.min(Math.max(Math.round(Number(req.body?.dailyMaxWeekday) || 0), 0), 3000);
    const dailyMaxHoliday = Math.min(Math.max(Math.round(Number(req.body?.dailyMaxHoliday) || 0), 0), 3000);
    const hasEvCharging = Boolean(req.body?.hasEvCharging);
    const supportsOnlinePayment = Boolean(req.body?.supportsOnlinePayment);
    const rateNote = typeof req.body?.rateNote === 'string' ? req.body.rateNote.trim().slice(0, 200) : '';

    let paymentUrl = '';
    if (supportsOnlinePayment) {
      const rawUrl = typeof req.body?.paymentUrl === 'string' ? req.body.paymentUrl.trim() : '';
      if (rawUrl && /^https?:\/\/[^\s/]+/i.test(rawUrl) && rawUrl.length <= 300) {
        paymentUrl = rawUrl.replace(/^https?:/i, (m) => m.toLowerCase());
      } else {
        paymentUrl = OPERATOR_SOURCES[brand]?.paymentUrl || '';
      }
    }

    const now = new Date().toISOString();
    const record = {
      ownerId: decoded.uid,
      lotId,
      brand,
      parkingType,
      heightLimitCm,
      weekdayRatePerHour,
      holidayRatePerHour,
      dailyMaxWeekday,
      dailyMaxHoliday,
      rateNote,
      totalSpaces: -1,
      availableSpaces: -1,
      hasEvCharging,
      supportsOnlinePayment,
      paymentUrl,
      source: 'community',
      updatedAt: now,
    };

    await adminDb.collection('parkingLotSupplements').doc(lotId).set(record, { merge: true });
    return res.json({ ok: true, supplement: record });
  } catch (err) {
    return res.status(500).json({ error: err?.message || '儲存場站規格失敗。' });
  }
});

// 6. Operator Scraper & TDX Open Data Sync Endpoint (called by Cloud Scheduler or signed-in user)
app.post('/api/sync/operators', async (req, res) => {
  try {
    const syncSecret = process.env.SYNC_CRON_SECRET;
    const headerSecret = req.headers['x-sync-secret'];
    const isCron = Boolean(syncSecret && headerSecret && headerSecret === syncSecret);

    if (!isCron) {
      const decoded = await verifyBearerUser(req);
      if (!decoded?.uid) {
        return res.status(401).json({ error: '請先登入帳號以執行場站資料同步檢查。' });
      }
    }

    const report = await runOperatorAndTdxSync(adminDb);
    return res.json(report);
  } catch (err) {
    return res.status(500).json({ error: err?.message || '同步作業發生錯誤。' });
  }
});

const distDir = path.join(__dirname, 'dist');
app.use(express.static(distDir));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  return res.sendFile(path.join(distDir, 'index.html'), (err) => err && next());
});

const portArg = process.argv.find((a) => a.startsWith('--port='))?.split('=')[1];
const port = Number(process.env.PORT || portArg) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';
app.listen(port, host, () => {
  console.log(`Taiwan Smart Parking Finder listening on http://localhost:${port}`);
});
