import type { CurrentUser } from '@is488/shared';
import React, { useEffect, useState, useCallback } from 'react';
import { DEFAULT_DEV_IDENTITY } from '../services/dev-identity.js';
import type { HealthResponse, ProjectResponse, CreateProjectRequest } from '@is488/shared';
import { fetchSystemHealth } from '../services/health.service.js';
import { fetchProjects, createProject } from '../services/project.service.js';
import { ProjectList } from './ProjectList.js';
import { CreateProjectModal } from './CreateProjectModal.js';
import { ProjectDetail } from './ProjectDetail.js';
import { ReviewNotificationInbox } from './ReviewNotificationInbox.js';
import { DashboardView } from './dashboard/DashboardView.js';
import { AppLayout, type AppNavItem } from './layout/AppLayout.js';
import {
  Activity,
  Bell,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RefreshCw,
  Server,
  FolderKanban,
  LayoutDashboard,
  Info,
} from 'lucide-react';

export interface AppShellProps {
  user?: CurrentUser;
  sessionSuspended?: boolean;
  onSignOut?: () => void;
  onOpenGoogleLink?: () => void;
  signingOut?: boolean;
  signOutError?: string;
  healthFetcher?: () => Promise<HealthResponse>;
  projectsFetcher?: () => Promise<ProjectResponse[]>;
  projectCreator?: (data: CreateProjectRequest) => Promise<ProjectResponse>;
}

type HealthState =
  | { status: 'loading' }
  | { status: 'success'; data: HealthResponse }
  | { status: 'error'; message: string };

const defaultProjectsFetcher = () => fetchProjects();
const defaultProjectCreator = (data: CreateProjectRequest) => createProject(data);

/**
 * Shell principal accesible de la aplicación que muestra la identidad institucional,
 * el estado operativo del backend (/api/health) y el gestor de proyectos académicos.
 */
