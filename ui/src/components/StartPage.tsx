import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusRequest } from '../hooks/useFocusRequest';
import { type ChosenLog, chooseLog as pickLog } from '../api/logSource';
import { api, type IndexMode } from '../api/client';
import { canInstallEasylog, canUseNativeEasylog, EASYLOG_ARCHIVE, EASYLOG_URL, installEasylog, saveEasylog } from '../api/easylog';
import { canChooseLogDirectory, LOG_DIRECTORY_GAMES, scanLogDirectory } from '../api/logDirectories';
import type { Game, LogView, RecentLog } from '../api/types';
import { readWclRecent, rememberWcl, saveWclRecent, wclId, type WclRef, type WclReport } from '../api/wcl';
import { WCL_ENABLED } from '../build';
import { FOREVER_RAID_ROSTERS } from '../foreverRaidRoster';
import { formatBytes, formatDateTime, formatList } from '../i18n/format';
import { locale, t } from '../i18n/i18n';
import { type BossGroup, type ForeverRaidGroup, combatPulls, groupForeverRaids, groupPulls, groupRuns } from '../pulls/groupPulls';
import { logStartMs } from '../pulls/logStart';
import { useApp } from '../store';
import { AppWordmark } from './AppLogo';
import { EditionCredit } from './chrome/EditionCredit';
import { QQGroupLink } from './chrome/QQGroupLink';
import { ThemeSwitch } from './chrome/ThemeSwitch';
import { DropZone } from './DropZone';
import { gameName, LogGameBadge } from './LogGameBadge';
import { CombatPullList, PullList, RunCards } from './PullList';
import { RecentLogs } from './RecentLogs';
import { LogSummary } from './raidSummary/LogSummary';
import { WclPanel } from './wcl/WclPanel';
import { copy } from './wcl/wclText';

function logWarning(message: string, game: Game | null): string {
  if (game && message.endsWith(' logs are not fully supported yet; some reports may be incomplete.')) {
    return t('log.warningGame', { game: gameName(game) });
  }
  if (message === 'Advanced combat logging is disabled; HP, resources and positions are unavailable.') return t('log.warningAdvanced');
  if (message === 'This file does not look like a WoW combat log.') return t('log.warningNotLog');
  const unsupported = /^Combat log version (\d+) is not supported \(expected (\d+)\); some events may be missing\.$/.exec(message);
  if (unsupported) return t('log.warningVersion', { actual: unsupported[1], expected: unsupported[2] });
  const changed = /^Combat log version changes from (\d+) to (\d+) within the file\.$/.exec(message);
  if (changed) return t('log.warningMixedVersions', { first: changed[1], last: changed[2] });
  return message;
}

const SKIPPED_EVENTS_SHOWN = 3;

function skippedEvents(byEvent: Record<string, number>): string | null {
  const top = Object.entries(byEvent)
    .sort(([, a], [, b]) => b - a)
    .slice(0, SKIPPED_EVENTS_SHOWN)
    .map(([event, count]) => t('log.skippedEvent', { event, count }));
  return top.length > 0 ? t('log.skippedMostly', { events: formatList(top) }) : null;
}

