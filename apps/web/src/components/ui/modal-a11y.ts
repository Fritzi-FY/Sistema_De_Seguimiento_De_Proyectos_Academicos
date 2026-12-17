import { useEffect, useId, type RefObject } from 'react';

let bodyScrollLockCount = 0;
let previousBodyOverflow = '';
const activeOverlayStack: string[] = [];

/** Adquiere un bloqueo de scroll sobre `document.body` con conteo de referencias. */
export function acquireBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (bodyScrollLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  bodyScrollLockCount += 1;
}

/** Libera una referencia de bloqueo de scroll y restaura el estilo original al llegar a cero. */
export function releaseBodyScrollLock(): void {
  if (typeof document === 'undefined' || bodyScrollLockCount === 0) return;
  bodyScrollLockCount -= 1;
  if (bodyScrollLockCount === 0) {
    document.body.style.overflow = previousBodyOverflow;
  }
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true',
  );
}

export interface UseOverlayA11yOptions {
  active: boolean;
  containerRef: RefObject<HTMLElement | null>;
  restoreFocusTo?: RefObject<HTMLElement | null>;
  onEscape?: () => void;
}

/**
 * Gestiona foco inicial, focus trap (Tab/Shift+Tab), retorno de foco,
 * bloqueo de scroll del fondo y Escape sobre la capa superior activa.
 */
export function useOverlayA11y({
  active,
  containerRef,
  restoreFocusTo,
  onEscape,
}: UseOverlayA11yOptions): void {
  const overlayId = useId();

  useEffect(() => {
    if (!active) return;

    const triggerElement =
      restoreFocusTo?.current ??
      (document.activeElement instanceof HTMLElement ? document.activeElement : null);

    activeOverlayStack.push(overlayId);
    acquireBodyScrollLock();

    const container = containerRef.current;
    if (container) {
      const focusables = getFocusableElements(container);
      const target = focusables[0] ?? container;
      target.focus();
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const isTopmost = activeOverlayStack[activeOverlayStack.length - 1] === overlayId;
      if (!isTopmost) return;

      if (event.key === 'Escape') {
        event.preventDefault();
        onEscape?.();
        return;
      }

      if (event.key !== 'Tab' || !containerRef.current) return;

      const focusables = getFocusableElements(containerRef.current);
      if (focusables.length === 0) {
        event.preventDefault();
        containerRef.current.focus();
        return;
      }

      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const activeElement = document.activeElement;

      if (event.shiftKey) {
        if (activeElement === first || !containerRef.current.contains(activeElement)) {
          event.preventDefault();
          last.focus();
        }
      } else if (activeElement === last || !containerRef.current.contains(activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      const index = activeOverlayStack.lastIndexOf(overlayId);
      if (index !== -1) {
        activeOverlayStack.splice(index, 1);
      }
      releaseBodyScrollLock();

      const restoreTarget = restoreFocusTo?.current ?? triggerElement;
      if (restoreTarget && restoreTarget.isConnected) {
        restoreTarget.focus();
      }
    };
  }, [active, containerRef, onEscape, overlayId, restoreFocusTo]);
}
