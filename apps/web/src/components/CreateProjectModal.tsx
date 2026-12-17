import React, { useState } from 'react';
import type { CreateProjectRequest } from '@is488/shared';
import { CreateProjectRequestSchema } from '@is488/shared';
import { Button, Dialog, ErrorBanner, FormField, Input, Textarea } from './ui/index.js';

export interface CreateProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: CreateProjectRequest) => Promise<void>;
}

function getDefaultDates(): { start: string; target: string } {
  const now = new Date();
  const start = now.toISOString().split('T')[0] ?? '';
  const targetDateObj = new Date(now);
  targetDateObj.setDate(targetDateObj.getDate() + 30);
  const target = targetDateObj.toISOString().split('T')[0] ?? '';
  return { start, target };
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
}) => {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [courseCode, setCourseCode] = useState('IS-488');
  const [startDate, setStartDate] = useState(() => getDefaultDates().start);
  const [targetDate, setTargetDate] = useState(() => getDefaultDates().target);

  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const hasInvalidDateRange = targetDate < startDate;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMessage(null);

    const startIso = `${startDate}T00:00:00.000Z`;
    const targetIso = `${targetDate}T23:59:59.000Z`;

    const payload: CreateProjectRequest = {
      title: title.trim(),
      description: description.trim() || undefined,
      courseCode: courseCode.trim().toUpperCase(),
      startDate: startIso,
      targetDate: targetIso,
    };

    const validation = CreateProjectRequestSchema.safeParse(payload);
    if (!validation.success) {
      const msg = validation.error.issues.map((i) => i.message).join('. ');
      setErrorMessage(msg);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(payload);
      const defaults = getDefaultDates();
      setTitle('');
      setDescription('');
      setCourseCode('IS-488');
      setStartDate(defaults.start);
      setTargetDate(defaults.target);
      onClose();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Error al registrar el proyecto');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Nuevo Proyecto Académico"
      closeLabel="Cerrar modal"
      closeDisabled={submitting}
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        {errorMessage && <ErrorBanner title="No se pudo registrar" message={errorMessage} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField
            id="project-title"
            label="Título del proyecto *"
            hint="Entre 3 y 120 caracteres."
          >
            <Input
              type="text"
              required
              minLength={3}
              maxLength={120}
              disabled={submitting}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ej. Sistema de Trazabilidad Curricular"
            />
          </FormField>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField id="course-code" label="Código de curso *">
              <Input
                type="text"
                required
                maxLength={20}
                disabled={submitting}
                value={courseCode}
                onChange={(e) => setCourseCode(e.target.value)}
                placeholder="IS-488"
                className="uppercase"
              />
            </FormField>

            <FormField id="start-date" label="Fecha de inicio *">
              <Input
                type="date"
                required
                disabled={submitting}
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </FormField>
          </div>

          <FormField
            id="target-date"
            label="Fecha de entrega estimada *"
            error={
              hasInvalidDateRange
                ? 'La fecha de entrega debe ser igual o posterior a la fecha de inicio.'
                : undefined
            }
          >
            <Input
              type="date"
              required
              disabled={submitting}
              hasError={hasInvalidDateRange}
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
            />
          </FormField>

          <FormField
            id="project-description"
            label="Descripción (opcional)"
            hint="Máximo 500 caracteres."
          >
            <Textarea
              rows={3}
              maxLength={500}
              disabled={submitting}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Objetivos, alcance y tecnologías previstas..."
            />
          </FormField>

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border pt-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onClose}
              disabled={submitting}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              size="sm"
              loading={submitting}
              disabled={submitting || hasInvalidDateRange}
            >
              Guardar Proyecto
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
};
