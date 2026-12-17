import React, { useCallback, useRef, useState } from 'react';
import type { CurrentUser } from '@is488/shared';
import {
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Layers,
  LogOut,
  Menu,
  UserCheck,
  X,
  type LucideIcon,
} from 'lucide-react';
import { ThemeToggle } from '../ThemeToggle.js';
import { Badge, Button, ErrorBanner } from '../ui/index.js';
import { useOverlayA11y } from '../ui/modal-a11y.js';

export interface AppNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  onSelect: () => void;
}

export interface AppLayoutProps {
  user?: CurrentUser;
  devIdentityLabel: string;
  navItems: readonly AppNavItem[];
  breadcrumb: string;
  onSignOut?: () => void;
  onOpenGoogleLink?: () => void;
  signingOut?: boolean;
  signOutError?: string;
  version?: string;
  children: React.ReactNode;
}

/**
 * Layout principal SaaS con sidebar colapsable en escritorio, drawer en móvil/tablet,
 * topbar unificada con ThemeToggle y área de contenido principal.
 */
export const AppLayout: React.FC<AppLayoutProps> = ({
  user,
  devIdentityLabel,
  navItems,
  breadcrumb,
  onSignOut,
  onOpenGoogleLink,
  signingOut = false,
  signOutError,
  version = '0.1.0',
  children,
}) => {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileDrawerRef = useRef<HTMLDivElement>(null);
  const mobileMenuButtonRef = useRef<HTMLButtonElement>(null);

  const closeMobileMenu = useCallback(() => {
    setMobileMenuOpen(false);
  }, []);

  useOverlayA11y({
    active: mobileMenuOpen,
    containerRef: mobileDrawerRef,
    restoreFocusTo: mobileMenuButtonRef,
    onEscape: closeMobileMenu,
  });

  const renderNavLinks = (collapsed: boolean, closeOnSelect: boolean) => (
    <nav aria-label="Secciones de la aplicación" className="flex flex-1 flex-col gap-1 p-3">
      {navItems.map(({ id, label, icon: Icon, active, onSelect }) => (
        <button
          key={id}
          type="button"
          aria-current={active ? 'page' : undefined}
          aria-label={collapsed ? label : undefined}
          title={collapsed ? label : undefined}
          onClick={() => {
            onSelect();
            if (closeOnSelect) setMobileMenuOpen(false);
          }}
          className={`flex min-h-11 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
            active
              ? 'bg-primary text-primary-foreground shadow-sm'
              : 'text-foreground-secondary hover:bg-surface-elevated hover:text-foreground'
          } ${collapsed ? 'justify-center px-2' : ''}`}
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          {!collapsed && <span className="truncate">{label}</span>}
        </button>
      ))}
    </nav>
  );

  return (
    <div className="flex min-h-screen bg-canvas text-foreground transition-colors">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Saltar al contenido principal
      </a>

      {/* Sidebar de escritorio */}
      <aside
        aria-label="Navegación lateral"
        className={`hidden shrink-0 flex-col border-r border-border bg-surface transition-[width] duration-200 lg:flex ${
          sidebarCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        <div
          className={`flex h-16 items-center border-b border-border px-3 ${
            sidebarCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-unsch-garnet text-white shadow-sm">
              <GraduationCap className="h-5 w-5" aria-hidden="true" />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="truncate text-sm font-bold tracking-tight text-foreground">
                  IS488 Proyectos
                </p>
                <p className="truncate text-[11px] font-medium text-foreground-muted">
                  UNSCH · Sistemas
                </p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-expanded={true}
              aria-label="Contraer barra lateral"
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-foreground-secondary hover:bg-surface-elevated hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="flex justify-center border-b border-border py-2">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-expanded={false}
              aria-label="Expandir barra lateral"
              className="inline-flex min-h-9 min-w-9 items-center justify-center rounded-lg text-foreground-secondary hover:bg-surface-elevated hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {renderNavLinks(sidebarCollapsed, false)}

        <div className="border-t border-border p-3">
          <div
            className={`flex items-center gap-2 text-xs text-foreground-muted ${
              sidebarCollapsed ? 'justify-center' : 'justify-between'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              {!sidebarCollapsed && <span>v{version}</span>}
            </span>
            {!sidebarCollapsed && <Badge variant="neutral">UNSCH</Badge>}
          </div>
        </div>
      </aside>

      {/* Drawer móvil y tablet */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-slate-950/60 lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setMobileMenuOpen(false);
            }
          }}
        >
          <div
            ref={mobileDrawerRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Menú de navegación"
            className="flex h-full w-72 max-w-[85vw] flex-col border-r border-border bg-surface shadow-xl focus:outline-none"
          >
            <div className="flex h-16 items-center justify-between border-b border-border px-4">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-unsch-garnet text-white">
                  <GraduationCap className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-bold text-foreground">IS488 Proyectos</p>
                  <p className="text-[11px] text-foreground-muted">UNSCH · Sistemas</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú de navegación"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-foreground-secondary hover:bg-surface-elevated hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            {renderNavLinks(false, true)}
            <div className="border-t border-border p-4 text-xs text-foreground-muted">
              Sistema de Seguimiento · v{version}
            </div>
          </div>
        </div>
      )}

      {/* Columna principal: Topbar + Main + Footer */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header
          role="banner"
          className="sticky top-0 z-30 border-b border-border bg-surface/95 backdrop-blur-sm"
        >
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                ref={mobileMenuButtonRef}
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menú de navegación"
                aria-expanded={mobileMenuOpen}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border bg-surface text-foreground hover:bg-surface-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden"
              >
                <Menu className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold tracking-tight text-foreground sm:text-lg">
                  Sistema de Seguimiento de Proyectos Académicos
                </h1>
                <p className="truncate text-xs font-medium text-foreground-secondary">
                  {breadcrumb}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <ThemeToggle />

              {user ? (
                <Badge
                  variant="info"
                  data-testid="session-user"
                  data-user-id={user.userId}
                  data-role={user.role}
                  className="hidden sm:inline-flex"
                >
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="max-w-[220px] truncate">
                    {user.name} · {user.role}
                  </span>
                </Badge>
              ) : (
                <Badge variant="warning" className="hidden sm:inline-flex">
                  <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{devIdentityLabel}</span>
                </Badge>
              )}

              {onOpenGoogleLink && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="open-google-link"
                  disabled={signingOut}
                  onClick={onOpenGoogleLink}
                  className="min-h-11 lg:min-h-9"
                >
                  <span>Vincular Google institucional</span>
                </Button>
              )}

              {onSignOut && (
                <Button
                  variant="outline"
                  size="sm"
                  data-testid="logout"
                  disabled={signingOut}
                  onClick={onSignOut}
                  className="min-h-11 lg:min-h-9"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Cerrar sesión</span>
                </Button>
              )}
            </div>
          </div>
          {signOutError && (
            <div className="mx-auto max-w-7xl px-4 pb-3 sm:px-6 lg:px-8">
              <ErrorBanner title="Sesión" message={signOutError} />
            </div>
          )}
        </header>

        <main
          id="main-content"
          className="mx-auto flex w-full max-w-7xl flex-1 flex-col space-y-6 px-4 py-6 sm:px-6 lg:px-8"
        >
          {children}
        </main>

        <footer className="mt-auto border-t border-border bg-surface py-4" role="contentinfo">
          <div className="mx-auto max-w-7xl px-4 text-center text-xs text-foreground-muted sm:px-6 lg:px-8">
            Sistema de Seguimiento de Proyectos Académicos · Escuela Profesional de Ingeniería de
            Sistemas · UNSCH 2026
          </div>
        </footer>
      </div>
    </div>
  );
};
