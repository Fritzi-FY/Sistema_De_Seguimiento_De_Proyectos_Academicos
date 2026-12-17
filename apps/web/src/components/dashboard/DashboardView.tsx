import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  CurrentUser,
  HealthResponse,
  ProjectResponse,
  ReviewNotificationListResponse,
} from '@is488/shared';
import {
  FolderKanban,
  FolderOpen,
  Clock,
  AlertTriangle,
  BookOpen,
  Bell,
  CheckCircle2,
  AlertCircle,
  Server,
  RefreshCw,
  Loader2,
  ArrowRight,
  Info,
} from 'lucide-react';
import { fetchProjects } from '../../services/project.service.js';
import { fetchSystemHealth } from '../../services/health.service.js';
import {
  getReviewNotifications,
  ReviewNotificationFetchError,
} from '../../services/review-notification.service.js';
import type { ReviewNotificationQuery } from '../../services/review-notification.service.js';
import { StatCard } from './StatCard.js';
import { Skeleton, EmptyState, ErrorBanner } from '../ui/Feedback.js';
import { Button } from '../ui/Button.js';
import { Badge } from '../ui/Badge.js';

// ─── Pure date helpers (exported for unit tests) ────────────────────────────

/**
 * Returns true when targetDate (ISO-8601 UTC) is strictly before `now`.
 * "Vencido" means the deadline has already passed.
 */
export function isExpired(targetDate: string, now: Date): boolean {
  return new Date(targetDate).getTime() < now.getTime();
}

/**
 * Returns true when targetDate is at or after `now` AND within `days` days.
 * Mutually exclusive with isExpired: a project cannot be both.
 */
export function isExpiringSoon(targetDate: string, now: Date, days = 7): boolean {
  const targetMs = new Date(targetDate).getTime();
  const nowMs = now.getTime();
  const cutoffMs = nowMs + days * 24 * 60 * 60 * 1000;
  return targetMs >= nowMs && targetMs <= cutoffMs;
}

/** Formats an ISO-8601 date as a short localized string in UTC. */
export function formatDate(isoString: string): string {
  try {
    return new Date(isoString).toLocaleDateString('es-PE', {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return isoString.split('T')[0] ?? isoString;
  }
}

// ─── Project stats (exported for unit tests) ─────────────────────────────────

export interface ProjectStats {
  total: number;
  active: number;
  archived: number;
  /** active projects whose targetDate is strictly before now */
  expired: number;
  /** active projects whose targetDate is >= now and within 7 days */
  expiringSoon: number;
  uniqueCourses: number;
  /** last 3 by createdAt descending */
  recent: ProjectResponse[];
  /** active projects sorted by targetDate ascending (for teacher view) */
  supervisedActive: ProjectResponse[];
}

export function computeProjectStats(projects: ProjectResponse[], now: Date): ProjectStats {
  const active = projects.filter((p) => p.status === 'active');
  const archived = projects.filter((p) => p.status === 'archived');
  // expired and expiringSoon are mutually exclusive by definition
  const expired = active.filter((p) => isExpired(p.targetDate, now));
  const expiringSoon = active.filter((p) => isExpiringSoon(p.targetDate, now));
  const uniqueCourses = new Set(projects.map((p) => p.courseCode)).size;
  const recent = [...projects]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 3);
  const supervisedActive = [...active].sort(
    (a, b) => new Date(a.targetDate).getTime() - new Date(b.targetDate).getTime(),
  );
  return {
    total: projects.length,
    active: active.length,
    archived: archived.length,
    expired: expired.length,
    expiringSoon: expiringSoon.length,
    uniqueCourses,
    recent,
    supervisedActive,
  };
}

// ─── State types ─────────────────────────────────────────────────────────────

type ProjectsState =
  | { status: 'loading' }
  | { status: 'success'; data: ProjectResponse[] }
  | { status: 'error'; message: string };

type HealthState =
  | { status: 'loading' }
  | { status: 'success'; data: HealthResponse }
  | { status: 'error'; message: string };

type NotificationsState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'success'; data: ReviewNotificationListResponse }
  | { status: 'error'; message: string; denied: boolean };

// ─── Props ────────────────────────────────────────────────────────────────────

