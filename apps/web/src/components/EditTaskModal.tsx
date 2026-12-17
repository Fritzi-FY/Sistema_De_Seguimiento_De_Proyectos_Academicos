import React, { useEffect, useRef, useState } from 'react';
import { UpdateTaskSchema } from '@is488/shared';
import type {
  MembershipResponse,
  TaskPriorityDto,
  TaskResponse,
  UpdateTaskRequest,
} from '@is488/shared';
import { Loader2 } from 'lucide-react';
import { TaskAssigneePicker } from './TaskAssigneePicker.js';
import { TaskActivityHistory, type TaskActivityFetcher } from './TaskActivityHistory.js';
import { Button, Dialog, ErrorBanner, FormField, Input, Select, Textarea } from './ui/index.js';

export interface EditTaskModalProps {
  activityFetcher?: TaskActivityFetcher;
  membersFetcher?: (projectId: string) => Promise<MembershipResponse[]>;
  isOpen: boolean;
  task: TaskResponse | null;
  onClose: () => void;
  onSubmit: (data: UpdateTaskRequest) => Promise<TaskResponse>;
  returnFocusRef?: React.MutableRefObject<HTMLButtonElement | null>;
}

const PRIORITIES: Array<{ value: TaskPriorityDto; label: string }> = [
  { value: 'LOW', label: 'Baja' },
  { value: 'MEDIUM', label: 'Media' },
  { value: 'HIGH', label: 'Alta' },
  { value: 'URGENT', label: 'Urgente' },
];

function toDateInputValue(isoDate?: string): string {
  return isoDate ? isoDate.slice(0, 10) : '';
}

function toUtcDate(date: string): string | null {
  return date ? `${date}T00:00:00.000Z` : null;
}

function labelsInputValue(labels: string[]): string {
  return labels.join(', ');
}

function parseLabels(value: string): string[] {
  return value
    .split(',')
    .map((label) => label.trim())
    .filter((label, index, labels) => label.length > 0 && labels.indexOf(label) === index);
}

