import { useState } from 'react';
import { ListTasksQuerySchema } from '@is488/shared';
import type { BoardColumnResponse, ListTasksQuery, MembershipResponse } from '@is488/shared';
import { Button, Card, Input, Select } from './ui/index.js';

export type TaskFilters = Pick<
  ListTasksQuery,
  'search' | 'columnId' | 'priority' | 'label' | 'assigneeId'
>;

interface Props {
  columns: BoardColumnResponse[];
  columnsLoading: boolean;
  columnsError: string | null;
  members: MembershipResponse[];
  onRetryColumns: () => void;
  onApply: (filters: TaskFilters) => void;
}

export function TaskFiltersBar({
  columns,
  columnsLoading,
  columnsError,
  members,
  onRetryColumns,
  onApply,
}: Props) {
  const [draft, setDraft] = useState({
    search: '',
    columnId: '',
    priority: '',
    label: '',
    assigneeId: '',
  });
  const [error, setError] = useState<string | null>(null);

  return (
    <Card className="p-4">
      <form
        aria-label="Filtros de tareas"
        className="space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = ListTasksQuerySchema.safeParse({
            page: 1,
            limit: 20,
            search: draft.search.trim() || undefined,
            columnId: draft.columnId || undefined,
            priority: draft.priority || undefined,
            label: draft.label.trim() || undefined,
            assigneeId: draft.assigneeId.trim() || undefined,
          });
          if (!parsed.success) {
            setError(parsed.error.issues.map((issue) => issue.message).join(', '));
            return;
          }
          setError(null);
          const { search, columnId, priority, label, assigneeId } = parsed.data;
          onApply({
            ...(search ? { search } : {}),
            ...(columnId ? { columnId } : {}),
            ...(priority ? { priority } : {}),
            ...(label ? { label } : {}),
            ...(assigneeId ? { assigneeId } : {}),
          });
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5 text-sm font-medium text-foreground">
            <span>Buscar texto</span>
            <Input
              value={draft.search}
              hasError={Boolean(error)}
              aria-describedby={error ? 'task-filter-error' : 'task-search-help'}
              onChange={(event) => setDraft({ ...draft, search: event.target.value })}
            />
          </label>
          <label className="space-y-1.5 text-sm font-medium text-foreground">
            <span>Columna</span>
            <Select
              value={draft.columnId}
              disabled={columnsLoading || columnsError !== null}
              onChange={(event) => setDraft({ ...draft, columnId: event.target.value })}
            >
              <option value="">Todas las columnas</option>
              {columns.map((column) => (
                <option key={column.id} value={column.id}>
                  {column.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-foreground">
            <span>Prioridad</span>
            <Select
              value={draft.priority}
              onChange={(event) => setDraft({ ...draft, priority: event.target.value })}
            >
              <option value="">Todas las prioridades</option>
              <option value="LOW">Baja</option>
              <option value="MEDIUM">Media</option>
              <option value="HIGH">Alta</option>
              <option value="URGENT">Urgente</option>
            </Select>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-foreground">
            <span>Responsable</span>
            <Select
              value={draft.assigneeId}
              aria-describedby="task-assignee-help"
              onChange={(event) => setDraft({ ...draft, assigneeId: event.target.value })}
            >
              <option value="">Todos los responsables</option>
              {members
                .filter(
                  (member) =>
                    member.status === 'active' &&
                    ListTasksQuerySchema.safeParse({
                      page: 1,
                      limit: 20,
                      assigneeId: member.userId,
                    }).success,
                )
                .map((member) => (
                  <option key={member.userId} value={member.userId}>
                    {member.name || 'Integrante'}
                  </option>
                ))}
            </Select>
          </label>
          <label className="space-y-1.5 text-sm font-medium text-foreground">
            <span>Etiqueta exacta</span>
            <Input
              value={draft.label}
              hasError={Boolean(error)}
              aria-describedby={error ? 'task-filter-error' : 'task-label-help'}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
            />
          </label>
        </div>

        <div className="space-y-1 text-xs text-foreground-secondary">
          <p id="task-search-help">Busca en título o descripción, hasta 100 caracteres.</p>
          <p id="task-label-help">
            Etiqueta exacta, distingue mayúsculas, hasta 30 caracteres. Los filtros se combinan.
          </p>
          <p id="task-assignee-help">Selecciona un integrante activo del proyecto.</p>
        </div>

        {columnsLoading && (
          <p role="status" className="text-xs font-medium text-foreground-secondary">
            Cargando columnas...
          </p>
        )}

        {columnsError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-danger/30 bg-status-danger-bg p-3 text-sm text-foreground"
          >
            <p className="text-xs text-status-danger">
              No se pudieron cargar las columnas: {columnsError}
            </p>
            <Button type="button" variant="danger" size="sm" onClick={onRetryColumns}>
              Reintentar columnas
            </Button>
          </div>
        )}

        {error && (
          <p id="task-filter-error" role="alert" className="text-xs font-medium text-status-danger">
            Revisa los filtros: {error}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <Button type="submit" size="sm">
            Aplicar filtros
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setDraft({ search: '', columnId: '', priority: '', label: '', assigneeId: '' });
              setError(null);
              onApply({});
            }}
          >
            Limpiar filtros
          </Button>
        </div>
      </form>
    </Card>
  );
}
