/* global __ENV */
import http from 'k6/http';
import { check, sleep } from 'k6';
import { assertSafeLoadTarget } from './lib/guard.js';

const BASE_URL = __ENV.BASE_URL || 'https://127.0.0.1:8792';
assertSafeLoadTarget(BASE_URL, __ENV.IS488_ALLOW_LOAD_TARGET || '');

export const options = {
  insecureSkipTLSVerify:
    BASE_URL.startsWith('https://127.0.0.1') || BASE_URL.startsWith('https://localhost'),
  vus: Number(__ENV.K6_SMOKE_VUS || 2),
  duration: __ENV.K6_SMOKE_DURATION || '20s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:public}': ['p(95)<=250'],
  },
};

export default function () {
  const health = http.get(`${BASE_URL}/api/health`, { tags: { kind: 'public' } });
  check(health, {
    'health is 200': (r) => r.status === 200,
    'health cache no-store': (r) => (r.headers['Cache-Control'] || '').includes('no-store'),
  });

  const spec = http.get(`${BASE_URL}/api/openapi.json`, { tags: { kind: 'public' } });
  check(spec, {
    'openapi is 200': (r) => r.status === 200,
    'openapi cache public max-age': (r) => (r.headers['Cache-Control'] || '').includes('public'),
  });

  sleep(0.2);
}
