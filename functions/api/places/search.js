import { callPlacesApi, jsonResponse } from '../../_lib/parking.js';

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const textQuery = typeof body?.query === 'string' ? body.query.trim() : '';
  if (!textQuery || textQuery.length > 200) {
    return jsonResponse({ error: '請提供有效搜尋關鍵字。' }, 400);
  }

  try {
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
    return jsonResponse(data);
  } catch (err) {
    return jsonResponse({ error: err.message }, err.status || 502);
  }
}