export const AppShell: React.FC<AppShellProps> = ({
  user,
  sessionSuspended = false,
  onSignOut,
  onOpenGoogleLink,
  signingOut = false,
  signOutError,
  healthFetcher = fetchSystemHealth,
  projectsFetcher = defaultProjectsFetcher,
  projectCreator = defaultProjectCreator,
}) => {
  const [healthState, setHealthState] = useState<HealthState>({ status: 'loading' });

  // Estado de proyectos
  const [projects, setProjects] = useState<ProjectResponse[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectResponse | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [view, setView] = useState<'dashboard' | 'projects' | 'notifications'>(() =>
    user ? 'dashboard' : 'projects',
  );

  const loadHealth = useCallback(async () => {
    setHealthState({ status: 'loading' });
    try {
      const data = await healthFetcher();
      setHealthState({ status: 'success', data });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Error desconocido al conectar con el servidor';
      setHealthState({ status: 'error', message });
    }
  }, [healthFetcher]);

  const loadProjects = useCallback(async () => {
    setLoadingProjects(true);
    setProjectsError(null);
    try {
      const data = await projectsFetcher();
      setProjects(data);
    } catch (err) {
      setProjectsError(
        err instanceof Error ? err.message : 'Error al cargar los proyectos académicos',
      );
    } finally {
      setLoadingProjects(false);
    }
  }, [projectsFetcher]);

  const handleCreateProject = async (data: CreateProjectRequest) => {
    const created = await projectCreator(data);
    setProjects((prev) => [created, ...prev]);
  };

  useEffect(() => {
    void loadHealth();
    void loadProjects();
  }, [loadHealth, loadProjects]);

  useEffect(() => {
    if (!user && view === 'dashboard') {
      setView('projects');
    }
  }, [user, view]);

  const navigateToProjects = () => {
    if (view !== 'projects') setSelectedProject(null);
    setView('projects');
  };

  const navItems: AppNavItem[] = [
    ...(user
      ? [
          {
            id: 'dashboard',
            label: 'Inicio',
            icon: LayoutDashboard,
            active: view === 'dashboard',
            onSelect: () => setView('dashboard'),
          },
        ]
      : []),
    {
      id: 'projects',
      label: 'Proyectos',
      icon: FolderKanban,
      active: view === 'projects',
      onSelect: navigateToProjects,
    },
    ...(user?.role === 'student'
      ? [
          {
            id: 'notifications',
            label: 'Notificaciones',
            icon: Bell,
            active: view === 'notifications',
            onSelect: () => setView('notifications'),
          },
        ]
      : []),
  ];

  const breadcrumb =
    view === 'dashboard' && user
      ? 'Inicio'
      : view === 'notifications' && user?.role === 'student'
        ? 'Notificaciones'
        : selectedProject
          ? `Proyectos / ${selectedProject.title}`
          : 'Proyectos';

  return (
    <AppLayout
      user={user}
      devIdentityLabel={`Sesión Dev: ${DEFAULT_DEV_IDENTITY.userId} (Estudiante)`}
      navItems={navItems}
      breadcrumb={breadcrumb}
      onSignOut={onSignOut}
      onOpenGoogleLink={onOpenGoogleLink}
      signingOut={signingOut}
      signOutError={signOutError}
    >
      {view === 'dashboard' && user ? (
        <DashboardView
          user={user}
          sessionSuspended={sessionSuspended}
          onNavigateToProjects={navigateToProjects}
          onNavigateToNotifications={() => setView('notifications')}
          projectsState={
            loadingProjects
              ? { status: 'loading' }
              : projectsError
                ? { status: 'error', message: projectsError }
                : { status: 'success', data: projects }
          }
          onRetryProjects={() => void loadProjects()}
          healthState={healthState}
          onRetryHealth={() => void loadHealth()}
        />
      ) : view === 'notifications' && user?.role === 'student' ? (
        sessionSuspended ? (
          <p role="status">Comprobando acceso a las notificaciones...</p>
        ) : (
          <ReviewNotificationInbox user={user} />
        )
      ) : (
        <section aria-labelledby="projects-section-title">
          {selectedProject ? (
            <ProjectDetail
              project={selectedProject}
              currentUserId={user?.userId ?? DEFAULT_DEV_IDENTITY.userId}
              onBack={() => setSelectedProject(null)}
            />
          ) : (
            <>
              <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <div>
                  <div className="flex items-center space-x-2">
                    <FolderKanban className="h-6 w-6 text-primary" aria-hidden="true" />
                    <h2
                      id="projects-section-title"
                      className="text-xl font-bold tracking-tight text-foreground"
                    >
                      Gestión de Proyectos Académicos
                    </h2>
                  </div>
                  <p className="mt-1 text-xs text-foreground-secondary">
                    Crea y monitorea tus proyectos asignados con cronogramas y trazabilidad
                    académica.
                  </p>
                </div>

                {/* Aviso de persistencia */}
                <div className="inline-flex items-center rounded-lg border border-status-info/30 bg-status-info-bg px-3 py-1.5 text-xs text-status-info">
                  <Info className="mr-1.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {user
                      ? 'Datos persistidos en PostgreSQL.'
                      : 'Modo desarrollo: almacenamiento volátil en memoria RAM (ADR-003).'}
                  </span>
                </div>
              </div>

              <ProjectList
                projects={projects}
                loading={loadingProjects}
                error={projectsError}
                onRetry={loadProjects}
                onOpenCreateModal={() => setIsModalOpen(true)}
                onSelectProject={(p) => setSelectedProject(p)}
              />
            </>
          )}
        </section>
      )}

      {/* Tarjeta de estado de salud del sistema (oculta en dashboard donde ya se muestra) */}
      {!(view === 'dashboard' && user) && (
        <section
          aria-labelledby="health-card-title"
          className="rounded-xl border border-border bg-surface p-6 shadow-sm"
        >
          <div className="flex items-center justify-between border-b border-border pb-4">
            <div className="flex items-center space-x-2">
              <Server className="h-5 w-5 text-primary" aria-hidden="true" />
              <h3 id="health-card-title" className="text-base font-semibold text-foreground">
                Diagnóstico de Disponibilidad Operativa
              </h3>
            </div>

            <button
              type="button"
              onClick={() => void loadHealth()}
              disabled={healthState.status === 'loading'}
              className="inline-flex min-h-11 items-center rounded-md border border-border-strong bg-surface px-3 py-1.5 text-xs font-medium text-foreground shadow-sm transition-colors hover:bg-surface-elevated focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:opacity-50 lg:min-h-9"
              aria-label="Reintentar comprobación de salud del sistema"
            >
              <RefreshCw
                className={`mr-1.5 h-3.5 w-3.5 ${healthState.status === 'loading' ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Actualizar
            </button>
          </div>

          <div className="mt-6">
            {healthState.status === 'loading' && (
              <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="flex items-center space-x-3 rounded-lg border border-status-info/25 bg-status-info-bg p-4 text-status-info"
              >
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                <span className="text-sm font-medium">
                  Consultando disponibilidad operativa en el backend (/api/health)...
                </span>
              </div>
            )}

            {healthState.status === 'success' && (
              <div
                role="status"
                aria-live="polite"
                className="space-y-4 rounded-lg border border-status-success/30 bg-status-success-bg p-4"
              >
                <div className="flex items-center space-x-2.5">
                  <CheckCircle2 className="h-5 w-5 text-status-success" aria-hidden="true" />
                  <span className="text-sm font-semibold text-foreground">
                    Backend conectado y operativo
                  </span>
                  <span className="rounded-full bg-status-success/15 px-2.5 py-0.5 text-xs font-bold text-status-success">
                    {healthState.data.status.toUpperCase()}
                  </span>
                </div>

                <dl className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
                  <div className="rounded-md border border-border bg-surface p-3">
                    <dt className="text-foreground-muted">Versión del sistema</dt>
                    <dd className="mt-1 font-mono font-semibold text-foreground">
                      {healthState.data.version}
                    </dd>
                  </div>
                  <div className="rounded-md border border-border bg-surface p-3">
                    <dt className="text-foreground-muted">Marca temporal del servidor (UTC)</dt>
                    <dd className="mt-1 font-mono font-semibold text-foreground">
                      {healthState.data.timestamp}
                    </dd>
                  </div>
                </dl>
              </div>
            )}

            {healthState.status === 'error' && (
              <div
                role="alert"
                aria-live="assertive"
                className="space-y-3 rounded-lg border border-status-danger/30 bg-status-danger-bg p-4 text-foreground"
              >
                <div className="flex items-center space-x-2.5">
                  <AlertCircle className="h-6 w-6 text-status-danger" aria-hidden="true" />
                  <span className="text-sm font-semibold text-status-danger">
                    No fue posible conectar con el backend
                  </span>
                </div>
                <p className="text-xs text-foreground-secondary">{healthState.message}</p>
                <div>
                  <button
                    type="button"
                    onClick={() => void loadHealth()}
                    className="inline-flex min-h-11 items-center rounded-md bg-status-danger px-3 py-1.5 text-xs font-semibold text-status-danger-foreground shadow-sm transition-colors hover:bg-status-danger/90 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 lg:min-h-9"
                  >
                    Reintentar conexión
                  </button>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Guía informativa de la línea base */}
      <section className="rounded-xl border border-border bg-surface p-6 shadow-sm">
        <div className="flex items-center space-x-2 text-foreground">
          <Activity className="h-5 w-5 text-foreground-secondary" aria-hidden="true" />
          <h3 className="text-base font-semibold">Arquitectura y Gobernanza</h3>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-foreground-secondary">
          Esta interfaz integra el primer flujo vertical de negocio académico. El frontend SPA en
          React y Vite consume la API en Cloudflare Workers / Hono validada con contratos Zod en{' '}
          <code className="rounded bg-surface-elevated px-1 py-0.5 font-mono text-foreground">
            @is488/shared
          </code>
          . Las consultas de proyectos aplican aislamiento estricto en el servidor y operan sobre el
          adaptador de persistencia configurado en el servidor.
        </p>
      </section>

      {/* Modal de creación de proyecto */}
      <CreateProjectModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateProject}
      />
    </AppLayout>
  );
};
