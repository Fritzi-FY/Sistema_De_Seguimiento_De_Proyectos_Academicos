import React, { useMemo, useState } from 'react';
import type { ProjectResponse } from '@is488/shared';
import { FolderKanban, Calendar, Clock, User, PlusCircle, Search, ArrowRight } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardFooter,
  EmptyState,
  ErrorBanner,
  Input,
  Skeleton,
} from './ui/index.js';

export interface ProjectListProps {
  projects: ProjectResponse[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onOpenCreateModal: () => void;
  onSelectProject?: (project: ProjectResponse) => void;
}

type StatusFilter = 'all' | 'active' | 'archived';

function formatUtcDate(isoString: string): string {
  try {
    return new Date(isoString).toLocaleDateString('es-PE', { timeZone: 'UTC' });
  } catch {
    return isoString.split('T')[0] ?? isoString;
  }
}

export const ProjectList: React.FC<ProjectListProps> = ({
  projects,
  loading,
  error,
  onRetry,
  onOpenCreateModal,
  onSelectProject,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const counts = useMemo(() => {
    let active = 0;
    let archived = 0;
    for (const project of projects) {
      if (project.status === 'active') active += 1;
      else archived += 1;
    }
    return { all: projects.length, active, archived };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return projects.filter((project) => {
      if (statusFilter !== 'all' && project.status !== statusFilter) {
        return false;
      }
      if (!query) return true;
      return (
        project.title.toLowerCase().includes(query) ||
        project.courseCode.toLowerCase().includes(query) ||
        (project.description?.toLowerCase().includes(query) ?? false) ||
        project.creatorId.toLowerCase().includes(query)
      );
    });
  }, [projects, searchQuery, statusFilter]);

  if (loading) {
    return (
      <div role="status" aria-live="polite" aria-busy="true" className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-medium text-foreground-secondary">
            Cargando proyectos académicos...
          </p>
          <Skeleton className="h-9 w-36" />
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((item) => (
            <Card key={item} className="p-5 space-y-4">
              <div className="flex items-center justify-between">
                <Skeleton className="h-5 w-20" />
                <Skeleton className="h-5 w-16 rounded-full" />
              </div>
              <Skeleton className="h-6 w-3/4" />
              <Skeleton className="h-12 w-full" />
              <div className="space-y-2 border-t border-border pt-3">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-full" />
              </div>
            </Card>
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <ErrorBanner
        title="Error al cargar proyectos"
        message={error}
        onRetry={onRetry}
        retryLabel="Reintentar consulta"
      />
    );
  }

  if (projects.length === 0) {
    return (
      <div data-testid="empty-projects-state">
        <EmptyState
          icon={<FolderKanban className="h-7 w-7" aria-hidden="true" />}
          title="No hay proyectos registrados"
          description="Actualmente no tienes proyectos creados ni asignados. Comienza registrando tu primer proyecto académico para el curso."
          action={
            <Button type="button" size="sm" onClick={onOpenCreateModal}>
              <PlusCircle className="h-4 w-4" aria-hidden="true" />
              Crear Proyecto
            </Button>
          }
        />
      </div>
    );
  }

  const filterOptions: Array<{ value: StatusFilter; label: string; count: number }> = [
    { value: 'all', label: 'Todos', count: counts.all },
    { value: 'active', label: 'Activos', count: counts.active },
    { value: 'archived', label: 'Archivados', count: counts.archived },
  ];

  const hasActiveFilters = searchQuery.trim().length > 0 || statusFilter !== 'all';

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-base font-bold text-foreground sm:text-lg">
            Tus Proyectos Académicos ({projects.length})
          </h3>
          {hasActiveFilters && (
            <p className="text-xs text-foreground-secondary">
              Mostrando {filteredProjects.length} de {projects.length} proyectos
            </p>
          )}
        </div>
        <Button
          type="button"
          size="sm"
          onClick={onOpenCreateModal}
          className="self-start sm:self-auto"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          Nuevo Proyecto
        </Button>
      </div>

      {/* Barra de búsqueda y filtros de estado */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 min-w-0">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-foreground-muted"
            aria-hidden="true"
          />
          <Input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Buscar proyectos"
            placeholder="Buscar por título, código de curso o creador..."
            className="pl-9"
          />
        </div>

        <div
          role="group"
          aria-label="Filtrar proyectos por estado"
          className="flex flex-wrap items-center gap-1.5"
        >
          {filterOptions.map((option) => {
            const selected = statusFilter === option.value;
            return (
              <Button
                key={option.value}
                type="button"
                size="sm"
                variant={selected ? 'primary' : 'outline'}
                aria-pressed={selected}
                onClick={() => setStatusFilter(option.value)}
              >
                {option.label} ({option.count})
              </Button>
            );
          })}
        </div>
      </div>

      {filteredProjects.length === 0 ? (
        <div data-testid="empty-filtered-projects-state">
          <EmptyState
            icon={<Search className="h-6 w-6" aria-hidden="true" />}
            title="No se encontraron proyectos"
            description="Ningún proyecto coincide con los criterios de búsqueda o estado seleccionados."
            action={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('all');
                }}
              >
                Limpiar filtros
              </Button>
            }
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filteredProjects.map((project) => (
            <Card
              key={project.id}
              data-testid={`project-card-${project.id}`}
              className="flex flex-col justify-between transition-shadow hover:border-border-strong hover:shadow-md"
            >
              <CardContent className="flex flex-1 flex-col justify-between space-y-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant="neutral" className="font-bold">
                      {project.courseCode}
                    </Badge>
                    <Badge variant={project.status === 'active' ? 'success' : 'neutral'}>
                      {project.status === 'active' ? 'Activo' : 'Archivado'}
                    </Badge>
                  </div>

                  <h4
                    className="mt-3 line-clamp-2 break-words text-base font-bold text-foreground"
                    title={project.title}
                  >
                    {project.title}
                  </h4>

                  {project.description && (
                    <p className="mt-2 line-clamp-3 break-words text-xs leading-relaxed text-foreground-secondary">
                      {project.description}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 border-t border-border pt-3 text-xs text-foreground-secondary">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
                      Inicio:
                    </span>
                    <span className="font-mono font-medium text-foreground">
                      {formatUtcDate(project.startDate)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
                      Entrega:
                    </span>
                    <span className="font-mono font-medium text-foreground">
                      {formatUtcDate(project.targetDate)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-foreground-muted">
                    <span className="flex items-center gap-1">
                      <User className="h-3 w-3" aria-hidden="true" />
                      Creador:
                    </span>
                    <span className="max-w-[140px] truncate font-mono text-foreground-secondary">
                      {project.creatorId}
                    </span>
                  </div>
                </div>
              </CardContent>

              {onSelectProject && (
                <CardFooter className="justify-stretch">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => onSelectProject(project)}
                    data-testid={`view-project-btn-${project.id}`}
                    className="w-full"
                  >
                    Ver detalle e integrantes
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </CardFooter>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
