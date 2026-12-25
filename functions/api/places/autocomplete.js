import { callPlacesApi, jsonResponse } from '../../_lib/parking.js';

export async function onRequestPost({ request, env }) {
  const body = await request.json().catch(() => ({}));
  const input = typeof body?.input === 'string' ? body.input.trim() : '';
  if (input.length < 1 || input.length > 200) {
    return jsonResponse({ error: '請輸入 1 到 200 字的目的地關鍵字。' }, 400);
  }
  const sessionToken =
    typeof body?.sessionToken === 'string' && body.sessionToken.length <= 128
      ? body.sessionToken
      : undefined;

  try {
    const data = await callPlacesApi(env, {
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
    return jsonResponse(data);
  } catch (err) {
    // On daily quota limit, return empty suggestions so Enter-key search still works cleanly
    if (err?.status === 429) {
      return jsonResponse({ suggestions: [], quotaLimited: true });
    }
    return jsonResponse({ error: err.message }, err.status || 502);
  }
}
