import { jsonResponse, runOperatorAndTdxSync } from '../../_lib/parking.js';

export async function onRequestPost({ request, env }) {
  const syncSecret = env?.SYNC_CRON_SECRET;
  const headerSecret = request.headers.get('x-sync-secret');
  const authHeader = request.headers.get('authorization') || '';
  const isCron = Boolean(syncSecret && headerSecret && headerSecret === syncSecret);

  if (!isCron && !authHeader.startsWith('Bearer ')) {
    return jsonResponse({ error: '請先登入帳號以執行場站資料同步檢查。' }, 401);
  }

  try {
    const report = await runOperatorAndTdxSync(env);
    return jsonResponse(report);
  } catch (err) {
    return jsonResponse({ error: err?.message || '同步作業發生錯誤。' }, 500);
  }
}