export type DashboardProjectsState = ProjectsState;
export type DashboardHealthState = HealthState;

export type DashboardProjectsFetcher = () => Promise<ProjectResponse[]>;
export type DashboardHealthFetcher = () => Promise<HealthResponse>;
export type DashboardNotificationsFetcher = (
  query: ReviewNotificationQuery,
  options?: { signal?: AbortSignal },
) => Promise<ReviewNotificationListResponse>;

export interface DashboardViewProps {
  user: CurrentUser;
  sessionSuspended?: boolean;
  onNavigateToProjects?: () => void;
  onNavigateToNotifications?: () => void;
  /** Estado compartido opcional para evitar consultas duplicadas cuando se monta desde AppShell */
  projectsState?: DashboardProjectsState;
  onRetryProjects?: () => void;
  healthState?: DashboardHealthState;
  onRetryHealth?: () => void;
  /** Injectable for testing */
  projectsFetcher?: DashboardProjectsFetcher;
  healthFetcher?: DashboardHealthFetcher;
  notificationsFetcher?: DashboardNotificationsFetcher;
  /** Injectable clock for testable date calculations */
  now?: () => Date;
}

const defaultProjectsFetcher: DashboardProjectsFetcher = () => fetchProjects();
const defaultHealthFetcher: DashboardHealthFetcher = () => fetchSystemHealth();
const defaultNow = () => new Date();
const defaultNotificationsFetcher: DashboardNotificationsFetcher = (query, options) =>
  getReviewNotifications(query, options);

function SessionNotifications({
  fetcher,
  onNavigateToNotifications,
  sessionSuspended,
}: {
  fetcher: DashboardNotificationsFetcher;
  onNavigateToNotifications?: () => void;
  sessionSuspended: boolean;
}) {
  const [state, setState] = useState<NotificationsState>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  const unauthorized = useRef(false);

  useEffect(() => {
    if (sessionSuspended) {
      if (!unauthorized.current) setState({ status: 'idle' });
      return;
    }
    if (unauthorized.current) return;
    const controller = new AbortController();
    let active = true;
    const markUnauthorized = () => {
      unauthorized.current = true;
      setState({
        status: 'error',
        message: 'No se pudieron consultar las notificaciones. Vuelve a intentarlo.',
        denied: false,
      });
    };
    const onUnauthorized = (event: Event) => {
      const detail = (event as CustomEvent<{ signal?: AbortSignal }>).detail;
      if (detail?.signal === controller.signal) markUnauthorized();
    };
    window.addEventListener('identity:verify-unauthorized', onUnauthorized);
    setState({ status: 'loading' });
    void fetcher({ limit: 5 }, { signal: controller.signal }).then(
      (data) => {
        if (active) setState({ status: 'success', data });
      },
      (err: unknown) => {
        if (!active) return;
        if (err instanceof ReviewNotificationFetchError && err.status === 401) {
          markUnauthorized();
          return;
        }
        const denied = err instanceof ReviewNotificationFetchError && err.status === 403;
        setState({
          status: 'error',
          message:
            err instanceof ReviewNotificationFetchError
              ? err.message
              : 'Error al cargar notificaciones',
          denied,
        });
      },
    );
    return () => {
      active = false;
      window.removeEventListener('identity:verify-unauthorized', onUnauthorized);
      controller.abort();
    };
  }, [fetcher, retry, sessionSuspended]);

  if (sessionSuspended) return null;

  return (
    <NotificationsSummarySection
      state={state}
      onRetry={() => {
        unauthorized.current = false;
        setRetry((value) => value + 1);
      }}
      onNavigateToNotifications={onNavigateToNotifications}
    />
  );
}

// ─── Role label ───────────────────────────────────────────────────────────────

function roleLabel(role: string): string {
  if (role === 'student') return 'Estudiante';
  if (role === 'teacher') return 'Docente';
  return role.charAt(0).toUpperCase() + role.slice(1);
}

// ─── Greeting ─────────────────────────────────────────────────────────────────

