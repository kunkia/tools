import { ObfuscateSource } from '../../engine/src/core';
import { createObscuraAdapter } from '../../src/tools/obfuscator/engine/obscura';
import { json, preflight, readJsonBody, MAX_BODY_BYTES, type PagesContext } from '../_lib/http';

// Optional programmatic entry point. Heavy work still prefers the browser page;
// this endpoint is subject to the Workers CPU time limit of your plan.
const adapter = createObscuraAdapter({ ObfuscateSource });

const BOOLEAN_OPTION_KEYS = adapter.options.map((o) => o.key);

/**
 * POST /api/obfuscate
 * Body: { source: string, engine?: "obscura", options?: Record<string, boolean> }
 * Response: { ok: true, engine, code, stats } | { ok: false, error, message? }
 */
export const onRequest = async (context: PagesContext): Promise<Response> => {
  const method = context.request.method;
  if (method === 'OPTIONS') return preflight();
  if (method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);

  const parsed = await readJsonBody(context.request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const engine = body.engine === undefined ? 'obscura' : body.engine;
  if (engine !== adapter.id) {
    return json({ ok: false, error: 'unknown_engine', message: `Available engines: ${adapter.id}` }, 400);
  }
  if (typeof body.source !== 'string' || !body.source.trim()) {
    return json({ ok: false, error: 'invalid_source', message: 'source must be a non-empty string' }, 400);
  }
  if (body.source.length > MAX_BODY_BYTES) {
    return json({ ok: false, error: 'payload_too_large', message: 'Source exceeds 512 KB' }, 413);
  }

  const options: Record<string, boolean> = {};
  for (const def of adapter.options) options[def.key] = def.default;
  const incoming = body.options;
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    for (const key of BOOLEAN_OPTION_KEYS) {
      const value = (incoming as Record<string, unknown>)[key];
      if (typeof value === 'boolean') options[key] = value;
    }
  }

  try {
    const result = adapter.obfuscate(body.source, options);
    return json({ ok: true, engine: adapter.id, code: result.code, stats: result.stats });
  } catch (err) {
    return json({ ok: false, error: 'obfuscation_failed', message: err instanceof Error ? err.message : String(err) }, 400);
  }
};