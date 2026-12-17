/**
 * @vitest-environment jsdom
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FolderKanban, AlertTriangle } from 'lucide-react';
import { StatCard } from './StatCard.js';

describe('StatCard', () => {
  it('renders value, label and icon', () => {
    render(<StatCard icon={FolderKanban} value={3} label="Proyectos activos" />);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Proyectos activos')).toBeInTheDocument();
  });

  it('renders sublabel when provided', () => {
    render(
      <StatCard
        icon={FolderKanban}
        value={5}
        label="Total"
        sublabel="de los cuales 2 archivados"
      />,
    );
    expect(screen.getByText('de los cuales 2 archivados')).toBeInTheDocument();
  });

  it('does not render sublabel when omitted', () => {
    render(<StatCard icon={FolderKanban} value={1} label="Total" />);
    expect(screen.queryByText(/de los cuales/i)).not.toBeInTheDocument();
  });

  it('uses provided aria-label instead of fallback', () => {
    render(
      <StatCard
        icon={FolderKanban}
        value={2}
        label="Activos"
        aria-label="Proyectos activos: 2 de 5"
      />,
    );
    expect(screen.getByRole('article', { name: 'Proyectos activos: 2 de 5' })).toBeInTheDocument();
  });

  it('builds fallback aria-label from label and value', () => {
    render(<StatCard icon={FolderKanban} value={7} label="Cursos únicos" />);
    expect(screen.getByRole('article', { name: 'Cursos únicos: 7' })).toBeInTheDocument();
  });

  it('applies danger tone classes to value', () => {
    render(<StatCard icon={AlertTriangle} value={2} label="Vencidos" tone="danger" />);
    const valueEl = screen.getByText('2');
    expect(valueEl.className).toContain('text-status-danger');
  });

  it('applies success tone icon class', () => {
    render(<StatCard icon={FolderKanban} value={4} label="Aprobados" tone="success" />);
    // The icon wrapper has the tone class; value has success class
    const valueEl = screen.getByText('4');
    expect(valueEl.className).toContain('text-status-success');
  });

  it('applies default tone when tone is omitted', () => {
    render(<StatCard icon={FolderKanban} value={1} label="Label" />);
    const valueEl = screen.getByText('1');
    expect(valueEl.className).toContain('text-foreground');
  });

  it('renders string value', () => {
    render(<StatCard icon={FolderKanban} value="N/A" label="Estado" />);
    expect(screen.getByText('N/A')).toBeInTheDocument();
  });
});
