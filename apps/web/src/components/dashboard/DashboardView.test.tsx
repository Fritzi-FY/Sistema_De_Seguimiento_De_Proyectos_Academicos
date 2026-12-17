/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { CurrentUser, ProjectResponse, ReviewNotificationListResponse } from '@is488/shared';
import { DashboardView, isExpired, isExpiringSoon, computeProjectStats } from './DashboardView.js';

// ─── Pure function tests ──────────────────────────────────────────────────────

describe('isExpired', () => {
  const now = new Date('2026-11-26T06:00:00.000Z');

  it('returns true when targetDate is before now', () => {
    expect(isExpired('2026-11-25T23:59:59.000Z', now)).toBe(true);
  });

  it('returns false when targetDate is after now', () => {
    expect(isExpired('2026-11-27T00:00:00.000Z', now)).toBe(false);
  });

  it('returns false when targetDate equals now exactly', () => {
    expect(isExpired('2026-11-26T06:00:00.000Z', now)).toBe(false);
  });
});

describe('isExpiringSoon', () => {
  const now = new Date('2026-11-26T06:00:00.000Z');

  it('returns true when targetDate is exactly now (not expired, within window)', () => {
    expect(isExpiringSoon('2026-11-26T06:00:00.000Z', now)).toBe(true);
  });

  it('returns true when targetDate is within 7 days', () => {
    expect(isExpiringSoon('2026-12-02T05:59:59.000Z', now)).toBe(true);
  });

  it('returns false when targetDate is more than 7 days away', () => {
    expect(isExpiringSoon('2026-12-04T00:00:00.000Z', now)).toBe(false);
  });

  it('returns false when targetDate is before now (expired)', () => {
    expect(isExpiringSoon('2026-11-25T00:00:00.000Z', now)).toBe(false);
  });

  it('is mutually exclusive with isExpired', () => {
    const target = '2026-11-25T00:00:00.000Z';
    expect(isExpired(target, now)).toBe(true);
    expect(isExpiringSoon(target, now)).toBe(false);
  });
});

