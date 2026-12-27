import { useEffect, useSyncExternalStore } from 'react';
import { LiveNotice } from './components/chrome/LiveNotice';
import { UpdateNotice } from './components/chrome/UpdateNotice';
import { FightView } from './components/FightView';
import { SettingsDialog } from './components/SettingsDialog';
import { StartPage } from './components/StartPage';
import { useAutoScale } from './hooks/useAutoScale';
import { useLogDrop } from './hooks/useLogDrop';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { useZoomGestures } from './hooks/useZoomGestures';
import { locale, subscribeLocale, t } from './i18n/i18n';
import { useApp } from './store';
import { applyTheme, followSystemScheme } from './theme';
import { applyUiScale, effectiveScale } from './uiScale';

export function App() {
  const language = useSyncExternalStore(subscribeLocale, () => locale);
  const refreshRecent = useApp((s) => s.refreshRecent);
  const loadLogDirectories = useApp((s) => s.loadLogDirectories);
  const openLog = useApp((s) => s.openLog);
  const error = useApp((s) => s.error);
  const dismissError = useApp((s) => s.dismissError);
  const view = useApp((s) => s.view);
  const settingsOpen = useApp((s) => s.settingsOpen);
  const dragOver = useLogDrop(openLog);
  const theme = useApp((s) => s.theme);
  const themeMode = useApp((s) => s.themeMode);
  const uiSize = useApp((s) => s.uiSize);
  const auto = useAutoScale();
  useZoomGestures();
  useUpdateCheck();

  useEffect(() => {
    void refreshRecent();
    void loadLogDirectories();
    const dropLogsDeletedMeanwhile = () => void refreshRecent();
    window.addEventListener('focus', dropLogsDeletedMeanwhile);
    return () => window.removeEventListener('focus', dropLogsDeletedMeanwhile);
  }, [refreshRecent, loadLogDirectories]);

  useEffect(() => {
    applyTheme(theme, themeMode);
    if (themeMode !== 'system') return;
    return followSystemScheme(() => applyTheme(theme, themeMode));
  }, [theme, themeMode]);

  useEffect(() => {
    applyUiScale(effectiveScale(auto, uiSize));
  }, [auto, uiSize]);

  return (
    <>
      {error && (
        <div role="alert" className="error-banner ui-scaled">
          <span>{error}</span>
          <button type="button" className="btn" onClick={dismissError}>
            {t('error.dismiss')}
          </button>
        </div>
      )}
      {view.kind === 'start' ? <StartPage dragOver={dragOver} /> : <FightView key={language} />}
      <LiveNotice />
      <UpdateNotice />
      {settingsOpen && <SettingsDialog />}
    </>
  );
}
