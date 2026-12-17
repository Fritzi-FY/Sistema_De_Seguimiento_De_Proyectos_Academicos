import React from 'react';
import type { BoardColumnResponse, TaskResponse } from '@is488/shared';
import { Plus } from 'lucide-react';
import { useDroppable } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { TaskCard } from './TaskCard.js';
import { Badge, Button } from './ui/index.js';

export interface KanbanColumnProps {
  column: BoardColumnResponse;
  tasks: TaskResponse[];
  onAddTask?: (columnId: string, opener: HTMLButtonElement) => void;
  onEditTask?: (task: TaskResponse, opener: HTMLButtonElement) => void;
  isDropTarget?: boolean;
  isInteractionLocked?: boolean;
}

const CATEGORY_DEFAULT_COLORS: Record<string, string> = {
  TODO: '#64748b',
  IN_PROGRESS: '#0284c7',
  IN_REVIEW: '#d97706',
  DONE: '#10b981',
};

export const KanbanColumn: React.FC<KanbanColumnProps> = ({
  column,
  tasks,
  onAddTask,
  onEditTask,
  isDropTarget = false,
  isInteractionLocked = false,
}) => {
  const headingId = `column-title-${column.id}`;
  const sortedTasks = [...tasks].sort((a, b) => a.orderIndex - b.orderIndex);
  const color = column.color ?? CATEGORY_DEFAULT_COLORS[column.category] ?? '#64748b';
  const { setNodeRef } = useDroppable({
    id: `column:${column.id}`,
    disabled: isInteractionLocked,
  });

  return (
    <section
      ref={setNodeRef}
      data-testid={`kanban-column-${column.id}`}
      aria-labelledby={headingId}
      className="flex w-[min(20rem,calc(100vw-3rem))] shrink-0 flex-col rounded-2xl border border-border bg-surface-elevated p-4 shadow-sm sm:w-80"
    >
      {/* Encabezado de la columna */}
      <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className="h-3 w-3 shrink-0 rounded-full shadow-sm"
            style={{ backgroundColor: color }}
            aria-hidden="true"
          />
          <h3
            id={headingId}
            className="truncate text-sm font-bold tracking-tight text-foreground"
            title={column.name}
          >
            {column.name}
          </h3>
        </div>

        <Badge
          variant="neutral"
          data-testid={`column-task-count-${column.id}`}
          className="bg-surface font-bold text-foreground"
          aria-label={`${sortedTasks.length} tarea${sortedTasks.length === 1 ? '' : 's'}`}
        >
          {sortedTasks.length}
        </Badge>
      </div>

      {onAddTask && (
        <Button
          type="button"
          variant="outline"
          onClick={(event) => onAddTask(column.id, event.currentTarget)}
          disabled={isInteractionLocked}
          className="mt-3 w-full border-dashed"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Agregar tarea
        </Button>
      )}

      {/* Lista de tareas de la columna */}
      <ul
        role="list"
        aria-label={`Tareas en columna ${column.name}`}
        className={`mt-3 min-h-[140px] flex-1 space-y-3 overflow-y-auto pr-0.5 transition-colors ${
          isDropTarget ? 'rounded-xl bg-primary/5 ring-2 ring-primary/40' : ''
        }`}
      >
        <SortableContext
          items={sortedTasks.map((task) => task.id)}
          strategy={verticalListSortingStrategy}
        >
          {sortedTasks.length === 0 ? (
            <li
              data-testid={`empty-column-${column.id}`}
              className="flex h-32 items-center justify-center rounded-xl border border-dashed border-border-strong bg-surface/60 p-4 text-center text-xs text-foreground-muted"
            >
              Sin tareas en esta columna
            </li>
          ) : (
            sortedTasks.map((task) => (
              <li key={task.id}>
                <TaskCard
                  task={task}
                  onEdit={onEditTask}
                  isDraggable
                  isInteractionLocked={isInteractionLocked}
                />
              </li>
            ))
          )}
        </SortableContext>
      </ul>
    </section>
  );
};
