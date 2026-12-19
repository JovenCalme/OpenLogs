import { type ReactNode, useId, useLayoutEffect, useRef, useState } from 'react';
import { t } from '../../i18n/i18n';

/** Dense tables stay intact and advertise horizontal scroll only when it is needed. */
export function ReportScroll({ label, children }: { label: string; children: ReactNode }) {
  const scroll = useRef<HTMLDivElement>(null);
  const hintId = useId();
  const [overflowing, setOverflowing] = useState(false);

  useLayoutEffect(() => {
    const box = scroll.current;
    if (!box) return;
    const measure = () => setOverflowing(box.scrollWidth > box.clientWidth + 1);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    if (box.firstElementChild) observer.observe(box.firstElementChild);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      {overflowing && <p className="report-scroll-hint" id={hintId}>{t('report.scrollMore')}</p>}
      <div
        ref={scroll}
        className="scroll-x report-scroll"
        role={overflowing ? 'region' : undefined}
        aria-label={overflowing ? label : undefined}
        aria-describedby={overflowing ? hintId : undefined}
        tabIndex={overflowing ? 0 : undefined}
      >
        {children}
      </div>
    </>
  );
}
