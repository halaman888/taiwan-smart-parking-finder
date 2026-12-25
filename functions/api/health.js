import { OPERATOR_SOURCES, jsonResponse } from '../_lib/parking.js';

export async function onRequestGet({ env }) {
  return jsonResponse({
    ok: true,
    runtime: 'cloudflare-edge',
    tdxConfigured: Boolean(env?.TDX_CLIENT_ID && env?.TDX_CLIENT_SECRET),
    operators: Object.values(OPERATOR_SOURCES).map((op) => ({
      id: op.id,
      name: op.name,
      listUrl: op.listUrl,
    })),
  });
}
