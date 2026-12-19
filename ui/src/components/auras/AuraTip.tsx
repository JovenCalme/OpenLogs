import { type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';

const GAP_PX = 6;
const EDGE_PX = 4;

interface OpenTip {
  id: string;
  anchor: HTMLElement;
}

const useOpenTip = create<{ tip: OpenTip | null }>(() => ({ tip: null }));

const show = (tip: OpenTip) => useOpenTip.setState({ tip });
const hide = (id: string) => useOpenTip.setState((state) => (state.tip?.id === id ? { tip: null } : state));

/** One tooltip across the report and replay, available to pointer, touch and keyboard users. */
export function useAuraTip() {
  const id = useId();
  const anchor = useOpenTip((state) => (state.tip?.id === id ? state.tip.anchor : null));

  useEffect(() => () => hide(id), [id]);

  useEffect(() => {
    if (!anchor) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node && anchor.contains(event.target))) hide(id);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide(id);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [anchor, id]);

  const open = (event: { currentTarget: HTMLElement }) => show({ id, anchor: event.currentTarget });
  const openOnTap = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.pointerType === 'touch') open(event);
  };
  return {
    anchor,
    id,
    handlers: {
      'aria-describedby': anchor ? id : undefined,
      onMouseEnter: open,
      onPointerUp: openOnTap,
      onMouseLeave: () => hide(id),
      onFocus: open,
      onBlur: () => hide(id),
    },
  };
}

/** Above the anchor where possible, and within the viewport even in a clipped report. */
function place(tip: HTMLElement, anchor: HTMLElement) {
  const at = anchor.getBoundingClientRect();
  const width = tip.offsetWidth;
  const height = tip.offsetHeight;
  const viewport = document.documentElement;
  if (tip.querySelector('.item-tooltip')) {
    // Long set descriptions can exceed the space both above and below a row.
    const scale = Math.min(1, (viewport.clientHeight - 2 * EDGE_PX) / Math.max(1, height));
    const w = width * scale;
    const h = height * scale;
    const side = at.right + GAP_PX + w <= viewport.clientWidth - EDGE_PX
      ? at.right + GAP_PX : at.left - GAP_PX - w;
    const left = Math.max(EDGE_PX, Math.min(side, viewport.clientWidth - w - EDGE_PX));
    const top = Math.max(EDGE_PX, Math.min(at.top, viewport.clientHeight - h - EDGE_PX));
    tip.style.transformOrigin = 'top left';
    tip.style.transform = 'scale(' + scale + ')';
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    return;
  }
  const centred = at.left + at.width / 2 - width / 2;
  const left = Math.max(EDGE_PX, Math.min(viewport.clientWidth - width - EDGE_PX, centred));
  const above = at.top - GAP_PX - height;
  const below = at.bottom + GAP_PX;
  const top = above >= EDGE_PX ? above : Math.max(EDGE_PX, Math.min(viewport.clientHeight - height - EDGE_PX, below));
  tip.style.left = `${left}px`;
  tip.style.top = `${top}px`;
}

export function AuraTip({ anchor, id, children }: { anchor: HTMLElement; id: string; children: ReactNode }) {
  const tip = useRef<HTMLDivElement>(null);
  const reposition = () => { if (tip.current) place(tip.current, anchor); };

  useLayoutEffect(reposition);

  useLayoutEffect(() => {
    const reposition = () => { if (tip.current) place(tip.current, anchor); };
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reposition);
    if (tip.current) observer?.observe(tip.current);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [anchor]);

  return createPortal(
    <div ref={tip} id={id} className="hud-aura-tip" role="tooltip">
      {children}
    </div>,
    document.body,
  );
}
