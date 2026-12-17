import { describe, it, expect } from 'vitest';
import { createApp } from './app.js';

describe('Política de caché selectiva y privacidad en API (ADR-007)', () => {
  it('GET /api/openapi.json expone caché pública acotada sin datos sensibles', async () => {
    const app = createApp();
    const res = await app.request('/api/openapi.json');

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('public, max-age=300, stale-while-revalidate=60');
    expect(res.headers.get('Vary')).toBeNull();
  });

  it('GET /api/health mantiene no-cache, no-store, must-revalidate', async () => {
    const app = createApp();
    const res = await app.request('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-cache, no-store, must-revalidate');
  });

  it('rutas privadas de API nunca emiten caché pública compartida y siempre incluyen no-store + Vary: Cookie', async () => {
    const app = createApp({ nodeEnv: 'test' });
    const devHeaders = {
      'Content-Type': 'application/json',
      'X-Dev-User-Id': '11111111-1111-4111-8111-111111111111',
      'X-Dev-User-Role': 'student',
    };

    const created = await app.request('/api/projects', {
      method: 'POST',
      headers: devHeaders,
      body: JSON.stringify({
        title: 'Proyecto Cache Test',
        courseCode: 'IS488',
        startDate: '2026-10-01T00:00:00.000Z',
        targetDate: '2026-12-31T00:00:00.000Z',
      }),
    });
    expect(created.status).toBe(201);
    expect(created.headers.get('Cache-Control')).toContain('no-store');
    expect(created.headers.get('Cache-Control')).not.toContain('public');
    expect(created.headers.get('Cache-Control')).not.toContain('s-maxage');
    expect(created.headers.get('Vary')).toContain('Cookie');

    const project = (await created.json()) as { id: string };
    const endpoints = [
      '/api/projects',
      `/api/projects/${project.id}`,
      `/api/projects/${project.id}/board`,
      `/api/projects/${project.id}/tasks`,
      `/api/projects/${project.id}/members`,
      '/api/review-notifications',
    ];

    for (const path of endpoints) {
      const res = await app.request(path, { headers: devHeaders });
      const cc = res.headers.get('Cache-Control') ?? '';
      expect(cc, `Cache-Control faltante en ${path}`).toContain('no-store');
      expect(cc, `Cache pública prohibida en ${path}`).not.toContain('public');
      expect(cc, `s-maxage prohibido en ${path}`).not.toContain('s-maxage');
      expect(res.headers.get('Vary') ?? '', `Vary: Cookie faltante en ${path}`).toContain('Cookie');
    }

    // Caso negativo sin sesión (401) tampoco debe cachearse en CDN
    const unauth = await app.request('/api/projects');
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('Cache-Control')).toContain('no-store');
    expect(unauth.headers.get('Vary')).toContain('Cookie');
  });
});
