import { useState } from 'react';
import { canChooseLogDirectory, chooseLogDirectory, clearLogDirectory, LOG_DIRECTORY_GAMES } from '../api/logDirectories';
import type { LogDirectoryGame } from '../api/types';
import { t } from '../i18n/i18n';
import { useApp } from '../store';
import { gameName, LogGameBadge } from './LogGameBadge';

export function LogDirectorySettings() {
  const directories = useApp((s) => s.logDirectories);
  const setDirectory = useApp((s) => s.setLogDirectory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changeDirectory(game: LogDirectoryGame, clear = false) {
    setError(null);
    setBusy(true);
    try {
      if (clear) {
        await clearLogDirectory(game, directories[game]);
        setDirectory(game, undefined);
      } else {
        const setting = await chooseLogDirectory(game, directories[game]);
        if (setting) setDirectory(game, setting);
      }
    } catch (err) {
      setError(t('logDirectories.failed', { reason: String(err) }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h3 className="cap settings-label">{t('logDirectories.title')}</h3>
      {canChooseLogDirectory() ? (
        <>
          <p className="settings-note">{t('logDirectories.hint')}</p>
          <ul className="settings-log-directories">
            {LOG_DIRECTORY_GAMES.map((kind) => {
              const game = { kind };
              const name = gameName(game);
              const folder = directories[kind]?.handle.name;
              return (
                <li key={kind}>
                  <LogGameBadge game={game} />
                  <span className="settings-log-folder" title={folder}>{folder ?? t('logDirectories.unset')}</span>
                  <button className="btn" type="button" disabled={busy} aria-label={t('logDirectories.chooseFor', { game: name })} onClick={() => void changeDirectory(kind)}>
                    {t('logDirectories.choose')}
                  </button>
                  {folder && <button className="btn" type="button" disabled={busy} aria-label={t('logDirectories.clearFor', { game: name })} onClick={() => void changeDirectory(kind, true)}>
                    {t('logDirectories.clear')}
                  </button>}
                </li>
              );
            })}
          </ul>
          {error && <p className="warning" role="alert">{error}</p>}
        </>
      ) : <p className="settings-note">{t('logDirectories.unavailable')}</p>}
    </>
  );
}
