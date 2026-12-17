import { useEffect, useState } from 'react';
import { UpdateTaskSchema } from '@is488/shared';
import type { MembershipResponse } from '@is488/shared';
import { getMembers } from '../services/membership.service.js';
import { Button } from './ui/index.js';

export function TaskAssigneePicker({
  projectId,
  selectedIds,
  currentIds = [],
  onChange,
  disabled = false,
  membersFetcher = getMembers,
  onMembersLoaded,
  legend = 'Editar responsables',
}: {
  projectId: string;
  selectedIds: string[];
  currentIds?: string[];
  onChange: (ids: string[]) => void;
  disabled?: boolean;
  membersFetcher?: (projectId: string) => Promise<MembershipResponse[]>;
  onMembersLoaded?: (members: MembershipResponse[]) => void;
  legend?: string;
}) {
  const [members, setMembers] = useState<MembershipResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let current = true;
    setMembers([]);
    setError(null);
    setLoading(true);
    void (async () => {
      try {
        const result = await membersFetcher(projectId);
        if (current) {
          const activeMembers = result.filter(
            (member) => member.projectId === projectId && member.status === 'active',
          );
          setMembers(activeMembers);
          onMembersLoaded?.(activeMembers);
        }
      } catch (err) {
        if (current) {
          onMembersLoaded?.([]);
          setError(err instanceof Error ? err.message : 'No se pudieron consultar los miembros');
        }
      } finally {
        if (current) setLoading(false);
      }
    })();
    return () => {
      current = false;
    };
  }, [projectId, membersFetcher, onMembersLoaded, retry]);

  return (
    <fieldset
      disabled={disabled}
      className="space-y-2 rounded-lg border border-border bg-surface-elevated/50 p-3 text-sm text-foreground"
    >
      <legend className="px-1 text-sm font-semibold text-foreground">{legend}</legend>
      {loading && (
        <p role="status" className="text-xs text-foreground-secondary">
          Cargando miembros activos...
        </p>
      )}
      {error && (
        <div role="status" className="space-y-2">
          <p className="text-xs text-status-danger">No se pudieron cargar los miembros: {error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setRetry((v) => v + 1)}>
            Reintentar miembros
          </Button>
        </div>
      )}
      {!loading && !error && members.length === 0 && (
        <p className="text-xs text-foreground-secondary">
          No hay miembros activos disponibles para asignar.
        </p>
      )}
      {[...new Set([...currentIds, ...selectedIds, ...members.map((member) => member.userId)])].map(
        (id) => {
          const active = members.some((member) => member.userId === id);
          const compatible = UpdateTaskSchema.safeParse({ assigneeIds: [id] }).success;
          const checked = selectedIds.includes(id);
          return (
            <label
              key={id}
              className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1 break-all transition-colors hover:bg-surface-elevated"
            >
              <input
                type="checkbox"
                checked={checked}
                disabled={!checked && (!active || !compatible || loading || error !== null)}
                onChange={(event) => {
                  if (event.target.checked && (!active || !compatible || loading || error)) return;
                  onChange(
                    event.target.checked
                      ? [...new Set([...selectedIds, id])]
                      : selectedIds.filter((value) => value !== id),
                  );
                }}
                className="h-5 w-5 shrink-0 rounded border-border-strong accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              />
              <span className="font-mono text-xs text-foreground">
                {members.find((member) => member.userId === id)?.name || 'Integrante'}
                {!compatible
                  ? ' (no disponible para asignar)'
                  : !active
                    ? ' (asignación actual; no disponible para nuevas asignaciones)'
                    : ''}
              </span>
            </label>
          );
        },
      )}
    </fieldset>
  );
}
