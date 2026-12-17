import type { CurrentUser } from '@is488/shared';
import React, { useEffect, useState, useCallback } from 'react';
import { DEFAULT_DEV_IDENTITY } from '../services/dev-identity.js';
import type { HealthResponse, ProjectResponse, CreateProjectRequest } from '@is488/shared';
import { fetchProjects, createProject } from '../services/project.service.js';
import { ProjectList } from './ProjectList.js';
import { CreateProjectModal } from './CreateProjectModal.js';
import { ProjectDetail } from './ProjectDetail.js';
import { ReviewNotificationInbox } from './ReviewNotificationInbox.js';
import { DashboardView } from './dashboard/DashboardView.js';
import { AppLayout, type AppNavItem } from './layout/AppLayout.js';
import { Bell, FolderKanban, LayoutDashboard, UserRound } from 'lucide-react';
import { Button } from './ui/Button.js';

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
  projectsFetcher = defaultProjectsFetcher,
  projectCreator = defaultProjectCreator,
}) => {
  // Estado de proyectos
  const [projects, setProjects] = useState<ProjectResponse[]>([]);
  const [selectedProject, setSelectedProject] = useState<ProjectResponse | null>(null);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [view, setView] = useState<'dashboard' | 'projects' | 'notifications' | 'account'>(() =>
    user ? 'dashboard' : 'projects',
  );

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
    void loadProjects();
  }, [loadProjects]);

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
    ...(user
      ? [
          {
            id: 'account',
            label: 'Mi cuenta',
            icon: UserRound,
            active: view === 'account',
            onSelect: () => setView('account'),
          },
        ]
      : []),
  ];

  const breadcrumb =
    view === 'dashboard' && user
      ? 'Inicio'
      : view === 'account' && user
        ? 'Mi cuenta'
        : view === 'notifications' && user?.role === 'student'
          ? 'Notificaciones'
          : selectedProject
            ? `Proyectos / ${selectedProject.title}`
            : 'Proyectos';

  return (
    <AppLayout
      user={user}
      devIdentityLabel="Estudiante"
      navItems={navItems}
      breadcrumb={breadcrumb}
      onSignOut={onSignOut}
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
        />
      ) : view === 'account' && user ? (
        <section
          aria-labelledby="account-title"
          className="space-y-4 rounded-xl border border-border bg-surface p-5"
        >
          <h2 id="account-title" className="text-xl font-semibold">
            Mi cuenta
          </h2>
          <p>{user.name}</p>
          <p>{user.email}</p>
          {user.googleLinked === true ? (
            <p>Google institucional está vinculado.</p>
          ) : user.googleLinked === false ? (
            <div className="space-y-3">
              <p>Google institucional no está vinculado.</p>
              {onOpenGoogleLink && (
                <Button type="button" disabled={signingOut} onClick={onOpenGoogleLink}>
                  Vincular Google institucional
                </Button>
              )}
            </div>
          ) : (
            <p>No se pudo comprobar la vinculación de Google.</p>
          )}
        </section>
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

      {/* Modal de creación de proyecto */}
      <CreateProjectModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleCreateProject}
      />
    </AppLayout>
  );
};
