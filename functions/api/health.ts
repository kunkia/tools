import { json, preflight, type PagesContext } from '../_lib/http';

export const onRequest = async (context: PagesContext): Promise<Response> => {
  const method = context.request.method;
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