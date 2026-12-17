import React, { useEffect, useRef, useState } from 'react';
import type {
  BoardColumnResponse,
  CreateTaskRequest,
  TaskPriorityDto,
  TaskResponse,
  MembershipResponse,
} from '@is488/shared';
import { CreateTaskSchema } from '@is488/shared';
import { Loader2 } from 'lucide-react';
import { TaskAssigneePicker } from './TaskAssigneePicker.js';
import { Button, Dialog, ErrorBanner, FormField, Input, Select, Textarea } from './ui/index.js';

export interface CreateTaskModalProps {
  projectId?: string;
  membersFetcher?: (projectId: string) => Promise<MembershipResponse[]>;
  isOpen: boolean;
  columns: BoardColumnResponse[];
  initialColumnId?: string;
  onClose: () => void;
  onSubmit: (data: CreateTaskRequest) => Promise<TaskResponse>;
  returnFocusRef?: React.MutableRefObject<HTMLButtonElement | null>;
}

const PRIORITIES: Array<{ value: TaskPriorityDto; label: string }> = [
  { value: 'LOW', label: 'Baja' },
  { value: 'MEDIUM', label: 'Media' },
  { value: 'HIGH', label: 'Alta' },
  { value: 'URGENT', label: 'Urgente' },
];

function toUtcDate(date: string): string | undefined {
  return date ? `${date}T00:00:00.000Z` : undefined;
}

export const CreateTaskModal: React.FC<CreateTaskModalProps> = ({
  isOpen,
  columns,
  initialColumnId,
  onClose,
  onSubmit,
  returnFocusRef,
  projectId,
  membersFetcher,
}) => {
  const [assigneeIds, setAssigneeIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [columnId, setColumnId] = useState(initialColumnId ?? '');
  const [priority, setPriority] = useState<TaskPriorityDto>('MEDIUM');
  const [dueDate, setDueDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const mountedRef = useRef(true);
  const operationRef = useRef(0);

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
    setAssigneeIds([]);
    setErrorMessage(null);
  }, [isOpen, projectId]);

  useEffect(() => {
    if (!isOpen) return;
    setColumnId(initialColumnId ?? columns[0]?.id ?? '');
    titleInputRef.current?.focus();
  }, [initialColumnId, isOpen, columns]);

  useEffect(() => {
    if (isOpen) return;
    returnFocusRef?.current?.focus();
  }, [isOpen, returnFocusRef]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingRef.current) return;

    setErrorMessage(null);
    const payload: CreateTaskRequest = {
      title: title.trim(),
      description: description.trim() || undefined,
      columnId,
      priority,
      dueDate: toUtcDate(dueDate),
      labels: [],
      assigneeIds,
    };
    const validation = CreateTaskSchema.safeParse(payload);
    if (!validation.success) {
      setErrorMessage(validation.error.issues.map((issue) => issue.message).join('. '));
      return;
    }

    submittingRef.current = true;
    const operation = operationRef.current;
    setSubmitting(true);
    try {
      await onSubmit(validation.data);
      if (!mountedRef.current || operationRef.current !== operation) return;
      setTitle('');
      setDescription('');
      setDueDate('');
      setPriority('MEDIUM');
      setAssigneeIds([]);
      onClose();
    } catch (error) {
      if (!mountedRef.current || operationRef.current !== operation) return;
      if (error instanceof Error && error.name === 'StaleTaskCreationError') {
        return;
      }
      setErrorMessage(
        `${error instanceof Error ? error.message : 'No se pudo confirmar la creación de la tarea'}. Comprueba el tablero antes de repetir el envío.`,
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
      isOpen={isOpen}
      onClose={onClose}
      title="Nueva tarea"
      titleId="create-task-modal-title"
      closeLabel="Cerrar modal de nueva tarea"
      closeDisabled={submitting}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {errorMessage && <ErrorBanner title="No se pudo crear la tarea" message={errorMessage} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField id="task-title" label="Título *">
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

          <FormField id="task-description" label="Descripción">
            <Textarea
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={2000}
              rows={3}
              disabled={submitting}
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="task-column" label="Columna *">
              <Select
                value={columnId}
                onChange={(event) => setColumnId(event.target.value)}
                required
                disabled={submitting}
              >
                <option value="">Selecciona una columna</option>
                {columns.map((column) => (
                  <option key={column.id} value={column.id}>
                    {column.name}
                  </option>
                ))}
              </Select>
            </FormField>

            <FormField id="task-priority" label="Prioridad">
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
          </div>

          <FormField id="task-due-date" label="Fecha límite">
            <Input
              type="date"
              value={dueDate}
              onChange={(event) => setDueDate(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          {projectId && (
            <TaskAssigneePicker
              key={projectId}
              projectId={projectId}
              selectedIds={assigneeIds}
              onChange={setAssigneeIds}
              disabled={submitting}
              membersFetcher={membersFetcher}
              legend="Responsables"
            />
          )}

          <div aria-live="polite" className="min-h-5 text-sm text-foreground-secondary">
            {submitting && (
              <span role="status" className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Creando tarea. No cierres ni repitas el envío.
              </span>
            )}
          </div>

          <div className="flex flex-wrap justify-end gap-3 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" loading={submitting} disabled={submitting}>
              Crear tarea
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
};
