/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { HealthResponse, ProjectResponse } from '@is488/shared';
import { AppShell } from './AppShell.js';
import * as projectDetailModule from './ProjectDetail.js';

describe('AppShell Component (Frontend SPA Baseline)', () => {
  const dummyProject: ProjectResponse = {
    id: 'b1eebc99-9c0b-4ef8-bb6d-6bb9bd380a22',
    title: 'Proyecto de Prueba AppShell',
    description: 'Descripción de prueba',
    courseCode: 'IS-488',
    status: 'active',
    startDate: '2026-10-15T00:00:00.000Z',
    targetDate: '2026-12-15T23:59:59.000Z',
    creatorId: '11111111-1111-4111-8111-111111111111',
    createdAt: '2026-10-11T12:00:00.000Z',
    updatedAt: '2026-10-11T12:00:00.000Z',
  };

  const defaultMockProjectsFetcher = vi.fn().mockResolvedValue([dummyProject]);
  const defaultMockProjectCreator = vi.fn().mockResolvedValue(dummyProject);

  it.each([
    [true, 'Google institucional está vinculado.', false],
    [false, 'Google institucional no está vinculado.', true],
    [undefined, 'No se pudo comprobar la vinculación de Google.', false],
  ])('muestra el estado de Google en Mi cuenta: %s', async (googleLinked, message, canLink) => {
    const openLink = vi.fn();
    render(
      <AppShell
        user={{
          userId: '11111111-1111-4111-8111-111111111111',
          role: 'teacher',
          name: 'Docente Demo',
          email: 'docente@unsch.edu.pe',
          expiresAt: '2099-01-01T00:00:00.000Z',
          googleLinked,
        }}
        projectsFetcher={defaultMockProjectsFetcher}
        onOpenGoogleLink={openLink}
      />,
    );
    expect(await screen.findByRole('article', { name: /Proyectos visibles:/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Vincular Google institucional' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mi cuenta' }));
    expect(screen.getByText(message)).toBeVisible();
    const link = screen.queryByRole('button', { name: 'Vincular Google institucional' });
    expect(Boolean(link)).toBe(canLink);
    if (link) {
      fireEvent.click(link);
      expect(openLink).toHaveBeenCalledTimes(1);
    }
  });

  it('muestra proyectos sin exponer diagnósticos de infraestructura', async () => {
    const healthFetcher = vi.fn();
    render(<AppShell healthFetcher={healthFetcher} projectsFetcher={defaultMockProjectsFetcher} />);
    expect(await screen.findByText('Proyecto de Prueba AppShell')).toBeInTheDocument();
    expect(
      screen.queryByText(/Arquitectura y Gobernanza|Diagnóstico de Disponibilidad|PostgreSQL/),
    ).not.toBeInTheDocument();
    expect(healthFetcher).not.toHaveBeenCalled();
  });

  it('debe renderizar la sección de proyectos e interactuar con el modal de creación', async () => {
    const mockHealth: HealthResponse = {
      status: 'ok',
      timestamp: '2026-10-10T12:00:00.000Z',
      version: '0.1.0',
    };
    const mockFetcher = vi.fn().mockResolvedValue(mockHealth);

    render(
      <AppShell
        healthFetcher={mockFetcher}
        projectsFetcher={defaultMockProjectsFetcher}
        projectCreator={defaultMockProjectCreator}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Proyecto de Prueba AppShell')).toBeInTheDocument();
    });

    // Abrir modal de creación
    const createBtn = screen.getByRole('button', { name: /Nuevo Proyecto/i });
    fireEvent.click(createBtn);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('debe navegar hacia la vista de detalle de un proyecto y regresar a la lista de proyectos', async () => {
    const mockHealth: HealthResponse = {
      status: 'ok',
      timestamp: '2026-10-10T12:00:00.000Z',
      version: '0.1.0',
    };
    const mockFetcher = vi.fn().mockResolvedValue(mockHealth);

    render(
      <AppShell
        healthFetcher={mockFetcher}
        projectsFetcher={defaultMockProjectsFetcher}
        projectCreator={defaultMockProjectCreator}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Proyecto de Prueba AppShell')).toBeInTheDocument();
    });

    const viewDetailBtn = screen.getByTestId(`view-project-btn-${dummyProject.id}`);
    fireEvent.click(viewDetailBtn);

    // Debe mostrar la vista de detalle
    expect(screen.getByTestId('project-detail-view')).toBeInTheDocument();

    // Regresar a la lista
    const backBtn = screen.getByTestId('back-to-list-btn');
    fireEvent.click(backBtn);

    // Debe volver a la lista
    expect(screen.queryByTestId('project-detail-view')).not.toBeInTheDocument();
    expect(screen.getByText('Proyecto de Prueba AppShell')).toBeInTheDocument();
  });

  it('debe iniciar en la vista Inicio (Dashboard) cuando hay usuario autenticado y permitir navegar a Proyectos', async () => {
    const mockHealth: HealthResponse = {
      status: 'ok',
      timestamp: '2026-10-10T12:00:00.000Z',
      version: '0.1.0',
    };
    const mockFetcher = vi.fn().mockResolvedValue(mockHealth);

    render(
      <AppShell
        user={{
          userId: '11111111-1111-4111-8111-111111111111',
          role: 'teacher',
          name: 'Docente Demo',
          email: 'docente@unsch.edu.pe',
          expiresAt: '2026-12-31T23:59:59.000Z',
        }}
        healthFetcher={mockFetcher}
        projectsFetcher={defaultMockProjectsFetcher}
        projectCreator={defaultMockProjectCreator}
      />,
    );

    expect(screen.getByRole('button', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page');
    expect(await screen.findByText(/Bienvenido\/a, Docente Demo/i)).toBeInTheDocument();
    expect(mockFetcher).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Proyectos' }));
    await waitFor(() => {
      expect(screen.getByText('Gestión de Proyectos Académicos')).toBeInTheDocument();
    });
  });

  it('vuelve a la lista desde otra vista y permite abrir nuevamente el detalle', async () => {
    const detail = vi
      .spyOn(projectDetailModule, 'ProjectDetail')
      .mockImplementation(({ project }) => (
        <div data-testid="project-detail-view">{project.title}</div>
      ));
    try {
      render(
        <AppShell
          user={{
            userId: '11111111-1111-4111-8111-111111111111',
            role: 'teacher',
            name: 'Docente Demo',
            email: 'docente@unsch.edu.pe',
            expiresAt: '2099-01-01T00:00:00.000Z',
          }}
          healthFetcher={vi.fn().mockResolvedValue({
            status: 'ok',
            timestamp: '2026-10-10T12:00:00.000Z',
            version: '0.1.0',
          })}
          projectsFetcher={defaultMockProjectsFetcher}
        />,
      );

      fireEvent.click(screen.getByRole('button', { name: 'Proyectos' }));
      fireEvent.click(await screen.findByTestId(`view-project-btn-${dummyProject.id}`));
      expect(screen.getByTestId('project-detail-view')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Inicio' }));
      fireEvent.click(screen.getByRole('button', { name: 'Proyectos' }));
      expect(screen.queryByTestId('project-detail-view')).not.toBeInTheDocument();
      fireEvent.click(screen.getByTestId(`view-project-btn-${dummyProject.id}`));
      expect(screen.getByTestId('project-detail-view')).toBeInTheDocument();
      expect(screen.getByTestId('project-detail-view')).toHaveTextContent(dummyProject.title);
    } finally {
      detail.mockRestore();
    }
  });

  it('reutiliza proyectos en DashboardView sin consultar ni mostrar diagnósticos', async () => {
    const mockHealth: HealthResponse = {
      status: 'ok',
      timestamp: '2026-10-10T12:00:00.000Z',
      version: '0.1.0',
    };
    const healthFetcher = vi.fn().mockResolvedValue(mockHealth);
    const projectsFetcher = vi.fn().mockResolvedValue([]);

    render(
      <AppShell
        user={{
          userId: '11111111-1111-4111-8111-111111111111',
          role: 'teacher',
          name: 'Docente Demo',
          email: 'docente@unsch.edu.pe',
          expiresAt: '2026-12-31T23:59:59.000Z',
        }}
        healthFetcher={healthFetcher}
        projectsFetcher={projectsFetcher}
        projectCreator={defaultMockProjectCreator}
      />,
    );

    expect(await screen.findByText(/Bienvenido\/a, Docente Demo/i)).toBeInTheDocument();
    expect(healthFetcher).not.toHaveBeenCalled();
    expect(projectsFetcher).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Diagnóstico de Disponibilidad Operativa')).not.toBeInTheDocument();
  });
});
