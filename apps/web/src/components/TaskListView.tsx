import { useEffect, useState } from 'react';
import type {
  BoardResponse,
  ListTasksQuery,
  MembershipResponse,
  PaginatedTasksResponse,
  TaskPriorityDto,
} from '@is488/shared';
import { getTasks } from '../services/task.service.js';
import { getBoard } from '../services/board.service.js';
import { TaskFiltersBar } from './TaskFiltersBar.js';
import { Badge, Button, Card, EmptyState, Skeleton, type BadgeVariant } from './ui/index.js';
import { ClipboardList, RefreshCw } from 'lucide-react';

export type TaskPageFetcher = (
  projectId: string,
  query: ListTasksQuery,
  options?: { signal?: AbortSignal },
) => Promise<PaginatedTasksResponse>;

const fetchPage: TaskPageFetcher = (id, query, options) => getTasks(id, query, undefined, options);
const fetchBoard = (id: string, options?: { signal?: AbortSignal }) =>
  getBoard(id, undefined, options);

const PRIORITY_BADGE: Record<TaskPriorityDto, { label: string; variant: BadgeVariant }> = {
  LOW: { label: 'Baja', variant: 'neutral' },
  MEDIUM: { label: 'Media', variant: 'info' },
  HIGH: { label: 'Alta', variant: 'warning' },
  URGENT: { label: 'Urgente', variant: 'danger' },
};

export interface TaskListViewProps {
  refreshKey?: number;
  projectId: string;
  members?: MembershipResponse[];
  tasksFetcher?: TaskPageFetcher;
  boardFetcher?: (projectId: string, options?: { signal?: AbortSignal }) => Promise<BoardResponse>;
}

export function TaskListView(props: TaskListViewProps) {
  return <ProjectTaskList key={props.projectId} {...props} />;
}

function ProjectTaskList({
  refreshKey = 0,
  projectId,
  members = [],
  tasksFetcher = fetchPage,
  boardFetcher = fetchBoard,
}: TaskListViewProps) {
  const [query, setQuery] = useState<ListTasksQuery>({ page: 1, limit: 20 });
  const [board, setBoard] = useState<BoardResponse | null>(null);
  const [columnsLoading, setColumnsLoading] = useState(true);
  const [columnsError, setColumnsError] = useState<string | null>(null);
  const [columnsRetry, setColumnsRetry] = useState(0);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<PaginatedTasksResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setBoard(null);
    setColumnsError(null);
    setColumnsLoading(true);
    void (async () => {
      try {
        const result = await boardFetcher(projectId, { signal: controller.signal });
        if (current) setBoard(result);
      } catch (err) {
        if (current) setColumnsError(err instanceof Error ? err.message : 'Error desconocido');
      } finally {
        if (current) setColumnsLoading(false);
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [projectId, boardFetcher, columnsRetry, refreshKey]);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setLoading(true);
    setData(null);
    setError(null);
    void (async () => {
      try {
        const result = await tasksFetcher(projectId, query, {
          signal: controller.signal,
        });
        if (current) setData(result);
      } catch (err) {
        if (current)
          setError(err instanceof Error ? err.message : 'No se pudieron cargar las tareas');
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [projectId, query, retry, tasksFetcher, refreshKey]);

  return (
    <div aria-label="Lista de tareas" aria-busy={loading} className="space-y-4">
      <TaskFiltersBar
        members={members.filter((member) => member.projectId === projectId)}
        columns={board?.columns ?? []}
        columnsLoading={columnsLoading}
        columnsError={columnsError}
        onRetryColumns={() => setColumnsRetry((value) => value + 1)}
        onApply={(filters) => setQuery({ ...filters, page: 1, limit: 20 })}
      />

      {loading && (
        <Card className="space-y-3 p-4">
          <p role="status" className="text-sm font-medium text-foreground-secondary">
            Cargando lista de tareas...
          </p>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </Card>
      )}

      {error && (
        <div
          role="alert"
          className="space-y-3 rounded-xl border border-status-danger/30 bg-status-danger-bg p-4 text-foreground"
        >
          <p className="text-sm font-medium text-status-danger">
            No se pudo cargar la lista: {error}
          </p>
          <Button type="button" variant="danger" size="sm" onClick={() => setRetry((v) => v + 1)}>
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Reintentar
          </Button>
        </div>
      )}

      {data && !loading && (
        <>
          {data.items.length === 0 ? (
            <EmptyState
              icon={<ClipboardList className="h-6 w-6" aria-hidden="true" />}
              title="Sin coincidencias"
              description="No hay tareas que coincidan con los filtros aplicados."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm text-foreground">
                  <caption className="sr-only">Tareas del proyecto, página {data.page}</caption>
                  <thead className="border-b border-border bg-surface-elevated text-xs uppercase tracking-wide text-foreground-secondary">
                    <tr>
                      <th scope="col" className="p-3.5 font-semibold">
                        Tarea
                      </th>
                      <th scope="col" className="p-3.5 font-semibold">
                        Prioridad
                      </th>
                      <th scope="col" className="p-3.5 font-semibold">
                        Fecha límite (UTC)
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {data.items.map((task) => {
                      const priority = PRIORITY_BADGE[task.priority] ?? PRIORITY_BADGE.MEDIUM;
                      return (
                        <tr
                          key={task.id}
                          className="transition-colors hover:bg-surface-elevated/60"
                        >
                          <th
                            scope="row"
                            className="max-w-sm break-words p-3.5 font-medium text-foreground"
                          >
                            {task.title}
                          </th>
                          <td className="p-3.5">
                            <Badge variant={priority.variant}>{priority.label}</Badge>
                          </td>
                          <td className="p-3.5 font-mono text-xs text-foreground-secondary">
                            {task.dueDate ? task.dueDate.slice(0, 10) : 'Sin fecha'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
          <p role="status" className="text-sm text-foreground-secondary">
            {data.totalItems === 0
              ? '0 tareas'
              : `${data.totalItems} tareas · Página ${data.page} de ${data.totalPages} · ${data.limit} por página`}
          </p>
        </>
      )}

      <nav aria-label="Paginación de tareas" className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={loading || !data || data.totalItems === 0 || data.page <= 1}
          onClick={() => setQuery((current) => ({ ...current, page: data!.page - 1 }))}
        >
          Anterior
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={loading || !data || data.totalItems === 0 || data.page >= data.totalPages}
          onClick={() => setQuery((current) => ({ ...current, page: data!.page + 1 }))}
        >
          Siguiente
        </Button>
      </nav>
    </div>
  );
}