export function StartPage({ dragOver }: { dragOver: boolean }) {
  const recent = useApp((s) => s.recent);
  const log = useApp((s) => s.log);
  const opening = useApp((s) => s.opening);
  const openLog = useApp((s) => s.openLog);
  const openRecent = useApp((s) => s.openRecent);
  const removeRecent = useApp((s) => s.removeRecent);
  const showError = useApp((s) => s.showError);
  const openSettings = useApp((s) => s.openSettings);
  const [online, setOnline] = useState<{ initial: WclRef | null; key: number } | null>(null);
  const [onlineId, setOnlineId] = useState<string | null>(null);
  const [onlineRecent, setOnlineRecent] = useState(() => WCL_ENABLED ? readWclRecent() : []);
  const listed = useMemo<RecentLog[]>(() => {
    if (!WCL_ENABLED || !onlineRecent.length) return recent;
    return [...recent, ...onlineRecent.map(({ ref, title, zone, startedAt, fights, addedAt }) => ({
      id: wclId(ref), fileName: title, zone, startUnixMs: startedAt, pullCount: fights,
      sizeBytes: 0, openedAtUnixMs: addedAt, exists: true, online: ref,
    }))].sort((a, b) => b.openedAtUnixMs - a.openedAtUnixMs);
  }, [recent, onlineRecent]);

  useEffect(() => {
    if (WCL_ENABLED) saveWclRecent(onlineRecent);
  }, [onlineRecent]);

  // Chromium reports cancellation and inaccessible folders in the same way.
  const [pickedNothing, setPickedNothing] = useState(false);
  useEffect(() => {
    if (opening) {
      setPickedNothing(false);
      setOnline(null);
    }
  }, [opening]);
  const showFolderNotice = pickedNothing && !opening;

  function openOnline(initial: WclRef | null) {
    if (!WCL_ENABLED) return;
    setPickedNothing(false);
    setOnlineId(initial ? wclId(initial) : null);
    setOnline((previous) => ({ initial, key: (previous?.key ?? 0) + 1 }));
  }

  function openedOnline(ref: WclRef, report: WclReport) {
    setOnlineId(wclId(ref));
    setOnlineRecent((entries) => rememberWcl(entries, ref, report));
  }

  function openRecentEntry(entry: RecentLog, mode?: IndexMode) {
    if (entry.online) openOnline(entry.online);
    else {
      setOnline(null);
      void openRecent(entry, mode);
    }
  }

  function removeRecentEntry(entry: RecentLog) {
    if (entry.online) {
      setOnlineRecent((entries) => entries.filter(({ ref }) => wclId(ref) !== entry.id));
      if (entry.id === onlineId) setOnline(null);
    } else void removeRecent(entry);
  }

  async function chooseLog() {
    let chosen: ChosenLog | null;
    try {
      chosen = await pickLog();
    } catch (err) {
      showError(t('error.dialogFailed', { reason: String(err) }));
      return;
    }
    setPickedNothing(chosen === null);
    if (chosen) {
      setOnline(null);
      await openLog(chosen);
    }
  }

  return (
    <div className="ui-scaled start-page">
      <header className="topbar brand-island">
        <div className="brand-row">
          <AppWordmark size={32} />
          <EditionCredit />
        </div>
        <div className="topbar-actions">
          <ThemeSwitch />
          <button type="button" className="btn" onClick={() => void openSettings()}>
            {t('settings.open')}
          </button>
          {(log || online) && (
            <button type="button" className="btn btn-accent" onClick={() => void chooseLog()} disabled={opening !== null}>
              {WCL_ENABLED ? copy('Open local log…', '打开本地日志…') : t('start.openLog')}
            </button>
          )}
          {WCL_ENABLED && <button type="button" className="btn" disabled={opening !== null}
            onClick={() => online ? setOnline(null) : openOnline(null)}>
            {online ? copy('Close WCL view', '关闭线上战报') : copy('Open WCL report…', '打开线上战报…')}
          </button>}
        </div>
      </header>
      <div className={log || online || listed.length ? 'layout start-layout' : 'layout start-layout start-layout-empty'}>
        <main className="content">
          {showFolderNotice && <FolderNotice onDismiss={() => setPickedNothing(false)} />}
          {WCL_ENABLED && online ? (
            <WclPanel key={online.key} initial={online.initial} onSettings={() => void openSettings()} onOpened={openedOnline} />
          ) : log ? (
            <LogPulls log={log} game={log.game ?? recent.find((entry) => entry.id === log.id)?.game ?? null} />
          ) : (
            <section className="panel import-welcome" aria-labelledby="import-title">
              <h1 id="import-title">{t('start.emptyTitle')}</h1>
              <p>{t('start.empty')}</p>
              <DropZone over={dragOver} opening={opening} onChoose={() => void chooseLog()} />
              <EasylogDownload />
              {listed.length === 0 && <RefreshLogsButton />}
              <details className="import-guide">
                <summary>{t('start.logHelp')}</summary>
                <p>{t('start.easylogInstall')}</p>
                <p>{t('start.logHelpText')}</p>
              </details>
            </section>
          )}
        </main>
        {(log || online || listed.length > 0) && (
          <aside className="sidebar">
            {(log || online) && <DropZone over={dragOver} opening={opening} compact onChoose={() => void chooseLog()} />}
            {log && <EasylogDownload />}
            <RefreshLogsButton />
            <RecentLogs recent={listed} selectedId={online ? onlineId : log?.id ?? null} opening={opening !== null}
              onOpen={openRecentEntry} onRemove={removeRecentEntry} />
          </aside>
        )}
      </div>
      <QQGroupLink />
    </div>
  );
}

