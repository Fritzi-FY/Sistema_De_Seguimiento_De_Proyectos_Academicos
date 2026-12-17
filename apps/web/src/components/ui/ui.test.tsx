import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  EmptyState,
  ErrorBanner,
  FormField,
  Input,
  Select,
  Skeleton,
  Textarea,
} from './index.js';

describe('UI Primitives', () => {
  afterEach(() => {
    document.body.style.overflow = '';
  });
  it('renderiza Button con variantes, estado loading y tipo button por defecto', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <Button variant="primary" onClick={onClick}>
        Guardar
      </Button>,
    );

    const btn = screen.getByRole('button', { name: 'Guardar' });
    expect(btn).toHaveAttribute('type', 'button');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);

    rerender(
      <Button variant="danger" loading>
        Eliminando
      </Button>,
    );
    expect(screen.getByRole('button', { name: 'Eliminando' })).toBeDisabled();
  });

  it('renderiza Card y Badge con variantes semánticas', () => {
    render(
      <Card elevated>
        <CardHeader>
          <CardTitle>Título de tarjeta</CardTitle>
        </CardHeader>
        <CardContent>
          <Badge variant="teal">Activo</Badge>
        </CardContent>
      </Card>,
    );

    expect(screen.getByRole('heading', { name: 'Título de tarjeta' })).toBeInTheDocument();
    expect(screen.getByText('Activo')).toBeInTheDocument();
  });

  it('vincula FormField con Input, Textarea y Select y muestra errores accesibles', () => {
    render(
      <div>
        <FormField id="nombre" label="Nombre" required error="Campo obligatorio">
          <Input id="nombre" hasError placeholder="Proyecto" />
        </FormField>
        <FormField id="desc" label="Descripción" hint="Máximo 200 caracteres">
          <Textarea id="desc" />
        </FormField>
        <FormField id="estado" label="Estado">
          <Select id="estado" defaultValue="active">
            <option value="active">Activo</option>
          </Select>
        </FormField>
      </div>,
    );

    expect(screen.getByLabelText(/Nombre/)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText(/Nombre/)).toHaveAttribute('aria-describedby', 'nombre-error');
    expect(screen.getByRole('alert')).toHaveTextContent('Campo obligatorio');
    expect(screen.getByLabelText('Descripción')).toHaveAttribute('aria-describedby', 'desc-hint');
    expect(screen.getByText('Máximo 200 caracteres')).toBeInTheDocument();
    expect(screen.getByLabelText('Estado')).toHaveValue('active');
  });

  it('genera IDs únicos en FormField cuando se omite id y preserva aria-describedby personalizado', () => {
    render(
      <div>
        <FormField label="Correo" hint="Institucional">
          <Input aria-describedby="custom-note" />
        </FormField>
        <FormField label="Código">
          <Input />
        </FormField>
      </div>,
    );

    const emailInput = screen.getByLabelText('Correo');
    const codeInput = screen.getByLabelText('Código');
    expect(emailInput.id).toBeTruthy();
    expect(codeInput.id).toBeTruthy();
    expect(emailInput.id).not.toBe(codeInput.id);
    expect(emailInput.getAttribute('aria-describedby')).toContain('custom-note');
    expect(emailInput.getAttribute('aria-describedby')).toContain(`${emailInput.id}-hint`);
  });

  it('abre y cierra Dialog mediante botón y tecla Escape, asocia description y bloquea scroll', () => {
    const onClose = vi.fn();
    render(
      <Dialog isOpen={true} onClose={onClose} title="Crear elemento" description="Subtítulo">
        <p>Contenido modal</p>
      </Dialog>,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveAttribute('aria-describedby');
    expect(document.getElementById(dialog.getAttribute('aria-describedby')!)).toHaveTextContent(
      'Subtítulo',
    );
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByText('Contenido modal')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar diálogo' }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('gestiona foco inicial, focus trap con Tab/Shift+Tab y retorno de foco al cerrar Dialog', () => {
    function DialogHost() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Abrir modal
          </button>
          <Dialog isOpen={open} onClose={() => setOpen(false)} title="Modal accesible">
            <Input placeholder="Primer campo" />
            <Button onClick={() => setOpen(false)}>Aceptar</Button>
          </Dialog>
        </div>
      );
    }

    render(<DialogHost />);

    const trigger = screen.getByRole('button', { name: 'Abrir modal' });
    trigger.focus();
    fireEvent.click(trigger);

    expect(document.body.style.overflow).toBe('hidden');
    const closeBtn = screen.getByRole('button', { name: 'Cerrar diálogo' });
    const acceptBtn = screen.getByRole('button', { name: 'Aceptar' });

    // Foco inicial en el primer elemento enfocable (botón cerrar)
    expect(closeBtn).toHaveFocus();

    // Shift+Tab desde el primero envuelve al último
    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    expect(acceptBtn).toHaveFocus();

    // Tab desde el último envuelve al primero
    fireEvent.keyDown(window, { key: 'Tab' });
    expect(closeBtn).toHaveFocus();

    // Cerrar con Escape restaura scroll y foco al disparador
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.body.style.overflow).toBe('');
    expect(trigger).toHaveFocus();
  });

  it('respeta closeDisabled y closeLabel personalizado en Dialog', () => {
    const onClose = vi.fn();
    render(
      <Dialog
        isOpen={true}
        onClose={onClose}
        title="Operación en curso"
        closeLabel="Cerrar ventana"
        closeDisabled={true}
      >
        <p>Procesando...</p>
      </Dialog>,
    );

    const closeBtn = screen.getByRole('button', { name: 'Cerrar ventana' });
    expect(closeBtn).toBeDisabled();
    expect(closeBtn.className).toContain('min-h-11');
    expect(closeBtn.className).toContain('min-w-11');
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(screen.getByRole('dialog').parentElement!);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('usa contraste accesible en danger y área táctil mínima en sm para móvil', () => {
    render(
      <Button variant="danger" size="sm">
        Eliminar
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Eliminar' });
    expect(btn.className).toContain('text-status-danger-foreground');
    expect(btn.className).toContain('min-h-11');
    expect(btn.className).toContain('lg:min-h-9');
  });

  it('renderiza Skeleton, EmptyState y ErrorBanner con reintento', () => {
    const onRetry = vi.fn();
    render(
      <div>
        <Skeleton label="Cargando bloques" className="h-6 w-32" />
        <EmptyState
          title="Sin elementos"
          description="Crea uno nuevo"
          action={<Button>Nuevo</Button>}
        />
        <ErrorBanner title="Error de red" message="Tiempo agotado" onRetry={onRetry} />
      </div>,
    );

    expect(screen.getByRole('status', { name: 'Cargando bloques' })).toBeInTheDocument();
    expect(screen.getByText('Sin elementos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Nuevo' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Tiempo agotado');

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
