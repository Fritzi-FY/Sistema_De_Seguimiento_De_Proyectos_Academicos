import assert from 'node:assert/strict';
import process from 'node:process';
import console from 'node:console';
const { fetch, AbortSignal } = globalThis;

const baseUrl = (process.env.BASE_URL ?? 'http://127.0.0.1:8787').replace(/\/+$/, '');
const timeoutMs = Number(process.env.SMOKE_TIMEOUT_MS ?? 8000);

const healthRes = await fetch(`${baseUrl}/api/health`, {
  headers: { Accept: 'application/json' },
  signal: AbortSignal.timeout(timeoutMs),
});
assert.equal(healthRes.status, 200, `GET /api/health expected 200, got ${healthRes.status}`);
assert.ok(
  (healthRes.headers.get('cache-control') ?? '').includes('no-store'),
  'Health endpoint must prevent caching',
);
const health = await healthRes.json();
assert.equal(health.status, 'ok');
assert.ok(typeof health.timestamp === 'string' && !Number.isNaN(Date.parse(health.timestamp)));
assert.ok(typeof health.version === 'string' && health.version.length > 0);

const specRes = await fetch(`${baseUrl}/api/openapi.json`, {
  headers: { Accept: 'application/json' },
  signal: AbortSignal.timeout(timeoutMs),
});
assert.equal(specRes.status, 200, `GET /api/openapi.json expected 200, got ${specRes.status}`);
assert.ok(
  (specRes.headers.get('cache-control') ?? '').includes('public'),
  'OpenAPI spec should expose bounded public caching',
);
const spec = await specRes.json();
assert.equal(spec.openapi, '3.1.0');

console.log(
  JSON.stringify(
    {
      status: 'passed',
      baseUrl,
      version: health.version,
      timestamp: health.timestamp,
      openapi: spec.openapi,
    },
    null,
    2,
  ),
);