function EasylogDownload() {
  const supported = canInstallEasylog();
  const native = canUseNativeEasylog();
  const [action, setAction] = useState<'install' | 'save' | null>(null);
  const [notice, setNotice] = useState('');

  async function install() {
    setAction('install');
    setNotice('');
    try {
      const result = await installEasylog();
      if (result === null) setNotice(t('start.easylogInstallCancelled'));
      if (result?.kind === 'newer') setNotice(t('start.easylogNewer', { version: result.version }));
      if (result?.kind === 'updated') {
        setNotice(result.written === 0 ? t('start.easylogNoChanges')
          : t('start.easylogInstalled', { count: result.written, unchanged: result.unchanged }));
      }
    } catch (error) {
      setNotice(t('start.easylogInstallFailed', { reason: error instanceof Error ? error.message : String(error) }));
    } finally {
      setAction(null);
    }
  }

  async function save() {
    setAction('save');
    setNotice('');
    try {
      const saved = await saveEasylog();
      setNotice(t(saved ? 'start.easylogSaved' : 'start.easylogSaveCancelled'));
    } catch (error) {
      setNotice(t('start.easylogSaveFailed', { reason: error instanceof Error ? error.message : String(error) }));
    } finally {
      setAction(null);
    }
  }

  return (
    <div className="easylog-download">
      <div className="easylog-download-copy">
        <strong>{t('start.easylogTitle')}</strong>
        <p>{t('start.easylogText')}</p>
        {supported && <p>{t('start.easylogFolder')}</p>}
      </div>
      <div className="easylog-download-actions">
        {supported && <button type="button" className="btn btn-accent" onClick={() => void install()} disabled={action !== null}>
          {t(action === 'install' ? 'start.easylogInstalling' : 'start.easylogInstallButton')}
        </button>}
        {native ? (
          <button type="button" className="btn" onClick={() => void save()} disabled={action !== null}>
            {t(action === 'save' ? 'start.easylogSaving' : 'start.easylogSaveZip')}
          </button>
        ) : (
          <a className="btn" href={EASYLOG_URL} download={EASYLOG_ARCHIVE}>
            {t(supported ? 'start.easylogDownloadZip' : 'start.easylogDownload')}
          </a>
        )}
      </div>
      {notice && <p className="easylog-download-notice" role="status">{notice}</p>}
    </div>
  );
}