describe('computeProjectStats', () => {
  const now = new Date('2026-11-26T06:00:00.000Z');

  const makeProject = (overrides: Partial<ProjectResponse>): ProjectResponse => ({
    id: crypto.randomUUID(),
    title: 'Test',
    courseCode: 'IS488',
    status: 'active',
    startDate: '2026-10-01T00:00:00.000Z',
    targetDate: '2026-12-31T23:59:59.000Z',
    creatorId: 'user-1',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-01T00:00:00.000Z',
    ...overrides,
  });

  it('counts active and archived correctly', () => {
    const projects = [
      makeProject({ status: 'active' }),
      makeProject({ status: 'archived' }),
      makeProject({ status: 'active' }),
    ];
    const stats = computeProjectStats(projects, now);
    expect(stats.total).toBe(3);
    expect(stats.active).toBe(2);
    expect(stats.archived).toBe(1);
  });

  it('counts expired correctly (active + past targetDate)', () => {
    const projects = [
      makeProject({ status: 'active', targetDate: '2026-11-25T00:00:00.000Z' }), // expired
      makeProject({ status: 'active', targetDate: '2026-12-31T00:00:00.000Z' }), // not expired
      makeProject({ status: 'archived', targetDate: '2026-11-25T00:00:00.000Z' }), // archived — not counted
    ];
    const stats = computeProjectStats(projects, now);
    expect(stats.expired).toBe(1);
  });

  it('counts expiringSoon correctly (active, not expired, within 7 days)', () => {
    const projects = [
      makeProject({ status: 'active', targetDate: '2026-11-28T00:00:00.000Z' }), // 2 days → soon
      makeProject({ status: 'active', targetDate: '2026-11-25T00:00:00.000Z' }), // expired
      makeProject({ status: 'active', targetDate: '2026-12-31T00:00:00.000Z' }), // far
    ];
    const stats = computeProjectStats(projects, now);
    expect(stats.expiringSoon).toBe(1);
    expect(stats.expired).toBe(1);
  });

  it('expired and expiringSoon are mutually exclusive', () => {
    const projects = [makeProject({ status: 'active', targetDate: '2026-11-25T00:00:00.000Z' })];
    const stats = computeProjectStats(projects, now);
    expect(stats.expired).toBe(1);
    expect(stats.expiringSoon).toBe(0);
  });

  it('counts unique courses', () => {
    const projects = [
      makeProject({ courseCode: 'IS488' }),
      makeProject({ courseCode: 'IS488' }),
      makeProject({ courseCode: 'CS301' }),
    ];
    const stats = computeProjectStats(projects, now);
    expect(stats.uniqueCourses).toBe(2);
  });

  it('recent returns last 3 by createdAt descending', () => {
    const projects = [
      makeProject({ createdAt: '2026-10-01T00:00:00.000Z', title: 'First' }),
      makeProject({ createdAt: '2026-10-05T00:00:00.000Z', title: 'Second' }),
      makeProject({ createdAt: '2026-10-10T00:00:00.000Z', title: 'Third' }),
      makeProject({ createdAt: '2026-10-15T00:00:00.000Z', title: 'Fourth' }),
    ];
    const stats = computeProjectStats(projects, now);
    expect(stats.recent).toHaveLength(3);
    expect(stats.recent[0]!.title).toBe('Fourth');
    expect(stats.recent[1]!.title).toBe('Third');
    expect(stats.recent[2]!.title).toBe('Second');
  });

  it('supervisedActive excludes archived and sorts by targetDate ascending', () => {
    const projects = [
      makeProject({ status: 'active', targetDate: '2026-12-31T00:00:00.000Z', title: 'Far' }),
      makeProject({
        status: 'archived',
        targetDate: '2026-11-30T00:00:00.000Z',
        title: 'Archived',
      }),
      makeProject({ status: 'active', targetDate: '2026-11-28T00:00:00.000Z', title: 'Soon' }),
    ];
    const stats = computeProjectStats(projects, now);
    expect(stats.supervisedActive.map((p) => p.title)).toEqual(['Soon', 'Far']);
  });

  it('handles empty list', () => {
    const stats = computeProjectStats([], now);
    expect(stats.total).toBe(0);
    expect(stats.active).toBe(0);
    expect(stats.expired).toBe(0);
    expect(stats.expiringSoon).toBe(0);
    expect(stats.recent).toHaveLength(0);
  });
});

// ─── Component tests ──────────────────────────────────────────────────────────

const fixedNow = new Date('2026-11-26T06:00:00.000Z');
const nowFn = () => fixedNow;

const studentUser: CurrentUser = {
  userId: '11111111-1111-4111-8111-111111111111',
  role: 'student',
  name: 'Ana Estudiante',
  email: 'ana@test.example',
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
};

const teacherUser: CurrentUser = {
  userId: '22222222-2222-4222-8222-222222222222',
  role: 'teacher',
  name: 'Prof. García',
  email: 'garcia@test.example',
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
};

const adminUser: CurrentUser = {
  userId: '33333333-3333-4333-8333-333333333333',
  role: 'admin',
  name: 'Admin User',
  email: 'admin@test.example',
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
};

const makeProject = (overrides: Partial<ProjectResponse> = {}): ProjectResponse => ({
  id: crypto.randomUUID(),
  title: 'Proyecto Test',
  courseCode: 'IS488',
  status: 'active',
  startDate: '2026-10-01T00:00:00.000Z',
  targetDate: '2026-12-31T23:59:59.000Z',
  creatorId: 'user-1',
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  ...overrides,
});

const emptyNotifications: ReviewNotificationListResponse = { items: [], nextCursor: null };
const notificationItem = {
  id: '44444444-4444-4444-8444-444444444444',
  projectId: '55555555-5555-4555-8555-555555555555',
  reviewId: '66666666-6666-4666-8666-666666666666',
  responseActionId: '77777777-7777-4777-8777-777777777777',
  status: 'APPROVED' as const,
  createdAt: '2026-11-20T12:00:00.000Z',
};

