import { type RefObject, useLayoutEffect } from 'react';
import { cssZoom } from '../../cssZoom';

const GUTTER = 8;
const GAP = 6;

/** Keep a report popup in the viewport even inside a scrollable or clipped panel. */
export function usePanelPopover(
  anchor: RefObject<HTMLElement | null>,
  popup: RefObject<HTMLElement | null>,
  open: boolean,
  align: 'start' | 'end',
) {
  const supported = typeof HTMLElement !== 'undefined' && typeof HTMLElement.prototype.showPopover === 'function';

  useLayoutEffect(() => {
    const element = popup.current;
    const trigger = anchor.current;
    if (!open || !supported || !element || !trigger) return;

    element.showPopover();
    let frame = 0;
    const place = () => {
      const zoom = cssZoom(element);
      const viewport = document.documentElement;
      const anchor = trigger.getBoundingClientRect();
      element.style.maxWidth = `${(viewport.clientWidth - 2 * GUTTER) / zoom}px`;

      const below = viewport.clientHeight - anchor.bottom - GAP - GUTTER;
      const above = anchor.top - GAP - GUTTER;
      const height = (element.scrollHeight + element.offsetHeight - element.clientHeight) * zoom;
      const placeBelow = below >= height || below >= above;
      element.style.maxHeight = `${Math.max(0, placeBelow ? below : above) / zoom}px`;

      const { width, height: visibleHeight } = element.getBoundingClientRect();
      const x = align === 'start' ? anchor.left : anchor.right - width;
      const y = placeBelow ? anchor.bottom + GAP : anchor.top - GAP - visibleHeight;
      element.style.left = `${Math.max(GUTTER, Math.min(x, viewport.clientWidth - width - GUTTER)) / zoom}px`;
      element.style.top = `${Math.max(GUTTER, y) / zoom}px`;
    };
    const schedule = (event?: Event) => {
      if (event?.target instanceof Node && element.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(place);
    };

    place();
    const resize = new ResizeObserver(() => schedule());
    resize.observe(trigger);
    resize.observe(element);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (element.isConnected) element.hidePopover();
    };
  }, [align, anchor, open, popup, supported]);

  return supported ? ('manual' as const) : undefined;
}
