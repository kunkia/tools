import { ObfuscateSource } from '../../engine-nodejs/browser';
import { createNodejsVmAdapter } from '../tools/obfuscator/engine/nodejs-vm';
import { json, preflight, readJsonBody, MAX_BODY_BYTES, type ApiHandler } from './http';

// Optional programmatic entry point. Heavy work still prefers the browser page;
// this endpoint is subject to the Workers CPU time limit of your plan.
const adapter = createNodejsVmAdapter({ ObfuscateSource });

/**
 * POST /api/obfuscate
 * Body: { source: string, engine?: "nodejs-obfuscator", options?: Record<string, boolean | string> }
 * Response: { ok: true, engine, code, stats } | { ok: false, error, message? }
 */
export const obfuscate: ApiHandler = async (request) => {
  const method = request.method;
  if (method === 'OPTIONS') return preflight();
  if (method !== 'POST') return json({ ok: false, error: 'method_not_allowed' }, 405);

  const parsed = await readJsonBody(request);
  if (!parsed.ok) return parsed.response;
  const body = parsed.body;

  const engine = body.engine === undefined ? adapter.id : body.engine;
  if (engine !== adapter.id) {
    return json({ ok: false, error: 'unknown_engine', message: `Available engines: ${adapter.id}` }, 400);
  }
  if (typeof body.source !== 'string' || !body.source.trim()) {
    return json({ ok: false, error: 'invalid_source', message: 'source must be a non-empty string' }, 400);
  }
  if (body.source.length > MAX_BODY_BYTES) {
    return json({ ok: false, error: 'payload_too_large', message: 'Source exceeds 512 KB' }, 413);
  }

  const options: Record<string, boolean | string> = {};
  for (const def of adapter.options) options[def.key] = def.default;
  const incoming = body.options;
  if (incoming && typeof incoming === 'object' && !Array.isArray(incoming)) {
    const raw = incoming as Record<string, unknown>;
    for (const def of adapter.options) {
      const value = raw[def.key];
      if (def.type === 'select' && def.choices) {
        if (typeof value === 'string' && def.choices.some((c) => c.value === value)) options[def.key] = value;
      } else if (typeof value === 'boolean') {
        options[def.key] = value;
      }
    }
  }

  try {
    const result = adapter.obfuscate(body.source, options);
    return json({ ok: true, engine: adapter.id, code: result.code, stats: result.stats });
  } catch (err) {
    return json({ ok: false, error: 'obfuscation_failed', message: err instanceof Error ? err.message : String(err) }, 400);
  }
};