function RefreshLogsButton() {
  const directories = useApp((s) => s.logDirectories);
  const opening = useApp((s) => s.opening);
  const refreshRecent = useApp((s) => s.refreshRecent);
  const openSettings = useApp((s) => s.openSettings);
  const showError = useApp((s) => s.showError);
  const [scanning, setScanning] = useState(false);
  if (!canChooseLogDirectory()) return null;

  const configured = LOG_DIRECTORY_GAMES.flatMap((game) => directories[game] ?? []);
  if (!configured.length) return <button className="btn configure-log-directories" type="button" onClick={() => void openSettings()}>{t('logDirectories.configure')}</button>;

  async function refresh() {
    setScanning(true);
    try {
      const scans = await Promise.allSettled(configured.map(scanLogDirectory));
      const files = scans.flatMap((scan) => scan.status === 'fulfilled' ? scan.value : []);
      if (files.length > 0) {
        await api.addDirectoryLogs(files);
        await refreshRecent();
      }
      const failures = scans.flatMap((scan, i) => scan.status === 'rejected'
        ? [`${gameName({ kind: configured[i].game })} · ${String(scan.reason)}`] : []);
      if (failures.length) showError(t('logDirectories.failed', { reason: failures.join(' / ') }));
      else if (files.length === 0) showError(t('logDirectories.empty'));
    } catch (err) {
      showError(t('logDirectories.failed', { reason: String(err) }));
    } finally {
      setScanning(false);
    }
  }

  return <button className="btn refresh-log-directories" type="button" disabled={scanning || opening !== null} onClick={() => void refresh()}>
    {t(scanning ? 'logDirectories.scanning' : 'logDirectories.refresh')}
  </button>;
}

function LogPulls({ log, game }: { log: LogView; game: Game | null }) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  useFocusRequest('start', () => titleRef.current);
  const hideAborted = useApp((s) => s.hideAborted);
  const setHideAborted = useApp((s) => s.setHideAborted);
  const openFight = useApp((s) => s.openFight);
  const openSet = useApp((s) => s.openSet);
  const groups = useMemo(() => groupPulls(log.fights, hideAborted), [log.fights, hideAborted]);
  const runs = useMemo(() => groupRuns(log.fights, hideAborted), [log.fights, hideAborted]);
  const combat = useMemo(() => combatPulls(log.fights, hideAborted), [log.fights, hideAborted]);
  const raids = useMemo(() => groupForeverRaids(groups, combat), [groups, combat]);
  const otherBosses = groups.filter((group) => !group.raid);
  const otherCombat = combat.filter((pull) => !pull.raid);
  const start = logStartMs(log.fileName, log.startUnixMs);
  const labelled = [runs, raids, otherBosses, otherCombat].filter((section) => section.length > 0).length > 1;
  const open = (index: number) => void openFight(index);
  const diagnose = (group: BossGroup) => {
    const combined = group.sets.find(({ set }) => set.kind === 'all')?.set;
    if (combined) return void openSet(combined, 'diagnosis');
    const pull = group.pulls.findLast(({ status }) => status === 'kill' || status === 'wipe' || status === 'ended') ?? group.pulls[0];
    if (pull) void openFight(pull.index, 'diagnosis');
  };

  return (
    <>
      <div className="log-head">
        <div className="log-id">
          {(log.zone || start !== null) && <div className="cap log-heading-meta">
            {log.zone && <span className="log-chip log-chip-zone">{log.zone}</span>}
            {start !== null && <span className="log-chip log-chip-date">{formatDateTime(start)}</span>}
          </div>}
          <h1 ref={titleRef} tabIndex={-1} className="num log-title">{log.fileName}</h1>
          <div className="log-meta">
            <LogGameBadge game={game} />
            <span className="log-chip log-chip-version">{t('log.version', { version: log.logVersion ?? t('log.unknown') })}</span>
            <span className={`log-chip ${log.advancedLogging ? 'log-advanced-on' : 'log-advanced-off'}`}>
              {t('log.advanced', { status: t(log.advancedLogging ? 'log.on' : 'log.off') })}
            </span>
            <span className="log-chip log-chip-build">{t('log.build', { build: log.build ?? t('log.unknown') })}</span>
            <span className="log-chip log-size">{formatBytes(log.sizeBytes)}</span>
          </div>
          {log.warnings.map((warning) => (
            <p key={warning} className="warning">
              {logWarning(warning, log.game)}
            </p>
          ))}
          {log.brokenLines > 0 && (
            <p className="warning">{[t('log.skippedLines', { count: log.brokenLines }), skippedEvents(log.brokenByEvent)].filter(Boolean).join(' ')}</p>
          )}
        </div>
      </div>
      <LogSummary key={log.id} log={log} />
      <div className="log-fights-head" id="log-fight-list">
        <h2 className="h2">{t('raidSummary.fights')}</h2>
        <label className="toggle">
          <input type="checkbox" checked={hideAborted} onChange={(event) => setHideAborted(event.target.checked)} />
          {t('pulls.hideAborted')}
        </label>
      </div>
      {labelled && runs.length > 0 && <h2 className="cap section-label">{t('runs.title')}</h2>}
      {runs.length > 0 && <RunCards runs={runs} onOpen={open} onDiagnose={log.dataGame === 'forever' ? (index) => void openFight(index, 'diagnosis') : undefined} />}
      {raids.map(({ raid, bosses, combat: raidCombat, killed, extraKilled }) => (
        <section key={raid.kind} className="forever-raid" aria-label={t(`raid.${raid.kind}`)}>
          <div className="raid-heading">
            <h2>{t(`raid.${raid.kind}`)}</h2>
            <span>{t('raid.progress', { size: raid.groupSize, killed, total: raid.encounterCount })}</span>
            {extraKilled > 0 && <span>{t('raid.extraKills', { count: extraKilled })}</span>}
          </div>
          <RaidRoster raid={raid} bosses={bosses} />
          <PullList groups={bosses} onOpen={open} onOpenSet={(set) => void openSet(set)} onDiagnose={diagnose} />
          {raidCombat.length > 0 && (
            <>
              <h3 className="cap section-label">{t('combat.title')}</h3>
              <CombatPullList pulls={raidCombat} onOpen={open} />
            </>
          )}
        </section>
      ))}
      {labelled && otherBosses.length > 0 && <h2 className="cap section-label">{t('pulls.raidBosses')}</h2>}
      {otherBosses.length > 0 && <PullList groups={otherBosses} onOpen={open} onOpenSet={(set) => void openSet(set)} onDiagnose={diagnose} />}
      {otherCombat.length > 0 && (
        <>
          <h2 className="cap section-label">{t('combat.title')}</h2>
          <CombatPullList pulls={otherCombat} onOpen={open} />
        </>
      )}
      {runs.length === 0 && groups.length === 0 && combat.length === 0 && (
        hideAborted && log.fights.length > 0 ? (
          <EmptyState title={t('pulls.hiddenTitle')}>
            <button type="button" className="btn" onClick={() => setHideAborted(false)}>{t('pulls.showHidden')}</button>
          </EmptyState>
        ) : (
          <EmptyState title={t('pulls.noneTitle')}><p>{t('pulls.none')}</p></EmptyState>
        )
      )}
    </>
  );
}

