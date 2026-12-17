import React, { useState } from 'react';
import type { AddMemberRequest } from '@is488/shared';
import { AddMemberEmailRequestSchema } from '@is488/shared';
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
  const [email, setEmail] = useState('');
  const [role] = useState<'collaborator'>('collaborator');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!isOpen || !isCreator) return null;

  const trimmedEmail = email.trim();
  const validationResult = AddMemberEmailRequestSchema.safeParse({
    email: trimmedEmail,
    role,
  });

  const isFormValid = validationResult.success;
  const validationError =
    !isFormValid && trimmedEmail.length > 0
      ? validationResult.error.issues.map((i) => i.message).join('. ')
      : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setErrorMessage(null);

    const validation = AddMemberEmailRequestSchema.safeParse({
      email: trimmedEmail,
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
      setEmail('');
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
            id="member-email"
            label="Correo institucional *"
            error={validationError}
            hint="Ingresa el correo exacto de la cuenta institucional autorizada."
          >
            <Input
              type="email"
              required
              disabled={submitting}
              hasError={Boolean(validationError)}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrorMessage(null);
              }}
              placeholder="nombre@unsch.edu.pe"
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
