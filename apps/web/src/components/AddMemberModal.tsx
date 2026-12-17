import React, { useState } from 'react';
import type { AddMemberRequest } from '@is488/shared';
import { AddMemberRequestSchema } from '@is488/shared';
import { UserPlus } from 'lucide-react';
import { Button, Dialog, ErrorBanner, FormField, Input, Select } from './ui/index.js';

export interface AddMemberModalProps {
  isOpen: boolean;
  isCreator: boolean;
  onClose: () => void;
  onSubmit: (data: AddMemberRequest) => Promise<void>;
}

export const AddMemberModal: React.FC<AddMemberModalProps> = ({
  isOpen,
  isCreator,
  onClose,
  onSubmit,
}) => {
  const [userId, setUserId] = useState('');
  const [role] = useState<'collaborator'>('collaborator');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen || !isCreator) return null;

  const trimmedUserId = userId.trim();
  const validationResult = AddMemberRequestSchema.safeParse({
    userId: trimmedUserId,
    role,
  });

  const isFormValid = validationResult.success;
  const validationError =
    !isFormValid && trimmedUserId.length > 0
      ? validationResult.error.issues.map((i) => i.message).join('. ')
      : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMessage(null);

    const validation = AddMemberRequestSchema.safeParse({
      userId: trimmedUserId,
      role,
    });

    if (!validation.success) {
      const msg = validation.error.issues.map((i) => i.message).join('. ');
      setErrorMessage(msg);
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(validation.data);
      setUserId('');
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Error al agregar integrante al proyecto',
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen && isCreator}
      onClose={onClose}
      title="Agregar Integrante"
      closeLabel="Cerrar modal"
      closeDisabled={submitting}
      maxWidthClass="max-w-md"
      headerIcon={<UserPlus className="h-5 w-5" aria-hidden="true" />}
    >
      <div className="space-y-4">
        {errorMessage && <ErrorBanner title="No se pudo agregar" message={errorMessage} />}

        <form onSubmit={handleSubmit} className="space-y-4">
          <FormField
            id="member-user-id"
            label="Identificador del Usuario (UUID) *"
            error={validationError}
            hint="Debe ser un identificador de usuario en formato UUID v4 válido."
          >
            <Input
              type="text"
              required
              disabled={submitting}
              hasError={Boolean(validationError)}
              value={userId}
              onChange={(e) => {
                setUserId(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="Ej. 550e8400-e29b-41d4-a716-446655440000"
              className="font-mono"
            />
          </FormField>

          <FormField
            id="member-role"
            label="Rol en el proyecto"
            hint="El rol de propietario es exclusivo del creador del proyecto."
          >
            <Select value={role} disabled className="bg-surface-elevated">
              <option value="collaborator">Colaborador (asignación permitida)</option>
            </Select>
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
              disabled={submitting || !isFormValid}
            >
              Agregar Integrante
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
};
