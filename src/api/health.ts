import { json, preflight, type ApiHandler } from './http';

/** GET /api/health */
export const health: ApiHandler = async (request) => {
  const method = request.method;
  if (method === 'OPTIONS') return preflight();
  if (method !== 'GET' && method !== 'HEAD') {
    return json({ ok: false, error: 'method_not_allowed' }, 405);
  }
  return json({
    ok: true,
    service: 'dev-tools',
    endpoints: ['/api/health', '/api/base64', '/api/obfuscate'],
    time: new Date().toISOString(),
  });
};