describe('DashboardView — loading states', () => {
  it('shows skeletons while loading', () => {
    const pending = new Promise<ProjectResponse[]>(() => {});
    const pendingHealth = new Promise<never>(() => {});
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={() => pending}
        healthFetcher={() => pendingHealth}
        notificationsFetcher={() => new Promise(() => {})}
        now={nowFn}
      />,
    );
    // The skeletons have aria-label "Cargando indicador..."
    expect(screen.getAllByLabelText('Cargando indicador...')).toHaveLength(3);
  });
});

describe('DashboardView — student role', () => {
  it('renders greeting with student name and role', async () => {
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/Ana Estudiante/i)).toBeInTheDocument();
    });
    expect(screen.getByText('Estudiante')).toBeInTheDocument();
  });

  it('renders stat cards for active, expiring soon, and expired projects', async () => {
    const projects = [
      makeProject({ status: 'active', targetDate: '2026-11-28T00:00:00.000Z' }), // expiring soon
      makeProject({ status: 'active', targetDate: '2026-11-25T00:00:00.000Z' }), // expired
      makeProject({ status: 'active', targetDate: '2026-12-31T00:00:00.000Z' }), // normal
    ];
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => projects}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('article', { name: /Proyectos activos: 3/i })).toBeInTheDocument();
      expect(screen.getByRole('article', { name: /Próximos a vencer: 1/i })).toBeInTheDocument();
      expect(screen.getByRole('article', { name: /Proyectos vencidos: 1/i })).toBeInTheDocument();
    });
  });

  it('shows notifications section for student', async () => {
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => ({ items: [notificationItem], nextCursor: null })}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Notificaciones recientes' })).toBeInTheDocument();
    });
    expect(screen.getByText('Revisión aprobada')).toBeInTheDocument();
  });

  it('shows empty state when no notifications', async () => {
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('No hay notificaciones recientes disponibles.')).toBeInTheDocument();
    });
  });

  it('does NOT label items as "no leídas"', async () => {
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => ({ items: [notificationItem], nextCursor: null })}
        now={nowFn}
      />,
    );
    await waitFor(() => screen.getByText('Revisión aprobada'));
    expect(screen.queryByText(/no le[íi]das/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/no le[íi]dos/i)).not.toBeInTheDocument();
  });

  it('calls notificationsFetcher with limit 5', async () => {
    const fetcher = vi.fn().mockResolvedValue(emptyNotifications);
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={fetcher}
        now={nowFn}
      />,
    );
    await waitFor(() =>
      expect(fetcher).toHaveBeenCalledWith({ limit: 5 }, { signal: expect.any(AbortSignal) }),
    );
  });

  it('shows error and retry for projects section', async () => {
    const fetcher = vi.fn().mockRejectedValueOnce(new Error('Red caída')).mockResolvedValueOnce([]);
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={fetcher}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText('No se pudieron cargar los proyectos')).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    await waitFor(() =>
      expect(screen.queryByText('No se pudieron cargar los proyectos')).not.toBeInTheDocument(),
    );
  });

  it('shows error for notifications but does NOT show retry when denied (403)', async () => {
    const { ReviewNotificationFetchError } =
      await import('../../services/review-notification.service.js');
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => {
          throw new ReviewNotificationFetchError(403);
        }}
        now={nowFn}
      />,
    );
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(
      screen.queryByRole('button', { name: 'Reintentar notificaciones' }),
    ).not.toBeInTheDocument();
  });

  it('calls onNavigateToProjects when link is clicked', async () => {
    const navigate = vi.fn();
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => [makeProject()]}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        onNavigateToProjects={navigate}
        now={nowFn}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Ver todos los proyectos/i })).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole('button', { name: /Ver todos los proyectos/i }));
    expect(navigate).toHaveBeenCalledOnce();
  });
});

