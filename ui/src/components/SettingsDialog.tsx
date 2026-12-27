import { type CSSProperties, type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import { APP_VERSION, IN_DESKTOP_APP, IS_WEBSITE, PRIVACY_NOTICE_URL, RELEASES_URL, SOURCE_URL, WCL_ENABLED } from '../build';
import type { GameDataManifest } from '../gameData';
import { formatBytes, formatLocalDate } from '../i18n/format';
import { type MessageKey, t } from '../i18n/i18n';
import { useApp } from '../store';
import { THEMES, type ThemeName } from '../theme';
import { effectiveScale, SCALE_AT_BASE, UI_SIZES } from '../uiScale';
import { type AvailableUpdate, fetchUpdate } from '../updateCheck';
import { useAutoScale } from '../hooks/useAutoScale';
import { LanguagePicker } from './chrome/LanguagePicker';
import { LogDirectorySettings } from './LogDirectorySettings';
import { WclSettings } from './wcl/WclSettings';

const TABLES: { key: keyof Omit<GameDataManifest, 'fetchedUnixMs' | 'build' | 'forever'>; name: MessageKey; entries: MessageKey }[] = [
  { key: 'spellIcons', name: 'settings.spellIcons', entries: 'settings.entries.spellIcons' },
  { key: 'channelSpells', name: 'settings.channelSpells', entries: 'settings.entries.spellIcons' },
  { key: 'dungeons', name: 'settings.dungeons', entries: 'settings.entries.dungeons' },
  { key: 'bossPortraits', name: 'settings.bossPortraits', entries: 'settings.entries.bossPortraits' },
  { key: 'mapArt', name: 'settings.mapArt', entries: 'settings.entries.mapArt' },
];

const percentOfBase = (scale: number) => Math.round((scale / SCALE_AT_BASE) * 100);

type UpdateCheckResult =
  | { state: 'idle' | 'checking' | 'current' | 'failed' }
  | { state: 'available'; update: AvailableUpdate };

function UpdateSettings() {
  const updateCheck = useApp((s) => s.updateCheck);
  const setUpdateCheck = useApp((s) => s.setUpdateCheck);
  const [result, setResult] = useState<UpdateCheckResult>({ state: 'idle' });
  const [openError, setOpenError] = useState(false);
  const checking = useRef(false);

  async function checkNow() {
    if (checking.current) return;
    checking.current = true;
    setOpenError(false);
    setResult({ state: 'checking' });
    try {
      const update = await fetchUpdate(APP_VERSION);
      setResult(update ? { state: 'available', update } : { state: 'current' });
    } catch {
      setResult({ state: 'failed' });
    } finally {
      checking.current = false;
    }
  }

  async function openRelease(url: string) {
    setOpenError(false);
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(url);
    } catch {
      setOpenError(true);
    }
  }

  let status = '';
  switch (result.state) {
    case 'checking': status = t('settings.updateChecking'); break;
    case 'current': status = t('settings.updateCurrent'); break;
    case 'failed': status = t('settings.updateFailed'); break;
    case 'available': status = t('settings.updateAvailable', { version: result.update.version, current: APP_VERSION }); break;
    case 'idle': break;
  }
  const update = result.state === 'available' ? result.update : undefined;
  const downloadUrl = update?.downloadUrl;
  const incremental = update?.incremental;

  return (
    <>
      <h3 className="cap settings-label">{t('settings.updates')}</h3>
      <p className="settings-note">{t('settings.version', { version: APP_VERSION })}</p>
      <label className="options-row settings-toggle">
        <input type="checkbox" checked={updateCheck} onChange={() => setUpdateCheck(!updateCheck)} />
        <span>
          {t('settings.updateCheck')}
          <span className="options-hint">{t('settings.updateCheckHint')}</span>
        </span>
      </label>
      <div className="settings-update-actions">
        <button type="button" className="btn" disabled={result.state === 'checking'} onClick={() => void checkNow()}>
          {t('settings.updateCheckNow')}
        </button>
        {incremental && (
          <button type="button" className="btn btn-accent" onClick={() => void openRelease(incremental.url)}>
            {t('settings.updateDownloadIncremental', { size: formatBytes(incremental.size) })}
          </button>
        )}
        {downloadUrl && (
          <button type="button" className={incremental ? 'btn' : 'btn btn-accent'} onClick={() => void openRelease(downloadUrl)}>
            {t(incremental ? 'settings.updateDownloadFull' : 'settings.updateDownload')}
          </button>
        )}
        {(update || result.state === 'failed') && (
          <button type="button" className="btn" onClick={() => void openRelease(update?.url ?? `${RELEASES_URL}latest`)}>
            {t('update.viewRelease')}
          </button>
        )}
      </div>
      <div className="settings-note" role="status">
        {status}
        {incremental && <p>{t('settings.updateIncrementalHint')}</p>}
        {openError && <p>{t('settings.updateOpenFailed')}</p>}
      </div>
    </>
  );
}

