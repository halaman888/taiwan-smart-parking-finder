import { PLACE_ID_RE, callPlacesApi, jsonResponse } from '../../_lib/parking.js';

export async function onRequestGet({ request, env, params }) {
  const rawId = String(params?.placeId || '').replace(/^places\//, '');
  if (!PLACE_ID_RE.test(rawId)) {
    return jsonResponse({ error: '無效的 placeId。' }, 400);
  }

  const reqUrl = new URL(request.url);
  const sessionToken = reqUrl.searchParams.get('sessionToken');

  const u = new URL(`https://places.googleapis.com/v1/places/${encodeURIComponent(rawId)}`);
  u.searchParams.set('languageCode', 'zh-TW');
  if (sessionToken && sessionToken.length <= 128) {
    u.searchParams.set('sessionToken', sessionToken);
  }

  try {
    const data = await callPlacesApi(env, {
      url: u.toString(),
      fieldMask: 'id,displayName,formattedAddress,location,viewport',
    });
    return jsonResponse(data);
  } catch (err) {
    return jsonResponse({ error: err.message }, err.status || 502);
  }
}