export const EditTaskModal: React.FC<EditTaskModalProps> = ({
  isOpen,
  task,
  onClose,
  onSubmit,
  returnFocusRef,
  membersFetcher,
  activityFetcher,
}) => {
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [displayMembers, setDisplayMembers] = useState<MembershipResponse[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriorityDto>('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [labels, setLabels] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const mountedRef = useRef(true);
  const operationRef = useRef(0);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDisplayMembers([]);
  }, [isOpen, task?.id, task?.projectId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      operationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    operationRef.current += 1;
    submittingRef.current = false;
    setSubmitting(false);
    setErrorMessage(null);
    if (isOpen && task) {
      setTitle(task.title);
      setDescription(task.description ?? '');
      setPriority(task.priority);
      setDueDate(toDateInputValue(task.dueDate));
      setLabels(labelsInputValue(task.labels));
      setAssigneeIds([...task.assigneeIds]);
      titleInputRef.current?.focus();
    }
  }, [isOpen, task]);

  useEffect(() => {
    if (isOpen) return;
    returnFocusRef?.current?.focus();
  }, [isOpen, returnFocusRef]);

  if (!isOpen || !task) return null;

  const currentValues = {
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    dueDate: toDateInputValue(task.dueDate),
    labels: task.labels,
  };
  const nextLabels = parseLabels(labels);
  const patch: UpdateTaskRequest = {};
  if (title.trim() !== currentValues.title) patch.title = title.trim();
  if (description.trim() !== currentValues.description) patch.description = description.trim();
  if (priority !== currentValues.priority) patch.priority = priority;
  if (dueDate !== currentValues.dueDate) patch.dueDate = toUtcDate(dueDate);
  if (JSON.stringify(nextLabels) !== JSON.stringify(currentValues.labels))
    patch.labels = nextLabels;
  if (JSON.stringify([...assigneeIds].sort()) !== JSON.stringify([...task.assigneeIds].sort()))
    patch.assigneeIds = assigneeIds;
  const hasChanges = Object.keys(patch).length > 0;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current || !hasChanges) return;
    const parsed = UpdateTaskSchema.safeParse(patch);
    if (!parsed.success) {
      setErrorMessage(parsed.error.issues.map((issue) => issue.message).join(', '));
      return;
    }
    const operation = operationRef.current;
    submittingRef.current = true;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await onSubmit(parsed.data);
      if (mountedRef.current && operationRef.current === operation) onClose();
    } catch (error) {
      if (!mountedRef.current || operationRef.current !== operation) return;
      if (error instanceof Error && error.name === 'StaleTaskUpdateError') return;
      setErrorMessage(
        `${error instanceof Error ? error.message : 'La actualización no pudo confirmarse'}. La actualización no pudo confirmarse; comprueba el tablero antes de repetir.`,
      );
    } finally {
      if (mountedRef.current && operationRef.current === operation) {
        submittingRef.current = false;
        setSubmitting(false);
      }
    }
  };

  return (
    <Dialog
      isOpen={isOpen && Boolean(task)}
      onClose={onClose}
      title="Editar tarea"
      titleId="edit-task-modal-title"
      closeLabel="Cerrar modal de edición de tarea"
      closeDisabled={submitting}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {errorMessage && (
          <ErrorBanner title="No se pudo actualizar la tarea" message={errorMessage} />
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField id="edit-task-title" label="Título *">
            <Input
              ref={titleInputRef}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              minLength={3}
              maxLength={140}
              required
              disabled={submitting}
            />
          </FormField>

          <FormField id="edit-task-description" label="Descripción">
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={2000}
              rows={3}
              disabled={submitting}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="edit-task-priority" label="Prioridad">
              <Select
                value={priority}
                onChange={(event) => setPriority(event.target.value as TaskPriorityDto)}
                disabled={submitting}
              >
                {PRIORITIES.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField id="edit-task-due-date" label="Fecha límite">
              <Input
                type="date"
                value={dueDate}
                onChange={(event) => setDueDate(event.target.value)}
                disabled={submitting}
              />
            </FormField>
          </div>

          <FormField
            id="edit-task-labels"
            label="Etiquetas"
            hint="Separa las etiquetas con comas (máximo 5)."
          >
            <Input
              value={labels}
              onChange={(event) => setLabels(event.target.value)}
              placeholder="backend, documentación"
              disabled={submitting}
            />
          </FormField>

          <section
            aria-label="Responsables actuales"
            className="space-y-2 rounded-lg border border-border bg-surface-elevated/50 p-3 text-sm text-foreground"
          >
            <h3 className="font-semibold text-foreground">Responsables actuales</h3>
            {task.assigneeIds.length === 0 ? (
              <p className="text-xs text-foreground-secondary">Sin responsables asignados.</p>
            ) : (
              <ul className="space-y-1 text-xs text-foreground-secondary">
                {task.assigneeIds.map((id) => (
                  <li key={id} className="break-all">
                    {displayMembers.find(
                      (member) => member.projectId === task.projectId && member.userId === id,
                    )?.name || 'Integrante'}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <TaskAssigneePicker
            key={`${task.projectId}/${task.id}`}
            projectId={task.projectId}
            currentIds={task.assigneeIds}
            selectedIds={assigneeIds}
            onChange={setAssigneeIds}
            disabled={submitting}
            membersFetcher={membersFetcher}
            onMembersLoaded={setDisplayMembers}
          />

          <TaskActivityHistory
            projectId={task.projectId}
            taskId={task.id}
            fetcher={activityFetcher}
            members={displayMembers}
          />

          <div aria-live="polite" className="min-h-5 text-sm text-foreground-secondary">
            {submitting && (
              <span role="status" className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Guardando cambios. No cierres ni repitas el envío.
              </span>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" loading={submitting} disabled={submitting || !hasChanges}>
              Guardar cambios
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
};
