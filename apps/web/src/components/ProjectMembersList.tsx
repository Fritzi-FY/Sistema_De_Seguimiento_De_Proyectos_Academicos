import React from 'react';
import type { MembershipResponse } from '@is488/shared';
import { Users, User, Shield, UserMinus } from 'lucide-react';
import { Badge, Button, Card, EmptyState, ErrorBanner, Skeleton } from './ui/index.js';

export interface ProjectMembersListProps {
  members: MembershipResponse[];
  loading: boolean;
  error?: string | null;
  removeError?: string | null;
  isCreator: boolean;
  onRemoveMember?: (userId: string, membershipId: string) => Promise<void>;
  removingUserId?: string | null;
  onRetry?: () => void;
  onDismissRemoveError?: () => void;
}

function formatUtcDate(isoString: string): string {
  try {
    return new Date(isoString).toLocaleDateString('es-PE', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return isoString.split('T')[0] ?? isoString;
  }
}

export const ProjectMembersList: React.FC<ProjectMembersListProps> = ({
  members,
  loading,
  error,
  removeError,
  isCreator,
  onRemoveMember,
  removingUserId,
  onRetry,
  onDismissRemoveError,
}) => {
  if (loading) {
    return (
      <Card
        role="status"
        aria-live="polite"
        aria-busy="true"
        data-testid="members-loading-skeleton"
        className="space-y-3 p-5"
      >
        <p className="text-sm font-medium text-foreground-secondary">Cargando integrantes...</p>
        <div className="space-y-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </Card>
    );
  }

  if (error) {
    return (
      <ErrorBanner
        title="Error al cargar integrantes"
        message={error}
        onRetry={onRetry}
        retryLabel="Reintentar"
      />
    );
  }

  if (members.length === 0) {
    return (
      <div data-testid="empty-members-state">
        <EmptyState
          icon={<Users className="h-6 w-6" aria-hidden="true" />}
          title="No hay integrantes registrados"
          description="Este proyecto no cuenta con integrantes activos."
        />
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="members-list">
      {removeError && (
        <ErrorBanner
          title="Error al retirar integrante"
          message={removeError}
          onRetry={onDismissRemoveError}
          retryLabel="Cerrar aviso"
        />
      )}

      <Card className="overflow-hidden">
        <ul className="divide-y divide-border" role="list">
          {members.map((member) => {
            const isOwner = member.role === 'owner';
            const isRemoving = removingUserId === member.userId;

            return (
              <li
                key={member.id}
                data-testid={`member-row-${member.userId}`}
                className="flex flex-col gap-3 p-4 transition-colors hover:bg-surface-elevated/60 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                      isOwner
                        ? 'bg-status-warning-bg text-status-warning'
                        : 'bg-surface-elevated text-foreground-secondary'
                    }`}
                  >
                    {isOwner ? (
                      <Shield className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <User className="h-4 w-4" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="break-words text-sm font-semibold text-foreground">
                        {member.name || 'Integrante'}
                      </span>
                      <Badge variant={isOwner ? 'warning' : 'info'}>
                        {isOwner ? 'Propietario' : 'Colaborador'}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-foreground-secondary">
                      Incorporado el {formatUtcDate(member.joinedAt)}
                    </p>
                  </div>
                </div>

                {isCreator && !isOwner && onRemoveMember && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    loading={isRemoving}
                    disabled={Boolean(removingUserId)}
                    onClick={() => void onRemoveMember(member.userId, member.id)}
                    data-testid={`remove-member-btn-${member.userId}`}
                    aria-label={`Retirar a ${member.name || 'integrante'}`}
                    className="self-start border-status-danger/30 text-status-danger hover:bg-status-danger-bg sm:self-auto"
                  >
                    {!isRemoving && <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />}
                    Retirar
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
};
