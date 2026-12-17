import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { Bell, FolderKanban } from 'lucide-react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '../../theme/ThemeProvider.js';
import { Dialog } from '../ui/index.js';
import { AppLayout, type AppNavItem } from './AppLayout.js';

describe('AppLayout', () => {
  afterEach(() => {
    document.body.style.overflow = '';
  });
  const baseNav: AppNavItem[] = [
    {
      id: 'projects',
      label: 'Proyectos',
      icon: FolderKanban,
      active: true,
      onSelect: vi.fn(),
    },
    {
      id: 'notifications',
      label: 'Notificaciones',
      icon: Bell,
      active: false,
      onSelect: vi.fn(),
    },
  ];

  it('permite contraer y expandir la barra lateral en escritorio y muestra ThemeToggle', () => {
    render(
      <ThemeProvider>
        <AppLayout devIdentityLabel="Sesión Dev" navItems={baseNav} breadcrumb="Proyectos / Demo">
          <p>Contenido principal</p>
        </AppLayout>
      </ThemeProvider>,
    );

    expect(screen.getByText('Saltar al contenido principal')).toHaveAttribute(
      'href',
      '#main-content',
    );
    expect(screen.getByRole('group', { name: 'Selector de tema' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Proyectos' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const collapseBtn = screen.getByRole('button', { name: 'Contraer barra lateral' });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(collapseBtn);

    const expandBtn = screen.getByRole('button', { name: 'Expandir barra lateral' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
  });

  it('abre y cierra el menú móvil, atrapa el foco, bloquea el scroll y devuelve el foco al botón', () => {
    const onSelect = vi.fn();
    render(
      <ThemeProvider>
        <AppLayout
          devIdentityLabel="Sesión Dev"
          navItems={[{ ...baseNav[0]!, onSelect }]}
          breadcrumb="Proyectos"
        >
          <p>Contenido</p>
        </AppLayout>
      </ThemeProvider>,
    );

    const openBtn = screen.getByRole('button', { name: 'Abrir menú de navegación' });
    openBtn.focus();
    fireEvent.click(openBtn);

    expect(screen.getByRole('dialog', { name: 'Menú de navegación' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    const closeBtn = screen.getByRole('button', { name: 'Cerrar menú de navegación' });
    expect(closeBtn).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Tab', shiftKey: true });
    const navButtons = screen.getAllByRole('button', { name: 'Proyectos' });
    const drawerNavBtn = navButtons[navButtons.length - 1]!;
    expect(drawerNavBtn).toHaveFocus();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Menú de navegación' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    expect(openBtn).toHaveFocus();
  });

  it('mantiene el bloqueo de scroll y cierra solo la capa superior si coexisten Drawer y Dialog', () => {
    function CoexistenceHost() {
      const [dialogOpen, setDialogOpen] = useState(true);
      return (
        <ThemeProvider>
          <AppLayout devIdentityLabel="Dev" navItems={baseNav} breadcrumb="Proyectos">
            <Dialog isOpen={dialogOpen} onClose={() => setDialogOpen(false)} title="Diálogo activo">
              <p>Contenido modal</p>
            </Dialog>
          </AppLayout>
        </ThemeProvider>
      );
    }

    render(<CoexistenceHost />);

    // Abrir drawer primero no aplica aquí porque Dialog abre al montar; abrimos Drawer después para superponerlo
    expect(screen.getByRole('dialog', { name: 'Diálogo activo' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Abrir menú de navegación' }));
    expect(screen.getByRole('dialog', { name: 'Menú de navegación' })).toBeInTheDocument();

    // Primer Escape cierra solo el Drawer (capa superior), manteniendo Dialog y overflow hidden
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Menú de navegación' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Diálogo activo' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');

    // Segundo Escape cierra el Dialog y restaura el scroll
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Diálogo activo' })).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
  });

  it('muestra identidad de usuario, botón Cerrar sesión y errores de sesión en topbar unificada', () => {
    const onSignOut = vi.fn();
    render(
      <ThemeProvider>
        <AppLayout
          user={{
            userId: '11111111-1111-4111-8111-111111111111',
            role: 'student',
            name: 'Estudiante Demo',
            email: 'demo@unsch.edu.pe',
            expiresAt: new Date(Date.now() + 3600000).toISOString(),
          }}
          devIdentityLabel="Dev"
          navItems={baseNav}
          breadcrumb="Proyectos"
          onSignOut={onSignOut}
          signOutError="Error al cerrar sesión"
        >
          <p>Contenido</p>
        </AppLayout>
      </ThemeProvider>,
    );

    expect(screen.getByTestId('session-user')).toHaveTextContent('Estudiante Demo · Estudiante');
    expect(screen.getByRole('alert')).toHaveTextContent('Error al cerrar sesión');

    fireEvent.click(screen.getByTestId('logout'));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
