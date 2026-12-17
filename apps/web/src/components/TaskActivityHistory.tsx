import { useEffect, useState } from 'react';
import type { MembershipResponse, TaskActivityListResponse } from '@is488/shared';
import { getTaskActivity } from '../services/task.service.js';
import { Button } from './ui/index.js';

export type TaskActivityFetcher = (
  projectId: string,
  taskId: string,
  options?: { signal?: AbortSignal },
) => Promise<TaskActivityListResponse>;

const fetchActivity: TaskActivityFetcher = (projectId, taskId, options) =>
  getTaskActivity(projectId, taskId, undefined, options);

const actions = {
  CREATED: 'Creación',
  UPDATED: 'Edición',
  MOVED: 'Movimiento',
  COLUMN_DELETED_REALLOCATION: 'Reasignación por eliminación de columna',
  DELETED: 'Eliminación',
};

export function TaskActivityHistory(props: {
  projectId: string;
  taskId: string;
  fetcher?: TaskActivityFetcher;
  members?: MembershipResponse[];
}) {
  return <History key={`${props.projectId}/${props.taskId}`} {...props} />;
}

function History({
  projectId,
  taskId,
  fetcher = fetchActivity,
  members = [],
}: {
  projectId: string;
  taskId: string;
  fetcher?: TaskActivityFetcher;
  members?: MembershipResponse[];
}) {
  const [events, setEvents] = useState<TaskActivityListResponse>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setEvents([]);
    setError(null);
    setLoading(true);
    void (async () => {
      try {
        const result = await fetcher(projectId, taskId, { signal: controller.signal });
        if (current) setEvents(result);
      } catch (err) {
        if (current) setError(err instanceof Error ? err.message : 'Error desconocido');
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => {
      current = false;
      controller.abort();
    };
  }, [projectId, taskId, fetcher, retry]);

  return (
    <section
      aria-label="Historial de actividad"
      className="space-y-2 rounded-lg border border-border bg-surface-elevated/50 p-3 text-sm text-foreground"
      aria-busy={loading}
    >
      <h3 className="font-semibold text-foreground">Historial de actividad</h3>
      {loading && (
        <p role="status" className="text-xs text-foreground-secondary">
          Cargando historial...
        </p>
      )}
      {error && (
        <div role="status" className="space-y-2">
          <p className="text-xs text-status-danger">No se pudo cargar el historial: {error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRetry((v) => v + 1)}>
            Reintentar historial
          </Button>
        </div>
      )}
      {!loading &&
        !error &&
        (events.length === 0 ? (
          <p role="status" className="text-xs text-foreground-secondary">
            Sin actividad registrada.
          </p>
        ) : (
          <ol className="space-y-2 text-xs text-foreground-secondary">
            {events.map((event) => (
              <li
                key={event.id}
                className="break-words border-b border-border pb-2 last:border-b-0"
              >
                <span className="font-semibold text-foreground">{actions[event.action]}</span> ·{' '}
                <span>
                  Responsable:{' '}
                  {members.find(
                    (member) => member.projectId === projectId && member.userId === event.actorId,
                  )?.name || 'Integrante'}
                </span>{' '}
                ·{' '}
                <time dateTime={event.createdAt} className="font-mono">
                  {new Date(event.createdAt).toISOString()} (UTC)
                </time>
              </li>
            ))}
          </ol>
        ))}
    </section>
  );
}
