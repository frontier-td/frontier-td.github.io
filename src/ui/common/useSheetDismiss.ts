import { useEffect, useRef } from 'react';
import { shouldDismissSheet } from '../../engine/input/mobileInput';

interface DragState {
  el: HTMLElement;
  kind: 'panel' | 'context';
  pointerId: number;
  startX: number;
  startY: number;
  startT: number;
  dragging: boolean;
}

/**
 * Enables the mobile grabber bar: drag a bottom sheet (popover panel or selected-structure drawer)
 * down from its top handle/header area to dismiss it. Short drags spring back.
 */
export function useSheetDismiss(onClosePanel: () => void, onCloseContext: () => void): void {
  const closePanelRef = useRef(onClosePanel);
  const closeContextRef = useRef(onCloseContext);
  closePanelRef.current = onClosePanel;
  closeContextRef.current = onCloseContext;

  useEffect(() => {
    let active: DragState | null = null;

    const finish = (a: DragState, dismissed: boolean) => {
      a.el.classList.remove('sheet-dragging');
      if (dismissed) {
        a.el.style.transition = 'transform 170ms ease-in, opacity 170ms ease-in';
        a.el.style.transform = 'translate3d(0, 115%, 0)';
        a.el.style.opacity = '0.35';
        window.setTimeout(() => {
          if (a.kind === 'panel') closePanelRef.current();
          else closeContextRef.current();
        }, 170);
      } else {
        a.el.style.transition = 'transform 170ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 170ms ease-out';
        a.el.style.transform = '';
        a.el.style.opacity = '';
      }
    };

    const onDown = (e: PointerEvent) => {
      if (active) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('button, a, input, select, textarea, summary, [data-no-sheet-drag], .guide-tabs')) return;
      const panel = target.closest('.popover-panel') as HTMLElement | null;
      const context = panel ? null : (target.closest('.context-panel') as HTMLElement | null);
      const el = panel ?? context;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // Only start the gesture from the grabber / header strip at the top of the sheet.
      if (e.clientY - rect.top > Math.min(72, rect.height * 0.28)) return;
      active = {
        el,
        kind: panel ? 'panel' : 'context',
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startT: performance.now(),
        dragging: false,
      };
    };

    const onMove = (e: PointerEvent) => {
      const a = active;
      if (!a || e.pointerId !== a.pointerId) return;
      const dy = e.clientY - a.startY;
      const dx = e.clientX - a.startX;
      if (!a.dragging) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        if (Math.abs(dx) > Math.abs(dy) * 1.2) {
          active = null;
          return;
        }
        a.dragging = true;
        a.el.style.transition = 'none';
        a.el.classList.add('sheet-dragging');
      }
      if (e.cancelable) e.preventDefault();
      const offset = Math.max(0, dy);
      a.el.style.transform = `translate3d(0, ${offset}px, 0)`;
      a.el.style.opacity = String(1 - Math.min(0.35, offset / 520));
    };

    const onUp = (e: PointerEvent) => {
      const a = active;
      if (!a || e.pointerId !== a.pointerId) return;
      active = null;
      if (!a.dragging) return;
      const dy = Math.max(0, e.clientY - a.startY);
      const elapsed = performance.now() - a.startT;
      finish(a, e.type === 'pointerup' && shouldDismissSheet(dy, elapsed));
    };

    document.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, []);
}
