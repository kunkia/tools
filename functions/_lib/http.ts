export interface PagesContext {
  request: Request;
  env: unknown;
  params: Record<string, string | string[]>;
  next?: () => Promise<Response>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'Content-Type',
};

export const MAX_BODY_BYTES = 512 * 1024;

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

type BodyResult = { ok: true; body: Record<string, unknown> } | { ok: false; response: Response };

export async function readJsonBody(request: Request): Promise<BodyResult> {
  const declared = Number(request.headers.get('content-length') || '0');
  if (declared > MAX_BODY_BYTES) {
    return { ok: false, response: json({ ok: false, error: 'payload_too_large', message: 'Request body exceeds 512 KB' }, 413) };
  }
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) {
    return { ok: false, response: json({ ok: false, error: 'payload_too_large', message: 'Request body exceeds 512 KB' }, 413) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, response: json({ ok: false, error: 'invalid_json', message: 'Body must be valid JSON' }, 400) };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, response: json({ ok: false, error: 'invalid_body', message: 'Body must be a JSON object' }, 400) };
  }
  return { ok: true, body: parsed as Record<string, unknown> };
}