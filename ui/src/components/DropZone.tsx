import { t } from '../i18n/i18n';
import type { Opening } from '../store';

interface Props {
  over: boolean;
  opening: Opening | null;
  compact?: boolean;
  onChoose: () => void;
}

export function DropZone({ over, opening, compact = false, onChoose }: Props) {
  const percent = opening?.totalBytes ? Math.min(100, Math.round((opening.bytesRead / opening.totalBytes) * 100)) : null;
  const className = over ? 'dropzone over' : 'dropzone';
  if (opening) {
    return (
      <div className={className} role="status">
        <span className="dropzone-title">{t('start.indexing', { file: opening.file })}</span>
        {percent !== null ? (
          <>
            <div className="dropzone-progress" role="progressbar" aria-label={t('start.progress')} aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${percent}%` }} />
            </div>
            <span className="dropzone-hint num" aria-hidden="true">{percent}%</span>
          </>
        ) : (
          <span className="dropzone-hint">{t('start.reading')}</span>
        )}
      </div>
    );
  }
  return (
    <button type="button" className={className} aria-label={t(compact ? 'start.dropTitle' : 'start.openLog')} onClick={onChoose}>
      <svg className="dropzone-icon" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M12 4v11M7 10l5 5 5-5M5 19h14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span className="dropzone-title">{t(compact || over ? 'start.dropTitle' : 'start.openLog')}</span>
      {!compact && <span className="dropzone-hint">{t('start.dropHint')}</span>}
    </button>
  );
}
