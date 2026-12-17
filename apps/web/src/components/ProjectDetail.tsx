import React, { useState, useEffect, useCallback } from 'react';
import { DEFAULT_DEV_IDENTITY } from '../services/dev-identity.js';
import type {
  ProjectResponse,
  MembershipResponse,
  AddMemberRequest,
  BoardResponse,
  TaskResponse,
  AIAnalysisRequest,
  AIAnalysisResponse,
  ProjectAICapabilitiesResponse,
} from '@is488/shared';
import { getMembers, addMember, removeMember } from '../services/membership.service.js';
import { getBoard } from '../services/board.service.js';
import { getAllProjectTasks } from '../services/task.service.js';
import { getProjectAICapabilities } from '../services/ai-assistant.service.js';
import { ProjectMembersList } from './ProjectMembersList.js';
import { AddMemberModal } from './AddMemberModal.js';
import { KanbanBoard } from './KanbanBoard.js';
import { TaskListView, type TaskPageFetcher } from './TaskListView.js';
import { ProjectAIAssistantModal } from './ProjectAIAssistantModal.js';
import {
  ArrowLeft,
  Calendar,
  Clock,
  User,
  FolderKanban,
  UserPlus,
  ShieldAlert,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { Badge, Button, Card, CardContent } from './ui/index.js';

export interface ProjectDetailProps {
  taskPageFetcher?: TaskPageFetcher;
  project: ProjectResponse;
  currentUserId?: string;
  onBack: () => void;
  membersFetcher?: (projectId: string) => Promise<MembershipResponse[]>;
  memberAdder?: (projectId: string, data: AddMemberRequest) => Promise<MembershipResponse>;
  memberRemover?: (
    projectId: string,
    userId: string,
    membershipId: string,
  ) => Promise<MembershipResponse>;
  boardFetcher?: (projectId: string, options?: { signal?: AbortSignal }) => Promise<BoardResponse>;
  tasksFetcher?: (projectId: string, options?: { signal?: AbortSignal }) => Promise<TaskResponse[]>;
  aiSummaryFetcher?: (
    projectId: string,
    request?: AIAnalysisRequest,
  ) => Promise<AIAnalysisResponse>;
  aiCapabilitiesFetcher?: (
    projectId: string,
    options?: { signal?: AbortSignal },
  ) => Promise<ProjectAICapabilitiesResponse>;
}

const defaultBoardFetcher = (id: string, options?: { signal?: AbortSignal }) =>
  getBoard(id, undefined, options);
const defaultTasksFetcher = (id: string, options?: { signal?: AbortSignal }) =>
  getAllProjectTasks(id, undefined, options);
const defaultAICapabilitiesFetcher = (id: string, options?: { signal?: AbortSignal }) =>
  getProjectAICapabilities(id, undefined, options);

function formatUtcDate(isoString: string): string {
  try {
    return new Date(isoString).toLocaleDateString('es-PE', {
      timeZone: 'UTC',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return isoString.split('T')[0] ?? isoString;
  }
}

export const ProjectDetail: React.FC<ProjectDetailProps> = (props) => (
  <ProjectDetailContent key={props.project.id} {...props} />
);

const ProjectDetailContent: React.FC<ProjectDetailProps> = ({
  project,
  currentUserId = DEFAULT_DEV_IDENTITY.userId,
  onBack,
  membersFetcher = getMembers,
  memberAdder = addMember,
  memberRemover = removeMember,
  boardFetcher = defaultBoardFetcher,
  tasksFetcher = defaultTasksFetcher,
  taskPageFetcher,
  aiSummaryFetcher,
  aiCapabilitiesFetcher = defaultAICapabilitiesFetcher,
}) => {
  const [view, setView] = useState<'board' | 'list'>('board');
  const [refreshKey, setRefreshKey] = useState(0);
  const [pendingOperation, setPendingOperation] = useState(false);
  const [members, setMembers] = useState<MembershipResponse[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [removeMemberError, setRemoveMemberError] = useState<string | null>(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isAIModalOpen, setIsAIModalOpen] = useState(false);
  const [canUseAIAssistant, setCanUseAIAssistant] = useState(false);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);

  const isCreator = project.creatorId === currentUserId;

  const loadMembers = useCallback(async () => {
    setLoadingMembers(true);
    setMembersError(null);
    setRemoveMemberError(null);
    try {
      const data = await membersFetcher(project.id);
      setMembers(data);
    } catch (err) {
      setMembersError(
        err instanceof Error ? err.message : 'Error al cargar los integrantes del proyecto',
      );
    } finally {
      setLoadingMembers(false);
    }
  }, [membersFetcher, project.id]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  useEffect(() => {
    const controller = new AbortController();
    setCanUseAIAssistant(false);

    void aiCapabilitiesFetcher(project.id, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setCanUseAIAssistant(result.canUseAIAssistant);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCanUseAIAssistant(false);
        }
      });

    return () => controller.abort();
  }, [aiCapabilitiesFetcher, project.id, currentUserId]);

  const handleAddMember = async (data: AddMemberRequest) => {
    const created = await memberAdder(project.id, data);
    setMembers((prev) => [...prev, created]);
  };

  const handleRemoveMember = async (userId: string, membershipId: string) => {
    setRemovingUserId(userId);
    setRemoveMemberError(null);
    try {
      await memberRemover(project.id, userId, membershipId);
      setMembers((prev) => prev.filter((m) => m.id !== membershipId));
    } catch (err) {
      setRemoveMemberError(
        err instanceof Error ? err.message : 'Error al retirar integrante del proyecto',
      );
    } finally {
      setRemovingUserId(null);
    }
  };

  return (
    <article
      data-testid="project-detail-view"
      className="space-y-6"
      aria-labelledby="project-detail-title"
    >
      {/* Botón de volver y acciones superiores */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onBack}
          data-testid="back-to-list-btn"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Volver a la lista
        </Button>

        {canUseAIAssistant && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setIsAIModalOpen(true)}
            data-testid="open-ai-assistant-modal-btn"
          >
            <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            Asistente IA
          </Button>
        )}
      </div>

      {/* Encabezado y resumen del proyecto */}
      <Card>
        <CardContent className="space-y-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="neutral" className="font-bold">
                  {project.courseCode}
                </Badge>
                <Badge variant={project.status === 'active' ? 'success' : 'neutral'}>
                  {project.status === 'active' ? 'Activo' : 'Archivado'}
                </Badge>
                {isCreator && <Badge variant="warning">Eres el Propietario</Badge>}
              </div>

              <h2
                id="project-detail-title"
                className="break-words text-xl font-bold tracking-tight text-foreground sm:text-2xl"
              >
                {project.title}
              </h2>

              {project.description && (
                <p className="max-w-3xl break-words text-sm leading-relaxed text-foreground-secondary">
                  {project.description}
                </p>
              )}
            </div>

            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <FolderKanban className="h-6 w-6" aria-hidden="true" />
            </div>
          </div>

          {/* Cronograma y metadatos */}
          <div className="grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-3">
            <div className="flex items-center gap-2.5 text-xs text-foreground-secondary">
              <Calendar className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden="true" />
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-foreground-muted">
                  Fecha de Inicio
                </span>
                <span className="font-semibold text-foreground">
                  {formatUtcDate(project.startDate)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 text-xs text-foreground-secondary">
              <Clock className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden="true" />
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-foreground-muted">
                  Fecha Estimada de Entrega
                </span>
                <span className="font-semibold text-foreground">
                  {formatUtcDate(project.targetDate)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 text-xs text-foreground-secondary">
              <User className="h-4 w-4 shrink-0 text-foreground-muted" aria-hidden="true" />
              <div className="min-w-0">
                <span className="block text-[11px] font-medium text-foreground-muted">
                  Creado por
                </span>
                <span className="inline-block max-w-[180px] truncate font-mono font-semibold text-foreground">
                  {members.find((member) => member.userId === project.creatorId)?.name ||
                    'Propietario'}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Sección del Tablero Kanban / Lista */}
      <section aria-labelledby="kanban-section-title" className="space-y-4">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
          <div>
            <h3
              id="kanban-section-title"
              className="text-lg font-bold tracking-tight text-foreground"
            >
              {view === 'board' ? 'Tablero de Tareas Kanban' : 'Lista de tareas'}
            </h3>
            <p className="text-xs text-foreground-secondary">
              Seguimiento visual del flujo de trabajo y estado de las tareas del proyecto académico.
            </p>
          </div>
        </div>

        <div
          role="group"
          aria-label="Vista de tareas"
          aria-describedby={pendingOperation ? 'task-view-pending' : undefined}
          className="flex flex-wrap items-center gap-3"
        >
          {(['board', 'list'] as const).map((value) => {
            const active = view === value;
            return (
              <Button
                key={value}
                type="button"
                variant={active ? 'secondary' : 'outline'}
                aria-pressed={active}
                disabled={pendingOperation}
                onClick={() => {
                  if (!pendingOperation) setView(value);
                }}
              >
                {value === 'board' ? 'Tablero' : 'Lista'}
              </Button>
            );
          })}
          <Button
            type="button"
            variant="outline"
            disabled={pendingOperation}
            aria-label={
              view === 'board' ? 'Actualizar vista de tablero' : 'Actualizar vista de lista'
            }
            onClick={() => {
              if (!pendingOperation) setRefreshKey((value) => value + 1);
            }}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Actualizar {view === 'board' ? 'tablero' : 'lista'}
          </Button>
          <span className="text-sm text-foreground-secondary">
            {view === 'board'
              ? 'Arrastra tareas o gestiona las columnas.'
              : 'Consulta tareas y aplica filtros.'}
          </span>
        </div>

        {pendingOperation && (
          <p
            id="task-view-pending"
            role="status"
            className="text-xs font-medium text-status-warning"
          >
            Operación de tarea pendiente o cambio de columnas pendiente. Espera a que termine para
            cambiar de vista.
          </p>
        )}

        {view === 'board' ? (
          <KanbanBoard
            refreshKey={refreshKey}
            projectId={project.id}
            boardFetcher={boardFetcher}
            tasksFetcher={tasksFetcher}
            onPendingChange={setPendingOperation}
            membersFetcher={membersFetcher}
          />
        ) : (
          <TaskListView
            members={members}
            refreshKey={refreshKey}
            projectId={project.id}
            tasksFetcher={taskPageFetcher}
            boardFetcher={boardFetcher}
          />
        )}
      </section>

      {/* Sección de integrantes */}
      <section aria-labelledby="members-section-title" className="space-y-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h3
              id="members-section-title"
              className="text-lg font-bold tracking-tight text-foreground"
            >
              Integrantes del Proyecto ({members.length})
            </h3>
            <p className="text-xs text-foreground-secondary">
              Miembros con acceso concedido para colaborar en este proyecto académico.
            </p>
          </div>

          {isCreator ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setIsModalOpen(true)}
              data-testid="open-add-member-modal-btn"
              className="self-start sm:self-auto"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              Agregar Integrante
            </Button>
          ) : (
            <Badge variant="neutral" className="self-start py-1 sm:self-auto">
              <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
              Solo el creador puede gestionar integrantes
            </Badge>
          )}
        </div>

        <ProjectMembersList
          members={members}
          loading={loadingMembers}
          error={membersError}
          removeError={removeMemberError}
          isCreator={isCreator}
          onRemoveMember={handleRemoveMember}
          removingUserId={removingUserId}
          onRetry={loadMembers}
          onDismissRemoveError={() => setRemoveMemberError(null)}
        />
      </section>

      <AddMemberModal
        isOpen={isModalOpen}
        isCreator={isCreator}
        onClose={() => setIsModalOpen(false)}
        onSubmit={handleAddMember}
      />

      <ProjectAIAssistantModal
        isOpen={isAIModalOpen}
        projectId={project.id}
        projectTitle={project.title}
        onClose={() => setIsAIModalOpen(false)}
        summaryFetcher={aiSummaryFetcher}
      />
    </article>
  );
};
