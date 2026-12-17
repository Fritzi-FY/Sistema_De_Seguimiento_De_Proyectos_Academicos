import React from 'react';
import type { TaskResponse, TaskPriorityDto } from '@is488/shared';
import { Calendar, GripVertical, Pencil, Tag, Users } from 'lucide-react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Badge, Button, type BadgeVariant } from './ui/index.js';

export interface TaskCardProps {
  task: TaskResponse;
  onEdit?: (task: TaskResponse, opener: HTMLButtonElement) => void;
  isDragging?: boolean;
  isDraggable?: boolean;
  isInteractionLocked?: boolean;
}

interface PriorityConfig {
  label: string;
  variant: BadgeVariant;
}

const PRIORITY_MAP: Record<TaskPriorityDto, PriorityConfig> = {
  LOW: {
    label: 'Baja',
    variant: 'neutral',
  },
  MEDIUM: {
    label: 'Media',
    variant: 'info',
  },
  HIGH: {
    label: 'Alta',
    variant: 'warning',
  },
  URGENT: {
    label: 'Urgente',
    variant: 'danger',
  },
};

function formatDueDate(isoString: string): string {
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

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  onEdit,
  isDragging = false,
  isDraggable = false,
  isInteractionLocked = false,
}) => {
  const priorityInfo = PRIORITY_MAP[task.priority] ?? PRIORITY_MAP.MEDIUM;
  const headingId = `task-title-${task.id}`;
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging: sortableDragging,
  } = useSortable({ id: task.id, disabled: isInteractionLocked });

  return (
    <article
      ref={isDraggable ? setNodeRef : undefined}
      style={
        isDraggable
          ? {
              transform: CSS.Transform.toString(transform),
              transition,
            }
          : undefined
      }
      data-testid={`task-card-${task.id}`}
      aria-labelledby={headingId}
      className={`group relative rounded-xl border border-border bg-surface p-4 text-card-foreground shadow-sm transition-shadow hover:border-border-strong hover:shadow-md ${
        isDragging || sortableDragging ? 'z-10 opacity-60 shadow-lg ring-2 ring-ring' : ''
      }`}
    >
      {/* Encabezado de la tarjeta: Título y Prioridad */}
      <div className="flex items-start justify-between gap-2">
        <h4
          id={headingId}
          className="line-clamp-2 break-words text-sm font-semibold leading-snug tracking-tight text-foreground"
        >
          {task.title}
        </h4>
        <Badge
          variant={priorityInfo.variant}
          className="shrink-0"
          aria-label={`Prioridad: ${priorityInfo.label}`}
        >
          {priorityInfo.label}
        </Badge>
      </div>

      {/* Acciones de tarjeta */}
      {(onEdit || isDraggable) && (
        <div className="mt-3 space-y-2">
          {onEdit && (
            <Button
              type="button"
              variant="outline"
              onClick={(event) => onEdit(task, event.currentTarget)}
              disabled={isInteractionLocked}
              className="w-full"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
              Editar tarea
            </Button>
          )}

          {isDraggable && (
            <Button
              type="button"
              variant="secondary"
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              disabled={isInteractionLocked}
              aria-label={`Arrastrar tarea ${task.title}`}
              className="w-full border-dashed"
            >
              <GripVertical className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
              Mover tarea
            </Button>
          )}
        </div>
      )}

      {/* Descripción opcional */}
      {task.description && (
        <p className="mt-2.5 line-clamp-3 break-words text-xs leading-relaxed text-foreground-secondary">
          {task.description}
        </p>
      )}

      {/* Etiquetas opcionales */}
      {task.labels && task.labels.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5" aria-label="Etiquetas">
          {task.labels.map((label, idx) => (
            <span
              key={`${label}-${idx}`}
              className="inline-flex items-center rounded-md border border-border bg-surface-elevated px-2 py-0.5 text-[10px] font-medium text-foreground-secondary"
            >
              <Tag className="mr-1 h-2.5 w-2.5 text-foreground-muted" aria-hidden="true" />
              {label}
            </span>
          ))}
        </div>
      )}

      {/* Metadatos inferiores: Fecha límite y Asignados */}
      <div className="mt-3.5 flex items-center justify-between border-t border-border pt-2.5 text-xs text-foreground-secondary">
        {task.dueDate ? (
          <div
            className="flex items-center gap-1.5 text-[11px] text-foreground-secondary"
            title={`Fecha límite: ${formatDueDate(task.dueDate)}`}
          >
            <Calendar className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
            <span>{formatDueDate(task.dueDate)}</span>
          </div>
        ) : (
          <span />
        )}

        {task.assigneeIds && task.assigneeIds.length > 0 && (
          <div
            className="flex items-center gap-1 text-[11px] text-foreground-secondary"
            aria-label={`${task.assigneeIds.length} responsable(s) asignado(s)`}
          >
            <Users className="h-3.5 w-3.5 text-foreground-muted" aria-hidden="true" />
            <span className="font-medium">{task.assigneeIds.length}</span>
          </div>
        )}
      </div>
    </article>
  );
};