function RaidRoster({ raid, bosses }: Pick<ForeverRaidGroup, 'raid' | 'bosses'>) {
  return (
    <details className="panel raid-roster">
      <summary>{t('raid.roster')}</summary>
      <ul>
        {FOREVER_RAID_ROSTERS[raid.kind].map(({ id, zh, en, extra }) => {
          const pulls = bosses.filter(({ encounterId }) => encounterId === id);
          const killed = pulls.some(({ killPull }) => killPull !== null);
          return (
            <li key={id}>
              <span>{locale === 'zh-CN' ? zh : en}{extra && <small>{t('raid.extraBoss')}</small>}</span>
              <span className={killed ? 'raid-roster-kill' : 'muted'}>
                {t(killed ? 'status.kill' : pulls.length ? 'raid.attempted' : 'raid.unrecorded')}
              </span>
            </li>
          );
        })}
      </ul>
    </details>
  );
}

function FolderNotice({ onDismiss }: { onDismiss: () => void }) {
  return (
    <section className="panel panel-pad folder-notice" role="status" aria-label={t('start.folderNoticeTitle')}>
      <div className="cap">{t('start.folderNoticeTitle')}</div>
      <h2 className="folder-notice-headline">{t('start.folderNoticeHeadline')}</h2>
      <p>{t('start.folderNoticeText')}</p>
      <button type="button" className="btn" onClick={onDismiss}>
        {t('error.dismiss')}
      </button>
    </section>
  );
}

function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel panel-pad empty-state" aria-label={title}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}