describe('DashboardView — teacher role', () => {
  it('renders greeting with teacher name and role', async () => {
    render(
      <DashboardView
        user={teacherUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/Prof\. García/i)).toBeInTheDocument();
      expect(screen.getByText('Docente')).toBeInTheDocument();
    });
  });

  it('does NOT call notificationsFetcher for teacher', async () => {
    const notifFetcher = vi.fn();
    render(
      <DashboardView
        user={teacherUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={notifFetcher}
        now={nowFn}
      />,
    );
    await waitFor(() => screen.getByText('Docente'));
    expect(notifFetcher).not.toHaveBeenCalled();
  });

  it('does NOT render notifications section for teacher', async () => {
    render(
      <DashboardView
        user={teacherUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        now={nowFn}
      />,
    );
    await waitFor(() => screen.getByText('Docente'));
    expect(screen.queryByText('Notificaciones recientes')).not.toBeInTheDocument();
  });

  it('renders stat cards for teacher: total, expiring, courses', async () => {
    const projects = [
      makeProject({
        courseCode: 'IS488',
        status: 'active',
        targetDate: '2026-11-28T00:00:00.000Z',
      }),
      makeProject({
        courseCode: 'CS301',
        status: 'active',
        targetDate: '2026-12-31T00:00:00.000Z',
      }),
      makeProject({ courseCode: 'IS488', status: 'archived' }),
    ];
    render(
      <DashboardView
        user={teacherUser}
        projectsFetcher={async () => projects}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('article', { name: /Proyectos visibles: 3/i })).toBeInTheDocument();
      expect(screen.getByRole('article', { name: /Próximos a vencer: 1/i })).toBeInTheDocument();
      expect(screen.getByRole('article', { name: /Cursos únicos: 2/i })).toBeInTheDocument();
    });
  });
});

describe('DashboardView — admin role', () => {
  it('does NOT call notificationsFetcher for admin', async () => {
    const notifFetcher = vi.fn();
    render(
      <DashboardView
        user={adminUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={notifFetcher}
        now={nowFn}
      />,
    );
    await waitFor(() => screen.getByRole('note'));
    expect(notifFetcher).not.toHaveBeenCalled();
  });

  it('shows admin note for unknown roles', async () => {
    render(
      <DashboardView
        user={adminUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole('note')).toBeInTheDocument();
    });
    expect(screen.getByRole('note')).toHaveTextContent(/panel diferenciado/i);
  });
});

describe('DashboardView — health section', () => {
  it('shows backend ok state', async () => {
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={async () => ({
          status: 'ok',
          version: '2.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Backend operativo')).toBeInTheDocument();
      expect(screen.getByText('v2.0.0')).toBeInTheDocument();
    });
  });

  it('shows health error and retry button', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValueOnce({
        status: 'ok',
        version: '1.0.0',
        timestamp: '2026-11-26T06:00:00.000Z',
      });
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => []}
        healthFetcher={fetcher}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() => expect(screen.getByText('timeout')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar estado del sistema' }));
    await waitFor(() => expect(screen.getByText('Backend operativo')).toBeInTheDocument());
  });
});

describe('DashboardView — section independence', () => {
  it('renders health section even when projects fail', async () => {
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => {
          throw new Error('projects error');
        }}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => emptyNotifications}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Backend operativo')).toBeInTheDocument();
      expect(screen.getByText('No se pudieron cargar los proyectos')).toBeInTheDocument();
    });
  });

  it('renders projects even when notifications fail', async () => {
    const { ReviewNotificationFetchError } =
      await import('../../services/review-notification.service.js');
    render(
      <DashboardView
        user={studentUser}
        projectsFetcher={async () => [makeProject()]}
        healthFetcher={async () => ({
          status: 'ok',
          version: '1.0.0',
          timestamp: '2026-11-26T06:00:00.000Z',
        })}
        notificationsFetcher={async () => {
          throw new ReviewNotificationFetchError(500);
        }}
        now={nowFn}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText('Proyecto Test')).toBeInTheDocument();
      expect(screen.getByRole('alert')).toBeInTheDocument();
    });
  });
});
