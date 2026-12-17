import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import type { ProjectParticipantDirectory } from '../../../application/ports/project-participant-directory.port.js';

const owner = '11111111-1111-4111-8111-111111111111';
const member = '22222222-2222-4222-8222-222222222222';
const stranger = '33333333-3333-4333-8333-333333333333';

describe('institutional project participants', () => {
  it('authorizes before exact lookup, adds by email, and returns names only within authorized projects', async () => {
    const directory: ProjectParticipantDirectory = {
      findEligibleByEmail: vi.fn(async (email) =>
        email === 'alumno@unsch.edu.pe' ? { userId: member, name: 'Alumno de prueba' } : null,
      ),
      findNamesByIds: vi.fn(
        async (ids: string[]) =>
          new Map<string, string>(
            ids.filter((id) => id === member).map((id) => [id, 'Alumno de prueba']),
          ),
      ),
    };
    const app = createApp({ nodeEnv: 'development', participantDirectory: directory });
    const created = await app.request('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Dev-User-Id': owner },
      body: JSON.stringify({
        title: 'Prueba',
        courseCode: 'IS-488',
        startDate: '2026-10-15T00:00:00.000Z',
        targetDate: '2026-12-20T00:00:00.000Z',
      }),
    });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const url = `/api/projects/${id}/members`;
    const add = (actor: string, email: string) =>
      app.request(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Dev-User-Id': actor },
        body: JSON.stringify({ email, role: 'collaborator' }),
      });

    expect((await add(stranger, 'alumno@unsch.edu.pe')).status).toBe(403);
    expect(directory.findEligibleByEmail).not.toHaveBeenCalled();
    expect((await add(owner, 'other@example.test')).status).toBe(400);
    expect((await add(owner, 'missing@unsch.edu.pe')).status).toBe(404);
    const success = await add(owner, 'ALUMNO@unsch.edu.pe');
    expect(success.status).toBe(201);
    expect(await success.json()).toMatchObject({ userId: member, name: 'Alumno de prueba' });
    const duplicate = await add(owner, 'alumno@unsch.edu.pe');
    expect(duplicate.status).toBe(409);
    expect(await duplicate.text()).not.toContain(member);

    const unauthorized = await app.request(url, { headers: { 'X-Dev-User-Id': stranger } });
    expect(unauthorized.status).toBe(404);
    expect(directory.findNamesByIds).not.toHaveBeenCalled();
    const listed = await app.request(url, { headers: { 'X-Dev-User-Id': owner } });
    expect(listed.status).toBe(200);
    expect(await listed.json()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: member, name: 'Alumno de prueba' }),
      ]),
    );
    expect(directory.findNamesByIds).toHaveBeenCalledTimes(1);
  });
});