function Greeting({ user, now }: { user: CurrentUser; now: Date }) {
  const dateStr = now.toLocaleDateString('es-PE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'America/Lima',
  });
  return (
    <div className="mb-6">
      <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
        <h2 className="text-xl font-bold text-foreground">Bienvenido/a, {user.name}</h2>
        <span className="inline-flex items-center rounded-full border border-primary/25 bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary">
          {roleLabel(user.role)}
        </span>
      </div>
      <p className="mt-1 text-xs capitalize text-foreground-muted">{dateStr}</p>
    </div>
  );
}

// ─── Stat skeletons ───────────────────────────────────────────────────────────

function StatCardSkeleton() {
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-sm">
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 rounded-lg" />
        <Skeleton className="h-3 w-24 rounded" />
      </div>
      <Skeleton className="h-8 w-16 rounded" label="Cargando indicador..." />
    </div>
  );
}

// ─── Health section ───────────────────────────────────────────────────────────

function HealthSection({ state, onRetry }: { state: HealthState; onRetry: () => void }) {
  return (
    <section
      aria-labelledby="health-section-title"
      className="rounded-xl border border-border bg-surface p-5 shadow-sm"
    >
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Server className="h-4 w-4 text-foreground-secondary" aria-hidden="true" />
          <h3 id="health-section-title" className="text-sm font-semibold text-foreground">
            Estado del sistema
          </h3>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={onRetry}
          disabled={state.status === 'loading'}
          aria-label="Actualizar estado del sistema"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${state.status === 'loading' ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Actualizar
        </Button>
      </div>

      {state.status === 'loading' && (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="flex items-center gap-2 text-xs text-foreground-secondary"
        >
          <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden="true" />
          Verificando disponibilidad del backend...
        </div>
      )}

      {state.status === 'success' && (
        <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-3 text-xs">
          <span className="flex items-center gap-1.5 font-medium text-status-success">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            Backend operativo
          </span>
          <span className="text-foreground-muted">v{state.data.version}</span>
          <span className="font-mono text-foreground-muted">{state.data.timestamp}</span>
        </div>
      )}

      {state.status === 'error' && (
        <div
          role="alert"
          aria-live="assertive"
          className="flex items-center gap-2 text-xs text-status-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{state.message}</span>
        </div>
      )}
    </section>
  );
}

// ─── Recent projects (student) ────────────────────────────────────────────────

function RecentProjectsSection({
  projects,
  onNavigateToProjects,
}: {
  projects: ProjectResponse[];
  onNavigateToProjects?: () => void;
}) {
  if (projects.length === 0) {
    return (
      <EmptyState
        icon={<FolderKanban className="h-6 w-6" aria-hidden="true" />}
        title="Sin proyectos registrados"
        description="Todavía no tienes proyectos creados ni asignados."
        action={
          onNavigateToProjects && (
            <Button variant="primary" size="sm" onClick={onNavigateToProjects}>
              Crear primer proyecto
            </Button>
          )
        }
      />
    );
  }
  return (
    <div className="space-y-3">
      {projects.map((p) => (
        <article
          key={p.id}
          className="flex flex-col gap-1 rounded-lg border border-border bg-surface p-4 transition-colors hover:bg-surface-elevated sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="rounded bg-surface-elevated px-1.5 py-0.5 text-xs font-bold text-foreground-secondary">
                {p.courseCode}
              </span>
              <Badge variant={p.status === 'active' ? 'success' : 'neutral'}>
                {p.status === 'active' ? 'Activo' : 'Archivado'}
              </Badge>
            </div>
            <p className="truncate text-sm font-medium text-foreground" title={p.title}>
              {p.title}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1 text-xs text-foreground-muted">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            <time dateTime={p.targetDate}>Entrega: {formatDate(p.targetDate)}</time>
          </div>
        </article>
      ))}
      {onNavigateToProjects && (
        <Button variant="ghost" size="sm" onClick={onNavigateToProjects} className="w-full">
          Ver todos los proyectos
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

// ─── Notifications summary (student only) ─────────────────────────────────────

function NotificationsSummarySection({
  state,
  onRetry,
  onNavigateToNotifications,
}: {
  state: NotificationsState;
  onRetry: () => void;
  onNavigateToNotifications?: () => void;
}) {
  if (state.status === 'idle') return null;

  return (
    <section
      aria-labelledby="notifications-summary-title"
      className="rounded-xl border border-border bg-surface p-5 shadow-sm"
    >
      <div className="mb-3 flex items-center gap-2">
        <Bell className="h-4 w-4 text-foreground-secondary" aria-hidden="true" />
        <h3 id="notifications-summary-title" className="text-sm font-semibold text-foreground">
          Notificaciones recientes
        </h3>
      </div>

      {state.status === 'loading' && (
        <div className="space-y-2">
          <Skeleton className="h-10 w-full rounded-lg" label="Cargando notificaciones..." />
          <Skeleton className="h-10 w-full rounded-lg" />
          <Skeleton className="h-10 w-3/4 rounded-lg" />
        </div>
      )}

      {state.status === 'error' && (
        <ErrorBanner
          message={state.message}
          onRetry={state.denied ? undefined : onRetry}
          retryLabel="Reintentar notificaciones"
        />
      )}

      {state.status === 'success' && state.data.items.length === 0 && (
        <p role="status" className="text-xs text-foreground-secondary">
          No hay notificaciones recientes disponibles.
        </p>
      )}

      {state.status === 'success' && state.data.items.length > 0 && (
        <ol aria-label="Notificaciones recientes de revisión" className="divide-y divide-border">
          {state.data.items.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="flex items-center gap-2 min-w-0">
                {item.status === 'APPROVED' ? (
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-status-success"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertCircle
                    className="h-4 w-4 shrink-0 text-status-warning"
                    aria-hidden="true"
                  />
                )}
                <span className="text-xs font-medium text-foreground">
                  {item.status === 'APPROVED' ? 'Revisión aprobada' : 'Cambios solicitados'}
                </span>
              </div>
              <time dateTime={item.createdAt} className="shrink-0 text-xs text-foreground-muted">
                {formatDate(item.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      )}

      {state.status === 'success' && onNavigateToNotifications && (
        <div className="mt-3 border-t border-border pt-3">
          <Button variant="ghost" size="sm" onClick={onNavigateToNotifications} className="w-full">
            Ver bandeja completa
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      )}
    </section>
  );
}

// ─── Supervised projects (teacher) ───────────────────────────────────────────

function SupervisedProjectsSection({
  projects,
  onNavigateToProjects,
  now,
}: {
  projects: ProjectResponse[];
  onNavigateToProjects?: () => void;
  now: Date;
}) {
  if (projects.length === 0) {
    return (
      <EmptyState
        icon={<FolderKanban className="h-6 w-6" aria-hidden="true" />}
        title="Sin proyectos en este momento"
        description="No hay proyectos disponibles para tu usuario."
      />
    );
  }
  const shown = projects.slice(0, 5);
  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-border">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-border bg-surface-elevated">
              <th className="px-4 py-2.5 text-left font-semibold text-foreground-secondary">
                Proyecto
              </th>
              <th className="px-4 py-2.5 text-left font-semibold text-foreground-secondary">
                Curso
              </th>
              <th className="px-4 py-2.5 text-left font-semibold text-foreground-secondary">
                Estado
              </th>
              <th className="px-4 py-2.5 text-left font-semibold text-foreground-secondary">
                Entrega
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border bg-surface">
            {shown.map((p) => {
              const expired = isExpired(p.targetDate, now);
              const soon = isExpiringSoon(p.targetDate, now);
              return (
                <tr key={p.id} className="transition-colors hover:bg-surface-elevated">
                  <td
                    className="max-w-[200px] truncate px-4 py-2.5 font-medium text-foreground"
                    title={p.title}
                  >
                    {p.title}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-foreground-secondary">
                    {p.courseCode}
                  </td>
                  <td className="px-4 py-2.5">
                    <Badge variant={p.status === 'active' ? 'success' : 'neutral'}>
                      {p.status === 'active' ? 'Activo' : 'Archivado'}
                    </Badge>
                  </td>
                  <td className="px-4 py-2.5">
                    <span
                      className={`flex items-center gap-1 ${expired ? 'text-status-danger' : soon ? 'text-status-warning' : 'text-foreground-secondary'}`}
                    >
                      {expired && (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      {soon && !expired && (
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      )}
                      <time dateTime={p.targetDate}>{formatDate(p.targetDate)}</time>
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {onNavigateToProjects && (
        <Button variant="ghost" size="sm" onClick={onNavigateToProjects} className="w-full">
          Ver todos los proyectos
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

/**
 * Vista de Dashboard diferenciada por rol.
 * - student: proyectos activos, próximos a vencer, notificaciones recientes (3 llamadas en paralelo).
 * - teacher: proyectos en scope, cursos únicos, próximos a vencer (2 llamadas en paralelo).
 * - admin: igual que teacher (permisos no diferenciados aún, sin asumir privilegios extra).
 *
 * Cada sección maneja su propio estado de carga/error/vacío de forma independiente.
 * No realiza llamadas en loop por proyecto.
 */
export const DashboardView: React.FC<DashboardViewProps> = ({
  user,
  sessionSuspended = false,
  onNavigateToProjects,
  onNavigateToNotifications,
  projectsState: controlledProjectsState,
  onRetryProjects,
  healthState: controlledHealthState,
  onRetryHealth,
  projectsFetcher = defaultProjectsFetcher,
  healthFetcher = defaultHealthFetcher,
  notificationsFetcher = defaultNotificationsFetcher,
  now: getNow = defaultNow,
}) => {
  const [currentNow, setCurrentNow] = useState(() => getNow());
  const isStudent = user.role === 'student';

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined;
    const stopTimer = () => {
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    };
    const syncVisibility = () => {
      stopTimer();
      if (document.visibilityState === 'visible') {
        setCurrentNow(getNow());
        timer = setInterval(() => setCurrentNow(getNow()), 60_000);
      }
    };
    document.addEventListener('visibilitychange', syncVisibility);
    syncVisibility();
    return () => {
      stopTimer();
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, [getNow]);

  const isProjectsControlled = controlledProjectsState !== undefined;
  const isHealthControlled = controlledHealthState !== undefined;

  const [internalProjectsState, setInternalProjectsState] = useState<ProjectsState>({
    status: 'loading',
  });
  const [internalHealthState, setInternalHealthState] = useState<HealthState>({
    status: 'loading',
  });

  const projectsState = controlledProjectsState ?? internalProjectsState;
  const healthState = controlledHealthState ?? internalHealthState;

  const loadProjects = useCallback(async () => {
    setInternalProjectsState({ status: 'loading' });
    try {
      const data = await projectsFetcher();
      setInternalProjectsState({ status: 'success', data });
    } catch (err) {
      setInternalProjectsState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Error al cargar proyectos',
      });
    }
  }, [projectsFetcher]);

  const loadHealth = useCallback(async () => {
    setInternalHealthState({ status: 'loading' });
    try {
      const data = await healthFetcher();
      setInternalHealthState({ status: 'success', data });
    } catch (err) {
      setInternalHealthState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Error al verificar el sistema',
      });
    }
  }, [healthFetcher]);

  const handleRetryProjects = onRetryProjects ?? (() => void loadProjects());
  const handleRetryHealth = onRetryHealth ?? (() => void loadHealth());

  // Launch only uncontrolled fetches in parallel on mount — each section fails independently
  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (!isProjectsControlled) {
        setInternalProjectsState({ status: 'loading' });
        void (async () => {
          try {
            const data = await projectsFetcher();
            if (!cancelled) setInternalProjectsState({ status: 'success', data });
          } catch (err) {
            if (!cancelled)
              setInternalProjectsState({
                status: 'error',
                message: err instanceof Error ? err.message : 'Error al cargar proyectos',
              });
          }
        })();
      }

      if (!isHealthControlled) {
        setInternalHealthState({ status: 'loading' });
        void (async () => {
          try {
            const data = await healthFetcher();
            if (!cancelled) setInternalHealthState({ status: 'success', data });
          } catch (err) {
            if (!cancelled)
              setInternalHealthState({
                status: 'error',
                message: err instanceof Error ? err.message : 'Error al verificar el sistema',
              });
          }
        })();
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [isProjectsControlled, isHealthControlled, projectsFetcher, healthFetcher]);

  const stats =
    projectsState.status === 'success' ? computeProjectStats(projectsState.data, currentNow) : null;

  return (
    <div className="space-y-6">
      <Greeting user={user} now={currentNow} />

      {/* ── Stat cards ── */}
      <section aria-label="Indicadores principales">
        {projectsState.status === 'loading' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <StatCardSkeleton />
            <StatCardSkeleton />
            <StatCardSkeleton />
          </div>
        ) : projectsState.status === 'error' ? (
          <ErrorBanner
            title="No se pudieron cargar los proyectos"
            message={projectsState.message}
            onRetry={handleRetryProjects}
          />
        ) : stats ? (
          isStudent ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <StatCard
                icon={FolderOpen}
                value={stats.active}
                label="Proyectos activos"
                sublabel={`de ${stats.total} en total`}
                tone="default"
                aria-label={`Proyectos activos: ${stats.active} de ${stats.total}`}
              />
              <StatCard
                icon={Clock}
                value={stats.expiringSoon}
                label="Próximos a vencer"
                sublabel="en los próximos 7 días"
                tone={stats.expiringSoon > 0 ? 'warning' : 'default'}
                aria-label={`Próximos a vencer: ${stats.expiringSoon}`}
              />
              <StatCard
                icon={AlertTriangle}
                value={stats.expired}
                label="Vencidos"
                sublabel="activos con fecha superada"
                tone={stats.expired > 0 ? 'danger' : 'default'}
                aria-label={`Proyectos vencidos: ${stats.expired}`}
              />
            </div>
          ) : (
            /* teacher / admin */
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <StatCard
                icon={FolderKanban}
                value={stats.total}
                label="Proyectos visibles"
                sublabel={`${stats.active} activos, ${stats.archived} archivados`}
                tone="default"
                aria-label={`Proyectos visibles: ${stats.total}`}
              />
              <StatCard
                icon={Clock}
                value={stats.expiringSoon}
                label="Próximos a vencer"
                sublabel="en los próximos 7 días"
                tone={stats.expiringSoon > 0 ? 'warning' : 'default'}
                aria-label={`Próximos a vencer: ${stats.expiringSoon}`}
              />
              <StatCard
                icon={BookOpen}
                value={stats.uniqueCourses}
                label="Cursos únicos"
                sublabel="en todos los proyectos"
                tone="info"
                aria-label={`Cursos únicos: ${stats.uniqueCourses}`}
              />
            </div>
          )
        ) : null}
      </section>

      {/* ── Projects section ── */}
      {projectsState.status !== 'loading' && projectsState.status !== 'error' && stats && (
        <section
          aria-labelledby={isStudent ? 'recent-projects-title' : 'supervised-projects-title'}
          className="rounded-xl border border-border bg-surface p-5 shadow-sm"
        >
          <h3
            id={isStudent ? 'recent-projects-title' : 'supervised-projects-title'}
            className="mb-4 text-sm font-semibold text-foreground"
          >
            {isStudent ? 'Proyectos recientes' : 'Proyectos activos bajo supervisión'}
          </h3>
          {isStudent ? (
            <RecentProjectsSection
              projects={stats.recent}
              onNavigateToProjects={onNavigateToProjects}
            />
          ) : (
            <SupervisedProjectsSection
              projects={stats.supervisedActive}
              onNavigateToProjects={onNavigateToProjects}
              now={currentNow}
            />
          )}
        </section>
      )}

      {/* ── Notifications summary (student only) ── */}
      {isStudent && (
        <SessionNotifications
          key={user.userId}
          fetcher={notificationsFetcher}
          sessionSuspended={sessionSuspended}
          onNavigateToNotifications={onNavigateToNotifications}
        />
      )}

      {/* ── System health ── */}
      <HealthSection state={healthState} onRetry={handleRetryHealth} />

      {/* ── Admin note (non-student, non-teacher) ── */}
      {user.role !== 'student' && user.role !== 'teacher' && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-status-info/30 bg-status-info-bg p-3 text-xs text-status-info"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            El panel diferenciado para el rol <strong>{user.role}</strong> está en desarrollo. Se
            muestran únicamente los datos autorizados actualmente.
          </span>
        </div>
      )}
    </div>
  );
};
