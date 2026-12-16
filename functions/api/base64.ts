import { Base64Error, decodeBase64ToText, encodeUtf8ToBase64 } from '../../src/shared/base64';
import { json, preflight, readJsonBody, type PagesContext } from '../_lib/http';

/**
 * POST /api/base64
 * Body: { action: "encode" | "decode", input: string,
 *         urlSafe?: boolean, padding?: boolean, wrap?: number }
 * Response: { ok: true, result: string } | { ok: false, error: string, detail?: string }
 */
export const onRequest = async (context: PagesContext): Promise<Response> => {
  const method = context.request.method;
  if (method === 'OPTIONS') return preflight();
  if (method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);

  const parsed = await readJsonBody(context.request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const action = body.action;
  if (action !== 'encode' && action !== 'decode') {
    return json({ ok: false, error: 'invalid_action', message: 'action must be "encode" or "decode"' }, 400);
  }
  if (typeof body.input !== 'string') {
    return json({ ok: false, error: 'invalid_input', message: 'input must be a string' }, 400);
  }

  try {
    if (action === 'encode') {
      const wrapNum = typeof body.wrap === 'number' && Number.isFinite(body.wrap) ? Math.max(0, Math.min(10000, Math.floor(body.wrap))) : 0;
      const result = encodeUtf8ToBase64(body.input, {
        urlSafe: body.urlSafe === true,
        padding: body.padding !== false,
        wrap: wrapNum,
      });
      return json({ ok: true, result });
    }
    return json({ ok: true, result: decodeBase64ToText(body.input) });
  } catch (err) {
    if (err instanceof Base64Error) {
      return json({ ok: false, error: err.code, ...(err.detail !== undefined ? { detail: err.detail } : {}) }, 400);
    }
    return json({ ok: false, error: 'internal_error', message: err instanceof Error ? err.message : String(err) }, 500);
  }
};