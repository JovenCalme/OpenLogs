import { type KeyboardEvent, useId, useRef, useState } from 'react';
import type { FightRow } from '../../api/types';
import { useDismiss } from '../../hooks/useDismiss';
import { t } from '../../i18n/i18n';
import { comparablePulls } from '../../pulls/groupPulls';
import { useApp } from '../../store';
import { pullOptionLabel } from './compareData';

/**
 * "Compare with…": a button listing the other pulls of this boss and difficulty. A list of
 * buttons, not a `<select>`: WebView2 fires `change` on arrow keys, which would open a
 * comparison while a keyboard user is still choosing.
 */
export function CompareMenu({ row }: { row: FightRow }) {
  const log = useApp((s) => s.log);
  const openComparison = useApp((s) => s.openComparison);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  useDismiss(root, open, {
    onDismiss: () => setOpen(false),
    onEscape: () => {
      setOpen(false);
      toggleRef.current?.focus();
    },
  });
  const pulls = comparablePulls(log?.fights ?? [], row);
  if (pulls.length === 0) return null;

  function moveFocus(event: KeyboardEvent<HTMLUListElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...event.currentTarget.querySelectorAll('button')];
    const index = buttons.findIndex((button) => button === event.target);
    if (index < 0) return;
    event.preventDefault();
    const step = event.key === 'ArrowDown' ? 1 : -1;
    buttons[(index + step + buttons.length) % buttons.length].focus();
  }

  return (
    <div ref={root} className="compare-menu">
      <button
        ref={toggleRef}
        type="button"
        className="pill"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen(!open)}
      >
        {t('compare.open')}
      </button>
      {open && (
        <ul id={listId} className="compare-list" aria-label={t('compare.choose')} onKeyDown={moveFocus}>
          {pulls.map((pull, index) => (
            <li key={pull.index}>
              <button
                type="button"
                className="compare-option"
                autoFocus={index === 0}
                onClick={() => {
                  setOpen(false);
                  void openComparison(pull.index);
                }}
              >
                {pullOptionLabel(pull)}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
