/* global __ENV, __VU, __ITER */
import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { assertSafeLoadTarget } from './lib/guard.js';

const BASE_URL = __ENV.BASE_URL || 'https://127.0.0.1:8792';
const PROFILE = __ENV.K6_PROFILE || 'target';
const FAST_LOCAL = __ENV.K6_LOCAL_FAST === '1';

assertSafeLoadTarget(BASE_URL, __ENV.IS488_ALLOW_LOAD_TARGET || '');

const COOKIES = JSON.parse(__ENV.K6_SESSION_COOKIES || '[]');
const PROJECT_IDS = JSON.parse(__ENV.K6_PROJECT_IDS || '[]');
const COLUMN_IDS = JSON.parse(__ENV.K6_COLUMN_IDS || '[]');
const TASK_IDS = JSON.parse(__ENV.K6_TASK_IDS || '[]');

if (!COOKIES.length || !PROJECT_IDS.length) {
  throw new Error('K6_SESSION_COOKIES and K6_PROJECT_IDS synthetic fixtures are required');
}

function stagesForProfile(profile, fast) {
  if (profile === 'smoke') {
    return [{ duration: fast ? '15s' : '1m', target: 2 }];
  }
  if (profile === 'baseline') {
    return [
      { duration: fast ? '10s' : '1m', target: 10 },
      { duration: fast ? '20s' : '4m', target: 10 },
    ];
  }
  if (profile === 'spike') {
    return [
      { duration: fast ? '10s' : '30s', target: 10 },
      { duration: fast ? '15s' : '1m', target: 75 },
      { duration: fast ? '10s' : '1m', target: 10 },
      { duration: fast ? '5s' : '30s', target: 0 },
    ];
  }
  // target (50 VUs conforme a docs/06-test-strategy.md)
  return [
    { duration: fast ? '10s' : '2m', target: 25 },
    { duration: fast ? '15s' : '3m', target: 50 },
    { duration: fast ? '20s' : '4m', target: 50 },
    { duration: fast ? '5s' : '1m', target: 0 },
  ];
}

export const options = {
  insecureSkipTLSVerify:
    BASE_URL.startsWith('https://127.0.0.1') || BASE_URL.startsWith('https://localhost'),
  stages: stagesForProfile(PROFILE, FAST_LOCAL),
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{kind:public}': ['p(95)<=250'],
    'http_req_duration{kind:read}': ['p(95)<=500'],
    'http_req_duration{kind:write}': ['p(95)<=800'],
  },
};

function randomUuidV4() {
  const hex = () =>
    Math.floor(Math.random() * 0x10000)
      .toString(16)
      .padStart(4, '0');
  return `${hex()}${hex()}-${hex()}-4${hex().slice(1)}-8${hex().slice(1)}-${hex()}${hex()}${hex()}`;
}

export default function () {
  const idx = (__VU + __ITER) % COOKIES.length;
  const cookie = COOKIES[idx];
  const projectId = PROJECT_IDS[idx % PROJECT_IDS.length];
  const columnId = COLUMN_IDS[idx % COLUMN_IDS.length];
  const taskId = TASK_IDS[idx % TASK_IDS.length];
  const authHeaders = {
    Cookie: cookie,
    Origin: BASE_URL,
    Accept: 'application/json',
  };

  group('public-metadata', () => {
    const health = http.get(`${BASE_URL}/api/health`, { tags: { kind: 'public' } });
    check(health, { 'health 200': (r) => r.status === 200 });

    if (__ITER % 5 === 0) {
      const openapi = http.get(`${BASE_URL}/api/openapi.json`, { tags: { kind: 'public' } });
      check(openapi, {
        'openapi 200': (r) => r.status === 200,
        'openapi public cache': (r) => (r.headers['Cache-Control'] || '').includes('public'),
      });
    }
  });

  group('authenticated-reads', () => {
    const projects = http.get(`${BASE_URL}/api/projects`, {
      headers: authHeaders,
      tags: { kind: 'read' },
    });
    check(projects, {
      'projects 200': (r) => r.status === 200,
      'projects no-store': (r) => (r.headers['Cache-Control'] || '').includes('no-store'),
      'projects vary cookie': (r) => (r.headers['Vary'] || '').includes('Cookie'),
    });

    const board = http.get(`${BASE_URL}/api/projects/${projectId}/board`, {
      headers: authHeaders,
      tags: { kind: 'read' },
    });
    check(board, {
      'board 200': (r) => r.status === 200,
      'board no-store': (r) => (r.headers['Cache-Control'] || '').includes('no-store'),
    });

    const tasks = http.get(`${BASE_URL}/api/projects/${projectId}/tasks?page=1&limit=20`, {
      headers: authHeaders,
      tags: { kind: 'read' },
    });
    check(tasks, { 'tasks 200': (r) => r.status === 200 });

    const notifications = http.get(`${BASE_URL}/api/review-notifications?limit=20`, {
      headers: authHeaders,
      tags: { kind: 'read' },
    });
    check(notifications, {
      'notifications 200': (r) => r.status === 200,
      'notifications no-store': (r) => (r.headers['Cache-Control'] || '').includes('no-store'),
    });
  });

  if (__ITER % 4 === 0 && columnId) {
    group('authenticated-writes', () => {
      const created = http.post(
        `${BASE_URL}/api/projects/${projectId}/tasks`,
        JSON.stringify({
          title: `Load synthetic task ${__VU}-${__ITER}`,
          columnId,
          priority: 'MEDIUM',
        }),
        {
          headers: {
            ...authHeaders,
            'Content-Type': 'application/json',
            'X-Correlation-ID': randomUuidV4(),
          },
          tags: { kind: 'write' },
        },
      );
      check(created, { 'task created 201': (r) => r.status === 201 });

      if (taskId) {
        const updated = http.patch(
          `${BASE_URL}/api/projects/${projectId}/tasks/${taskId}`,
          JSON.stringify({ priority: __ITER % 2 === 0 ? 'HIGH' : 'LOW' }),
          {
            headers: {
              ...authHeaders,
              'Content-Type': 'application/json',
              'X-Correlation-ID': randomUuidV4(),
            },
            tags: { kind: 'write' },
          },
        );
        check(updated, { 'task patched 200': (r) => r.status === 200 });
      }
    });
  }

  sleep(0.15);
}
