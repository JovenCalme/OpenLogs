import { type CSSProperties, type MouseEvent, useLayoutEffect, useRef, useState } from 'react';
import type { IndexMode } from '../api/client';
import type { RecentLog } from '../api/types';
import { sites } from '../api/wcl';
import { WCL_ENABLED } from '../build';
import { cssZoom } from '../cssZoom';
import { useDismiss } from '../hooks/useDismiss';
import { formatBytes, formatDateTime } from '../i18n/format';
import { t } from '../i18n/i18n';
import { zoneLabel } from '../pulls/raidSections';
import { logStartMs } from '../pulls/logStart';
import { LogGameBadge } from './LogGameBadge';
import { copy } from './wcl/wclText';

interface Props {
  recent: RecentLog[];
  selectedId: string | null;
  opening: boolean;
  onOpen: (entry: RecentLog, mode?: IndexMode) => void;
  onRemove: (entry: RecentLog) => void;
}

interface MenuAt {
  id: string;
  x: number;
  y: number;
}

export function RecentLogs({ recent, selectedId, opening, onOpen, onRemove }: Props) {
  const [menu, setMenu] = useState<MenuAt | null>(null);
  const openMenu = (event: MouseEvent<HTMLLIElement>, log: RecentLog) => {
    event.preventDefault();
    const row = event.currentTarget;
    const box = row.getBoundingClientRect();
    const zoom = cssZoom(row);
    const y = Math.min(Math.max(event.clientY, box.top), box.bottom);
    setMenu({ id: log.id, x: (event.clientX - box.left) / zoom, y: (y - box.top) / zoom });
  };

  return (
    <section className="recent" aria-labelledby="recent-title">
      <h2 id="recent-title" className="cap section-label">
        {t(recent.some((log) => log.pullCount === null) ? 'start.availableLogs' : 'start.recentLogs')}
      </h2>
      {recent.length === 0 ? (
        <p className="recent-empty">{t('start.noRecent')}</p>
      ) : (
        <ul className="recent-list">
          {recent.map((log) => {
            const start = log.online ? log.startUnixMs : logStartMs(log.fileName, log.startUnixMs);
            const removeLabel = t('start.removeRecent', { file: log.fileName });
            const canReparse = log.exists && !log.online && log.pullCount !== null;
            const current = log.id === selectedId;
            return (
              <li key={log.id} className="recent-item" onContextMenu={(event) => openMenu(event, log)}>
                <button
                  type="button"
                  className={current ? 'logbtn on' : 'logbtn'}
                  aria-current={current ? 'true' : undefined}
                  aria-disabled={log.exists ? undefined : true}
                  onClick={() => {
                    if (log.exists) onOpen(log);
                  }}
                >
                  <span className="recent-log-copy">
                    <span className="recent-file" title={log.fileName}>{log.fileName}</span>
                    {(WCL_ENABLED || log.zone || log.game || current) && <span className="recent-log-detail">
                      {WCL_ENABLED && (log.online
                        ? <span className="recent-log-source" title={sites[log.online.site]}>WCL</span>
                        : <span className="recent-log-source">{copy('Local', '本地')}</span>)}
                      {log.game && <LogGameBadge game={log.game} />}
                      {log.zone && <span className="recent-zone" title={log.zone}>{zoneLabel(log.zone)}</span>}
                      {current && <span className="recent-current">{t('start.currentLog')}</span>}
                    </span>}
                    {start !== null && <span className="recent-date">{formatDateTime(start)}</span>}
                    <span className={canReparse ? 'recent-meta with-reparse' : 'recent-meta'}>
                      {!log.online && <>
                        <span className="log-size">{formatBytes(log.sizeBytes)}</span>
                        <span aria-hidden="true">·</span>
                      </>}
                      <span className="recent-pull-count">{log.pullCount === null ? t('start.unparsedLog') : t('pulls.count', { count: log.pullCount })}</span>
                    </span>
                    {!log.exists && !current && <span className="recent-missing">{t('start.chooseAgain')}</span>}
                  </span>
                </button>
                {canReparse && (
                  <button type="button" className="recent-reparse" disabled={opening}
                    aria-label={t('start.reparseRecent', { file: log.fileName })} title={t('start.reparseHint')}
                    onClick={() => onOpen(log, 'rebuild')}>
                    {t('start.reparse')}
                  </button>
                )}
                <button type="button" className="dd-clear recent-remove" aria-label={removeLabel} title={removeLabel} onClick={() => onRemove(log)}>
                  ×
                </button>
                {menu?.id === log.id && (
                  <RecentMenu
                    key={`${menu.x},${menu.y}`}
                    log={log}
                    x={menu.x}
                    y={menu.y}
                    onRemove={() => {
                      setMenu(null);
                      onRemove(log);
                    }}
                    onClose={() => setMenu(null)}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

interface MenuProps {
  log: RecentLog;
  x: number;
  y: number;
  onRemove: () => void;
  onClose: () => void;
}

function RecentMenu({ log, x, y, onRemove, onClose }: MenuProps) {
  const root = useRef<HTMLDivElement>(null);
  useDismiss(root, true, {
    onDismiss: onClose,
    onEscape: () => {
      const row = root.current?.closest('li')?.querySelector<HTMLButtonElement>('.logbtn');
      onClose();
      row?.focus();
    },
  });
  const [above, setAbove] = useState(false);
  useLayoutEffect(() => {
    const menu = root.current;
    if (!menu) return;
    const listBottom = menu.closest('.recent-list')?.getBoundingClientRect().bottom ?? window.innerHeight;
    if (menu.getBoundingClientRect().bottom > Math.min(listBottom, window.innerHeight)) setAbove(true);
  }, []);
  const keepOpenHere = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
  };
  return (
    <div ref={root} className={above ? 'recent-menu recent-menu-above' : 'recent-menu'} role="menu" onContextMenu={keepOpenHere} aria-label={t('start.recentMenu', { file: log.fileName })} style={{ '--menu-x': `${x}px`, top: y } as CSSProperties}>
      <button type="button" role="menuitem" className="recent-menu-item" autoFocus onClick={onRemove}>
        {t('start.removeFromList')}
      </button>
    </div>
  );
}