/** The theme, the UI size, the shipped game data, the update check and what stays on the device. */
export function SettingsDialog() {
  const closeSettings = useApp((s) => s.closeSettings);
  const theme = useApp((s) => s.theme);
  const setTheme = useApp((s) => s.setTheme);
  const gameData = useApp((s) => s.gameData);
  const loading = useApp((s) => s.gameDataLoading);
  const uiSize = useApp((s) => s.uiSize);
  const setUiSize = useApp((s) => s.setUiSize);
  const auto = useAutoScale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const sliderId = useId();

  // Focus moves into the dialog and back to where it came from (the Settings button).
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    if (typeof dialog?.showModal === 'function') dialog.showModal();
    else dialog?.setAttribute('open', '');
    closeRef.current?.focus();
    return () => {
      if (typeof dialog?.close === 'function' && dialog.open) dialog.close();
      previous?.focus();
    };
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== 'Tab') return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), a[href]'));
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey ? event.target === first : event.target === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  return (
      <dialog
        ref={dialogRef}
        className="panel settings ui-scaled"
        // Zoomed by the automatic factor only: the user's size would move the slider away from the pointer while dragging.
        style={{ '--ui-scale': auto } as CSSProperties}
        aria-labelledby="settings-title"
        onKeyDown={onKeyDown}
        onCancel={(event) => {
          event.preventDefault();
          closeSettings();
        }}
        onMouseDown={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeSettings();
        }}
      >
        <div className="panel-head">
          <h2 id="settings-title" className="h2">
            {t('settings.title')}
          </h2>
          <button ref={closeRef} type="button" className="btn" onClick={closeSettings}>
            {t('settings.close')}
          </button>
        </div>
        <div className="settings-body">
          <h3 className="cap settings-label">{t('settings.language')}</h3>
          <LanguagePicker />
          <LogDirectorySettings />
          {WCL_ENABLED && <WclSettings />}
          <h3 className="cap settings-label">{t('theme.title')}</h3>
          <div className="theme-picker">
            <span className="theme-preview" aria-hidden="true" />
            <select aria-label={t('theme.theme')} value={theme} onChange={(event) => setTheme(event.currentTarget.value as ThemeName)}>
              {THEMES.map((name) => <option key={name} value={name}>{t(`theme.${name}`)}</option>)}
            </select>
          </div>
          <h3 className="cap settings-label">{t('uiSize.title')}</h3>
          <p className="settings-note">
            {t('uiSize.readout', { auto: percentOfBase(auto), now: percentOfBase(effectiveScale(auto, uiSize)) })}
          </p>
          <div className="ui-size">
            <label htmlFor={sliderId} className="ui-size-label">
              {t('uiSize.adjust')}
            </label>
            <input
              id={sliderId}
              type="range"
              min={UI_SIZES[0]}
              max={UI_SIZES[UI_SIZES.length - 1]}
              step={5}
              value={uiSize}
              aria-valuetext={`${uiSize}%`}
              onChange={(event) => setUiSize(Number(event.target.value))}
            />
            <span className="ui-size-value">{uiSize}%</span>
            <button type="button" className="btn" disabled={uiSize === 100} onClick={() => setUiSize(100)}>
              {t('uiSize.reset')}
            </button>
          </div>
          <h3 className="cap settings-label">{t('settings.gameData')}</h3>
          {gameData === null ? (
            <p className="settings-note">{loading ? t('settings.loading') : t('settings.statusUnavailable')}</p>
          ) : (
            <>
              <ul className="settings-tables">
                {TABLES.map((table) => {
                  const count = gameData[table.key];
                  return (
                    count !== undefined && (
                      <li key={table.key}>
                        <span>{t(table.name)}</span>
                        <span className="settings-status">{t(table.entries, { count })}</span>
                      </li>
                    )
                  );
                })}
              </ul>
              <p className="settings-note settings-source">{t('settings.source', { date: formatLocalDate(gameData.fetchedUnixMs) })}</p>
            </>
          )}
          {IN_DESKTOP_APP && <UpdateSettings />}
          <h3 className="cap settings-label">{t('settings.privacy')}</h3>
          <div className="settings-notes">
            <p className="settings-note">{t('settings.privacyLocal')}</p>
            {IS_WEBSITE ? (
              <>
                <p className="settings-note">{t('settings.privacyWebsite')}</p>
                {PRIVACY_NOTICE_URL && (
                  <a className="settings-note settings-link" href={PRIVACY_NOTICE_URL} target="_blank">
                    {t('settings.privacyNotice')}
                  </a>
                )}
              </>
            ) : (
              <>
                <p className="settings-note">{t('settings.privacyImages')}</p>
                {IN_DESKTOP_APP && <p className="settings-note">{t('settings.privacyUpdates')}</p>}
                <p className="settings-note">{t('settings.privacyDelete')}</p>
              </>
            )}
          </div>
          <h3 className="cap settings-label">{t('settings.license')}</h3>
          <div className="settings-notes">
            <p className="settings-note">{t('settings.licenseText')}</p>
            {IS_WEBSITE ? (
              <a className="settings-note settings-link" href={SOURCE_URL} target="_blank">
                {t('settings.sourceCode')}
              </a>
            ) : (
              // The desktop app opens release pages only, so the address is shown to copy.
              <p className="settings-note">{t('settings.sourceCodeAt', { address: SOURCE_URL.replace(/^https:\/\//, '') })}</p>
            )}
          </div>
        </div>
      </dialog>
  );
}
