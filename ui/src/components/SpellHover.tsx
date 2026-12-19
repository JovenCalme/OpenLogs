import { useEffect, useId, useState } from 'react';
import { AuraSpellCard } from './auras/AuraSpellCard';
import { AuraTip } from './auras/AuraTip';
import { subscribeCurrentGame } from '../currentGame';

// Event lists can contain thousands of rows. Keep one listener and one card,
// and only subscribe to spell data while a real ability is under the pointer.
export function SpellHover() {
  const id = useId();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const clear = () => setAnchor(null);
    const enter = (event: Event) => {
      const next = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-spell-id]') : null;
      if (!next || Number(next.dataset.spellId) <= 0) return;
      if (event instanceof MouseEvent && event.relatedTarget instanceof Node && next.contains(event.relatedTarget)) return;
      setAnchor(next);
    };
    const leave = (event: MouseEvent | FocusEvent) => {
      if (!(event.target instanceof Element)) return;
      const previous = event.target.closest('[data-spell-id]');
      if (previous && !previous.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null)) {
        setAnchor(current => current === previous ? null : current);
      }
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') clear(); };
    const unsubscribe = subscribeCurrentGame(clear);
    document.addEventListener('mouseover', enter);
    document.addEventListener('mouseout', leave);
    document.addEventListener('focusin', enter);
    document.addEventListener('focusout', leave);
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', clear);
    window.addEventListener('blur', clear);
    return () => {
      unsubscribe();
      document.removeEventListener('mouseover', enter);
      document.removeEventListener('mouseout', leave);
      document.removeEventListener('focusin', enter);
      document.removeEventListener('focusout', leave);
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', clear);
      window.removeEventListener('blur', clear);
    };
  }, []);
  useEffect(() => {
    if (!anchor) return;
    const spellId = anchor.dataset.spellId;
    const observer = new MutationObserver(() => {
      if (!anchor.isConnected || anchor.dataset.spellId !== spellId) setAnchor(null);
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-spell-id'] });
    return () => observer.disconnect();
  }, [anchor]);
  if (!anchor) return null;
  return (
    <AuraTip anchor={anchor} id={id}>
      <AuraSpellCard spellId={Number(anchor.dataset.spellId)} name={anchor.dataset.spellName ?? ''}>{anchor.dataset.spellContext}</AuraSpellCard>
    </AuraTip>
  );
}
