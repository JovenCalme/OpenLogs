import { type ReactNode, useId, useMemo, useState } from 'react';
import type { FightRow, PullSet } from '../api/types';
import { formatClock, formatDuration, formatInteger, formatPercent } from '../i18n/format';
import { t } from '../i18n/i18n';
import {
  type BossGroup,
  type PullView,
  bossHpLabel,
  type CombatPullView,
  PULL_CHIP,
  RUN_CHIP,
  type RunView,
  pullTime,
  pullViewTime,
  runChipLabel,
  runSubtitle,
  runTimeMs,
  combatPulls,
  groupPulls,
  groupRuns,
  spokenCombatName,
} from '../pulls/groupPulls';
import type { OpenView } from '../store';
import { BossTile } from './BossTile';
import { PullHp } from './PullFigures';
import { CombatName } from './CombatName';

interface Props {
  groups: BossGroup[];
  onOpen: (fightIndex: number) => void;
  onOpenSet: (set: PullSet) => void;
  /** The pull or set shown, marked in the list. */
  shown?: OpenView | null;
  onDiagnose?: (group: BossGroup) => void;
}

/** `aria-current` for the row of the pull or set shown. */
function shownMark(shown: OpenView | null | undefined, item: number | PullSet): { 'aria-current'?: 'true' } {
  const marked =
    typeof item === 'number'
      ? shown?.kind === 'fight' && shown.fightIndex === item
      : shown?.kind === 'set' && JSON.stringify(shown.set) === JSON.stringify(item);
  return marked ? { 'aria-current': 'true' } : {};
}

function bestLabel(group: BossGroup): string {
  if (group.killDurationMs !== null) return t('pulls.bestKill', { duration: formatDuration(group.killDurationMs) });
  if (group.bestWipePercent !== null) return t('pulls.bestWipe', { percent: formatPercent(group.bestWipePercent) });
  return t('pulls.noKill');
}

function PullPlayers({ count }: { count: number }) {
  return (
    <span className="text-soft pull-players">
      <span className="num pull-players-total">{formatInteger(count)}</span>
      <span className="pull-players-compact">{t('fight.players', { count })}</span>
    </span>
  );
}

function PullStart({ time }: { time: number }) {
  return (
    <span className="num text-muted pull-start">
      <span className="pull-start-caption">{t('pulls.column.startCompact')}{' '}</span>
      {formatClock(time)}
    </span>
  );
}

function pullDescription(pull: PullView): string {
  return [
    t(`status.${pull.status}`),
    pullViewTime(pull),
    `${t('pulls.column.bossHp')} ${bossHpLabel(pull)}`,
    t('fight.players', { count: pull.playerCount }),
    `${t('pulls.column.start')} ${formatClock(pull.startUnixMs)}`,
  ].join(' · ');
}

function Chevron({ open }: { open?: boolean }) {
  return (
    <svg className={open ? 'chevron pull-chevron chevron-open' : 'chevron pull-chevron'} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function SetIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M2 4h12M2 8h12M2 12h12" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

/** Column captions of a pull grid; each row names itself, so the captions are hidden from assistive tech. */
function PullColumns() {
  return (
    <div className="pull pull-columns" aria-hidden="true">
      <span className="cap">{t('pulls.column.pull')}</span>
      <span className="cap">{t('pulls.column.result')}</span>
      <span className="cap">{t('pulls.column.duration')}</span>
      <span className="cap">{t('pulls.column.bossHp')}</span>
      <span className="cap">{t('pulls.column.players')}</span>
      <span className="cap">{t('pulls.column.start')}</span>
      <span />
    </div>
  );
}

/** One boss card per boss and difficulty. */
export function PullList({ groups, onOpen, onOpenSet, onDiagnose, shown }: Props) {
  return (
    <>
      {groups.map((group) => {
        const subtitle = [
          group.difficulty,
          t('pulls.count', { count: group.pullCount }),
          group.killPull !== null ? t('pulls.killedOn', { n: group.killPull }) : null,
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <section key={group.key} className="panel boss" aria-label={group.name}>
            <div className="boss-head">
              <BossTile encounterId={group.encounterId} name={group.name} raid={group.raid?.kind} />
              <div className="boss-title">
                <h2 className="boss-name">{group.name}</h2>
                <div className="boss-sub">{subtitle}</div>
              </div>
              {group.sets.length > 0 && (
                <nav className="set-buttons" aria-label={t('pulls.sets', { boss: group.name })}>
                  {group.sets.map(({ set }) => {
                    const label = t(`pulls.set.${set.kind}`);
                    return (
                      <button
                        key={set.kind}
                        type="button"
                        className="set-button"
                        aria-label={t('pulls.openSet', { set: label, boss: group.name, count: set.fights.length })}
                        {...shownMark(shown, set)}
                        onClick={() => onOpenSet(set)}
                      >
                        <SetIcon />
                        <span>{label}</span>
                        <span className="num set-count">{formatInteger(set.fights.length)}</span>
                      </button>
                    );
                  })}
                </nav>
              )}
              <span className={group.killPull !== null ? 'chip kill' : 'chip wipe'}>{bestLabel(group)}</span>
              {onDiagnose && (
                <button type="button" className="btn boss-diagnose" aria-label={t('diagnosis.openFromList', { boss: group.name })} onClick={() => onDiagnose(group)}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="10" cy="10" r="8" />
                    <path d="m16 16 6 6M5 10h2.5l2-4 2 8 2-4H15" />
                  </svg>
                  {t('tabs.diagnosis')}
                </button>
              )}
            </div>
            <PullColumns />
            {group.pulls.map((pull) => (
              <button
                key={pull.index}
                type="button"
                className="pull"
                aria-label={t('pulls.open', { n: pull.n, boss: group.name })}
                {...shownMark(shown, pull.index)}
                aria-description={pullDescription(pull)}
                onClick={() => onOpen(pull.index)}
              >
                <span className="num text-muted">#{pull.n}</span>
                <span className={`chip ${PULL_CHIP[pull.status]}`}>{t(`status.${pull.status}`)}</span>
                <span className="num">{pullViewTime(pull)}</span>
                <PullHp pull={pull} />
                <PullPlayers count={pull.playerCount} />
                <PullStart time={pull.startUnixMs} />
                <Chevron />
              </button>
            ))}
          </section>
        );
      })}
    </>
  );
}

function combatPullLabel(pull: CombatPullView): string {
  return t('combat.open', {
    pull: spokenCombatName(pull.name, pull.moreEnemies),
    result: t(`status.${pull.status}`),
    duration: pullTime(pull.durationMs, pull.aborted),
    start: formatClock(pull.startUnixMs),
  });
}

/** The fights outside boss encounters and runs, in log order, in one panel. */
export function CombatPullList({ pulls, onOpen, shown, title = t('combat.title') }: { title?: string; pulls: CombatPullView[]; onOpen: (fightIndex: number) => void; shown?: OpenView | null }) {
  return (
    <section className="panel boss combat-pulls" aria-label={title}>
      <div className="pull pull-columns" aria-hidden="true">
        <span className="cap">{t('combat.column.enemies')}</span>
        <span className="cap">{t('combat.column.zone')}</span>
        <span className="cap">{t('pulls.column.result')}</span>
        <span className="cap">{t('pulls.column.duration')}</span>
        <span className="cap">{t('pulls.column.players')}</span>
        <span className="cap">{t('pulls.column.start')}</span>
        <span />
      </div>
      {pulls.map((pull) => (
        <button key={pull.index} type="button" className="pull" aria-label={combatPullLabel(pull)} {...shownMark(shown, pull.index)} onClick={() => onOpen(pull.index)}>
          <span className="combat-enemies">
            <CombatName name={pull.name} more={pull.moreEnemies} />
          </span>
          <span className="combat-zone">{pull.zone ?? '—'}</span>
          <span className={`chip ${PULL_CHIP[pull.status]}`}>{t(`status.${pull.status}`)}</span>
          <span className="num">{pullTime(pull.durationMs, pull.aborted)}</span>
          <PullPlayers count={pull.playerCount} />
          <PullStart time={pull.startUnixMs} />
          <Chevron />
        </button>
      ))}
    </section>
  );
}

/** Bosses killed of the dungeon's list as a bar and `3/3`; empty and `—` without dungeon data. A dungeon visit has no boss list: `2 bosses killed`. */
function RunProgress({ run }: { run: RunView }) {
  if (run.key === null) {
    return (
      <span className="hp">
        <span className="run-killed">{t('runs.bossesKilled', { count: run.killedBosses })}</span>
      </span>
    );
  }
  const bosses = run.key.bosses;
  const width = bosses !== null && bosses.total > 0 ? (bosses.killed / bosses.total) * 100 : 0;
  const fill = bosses === null ? 'fill-abort' : run.status === 'completed' ? 'fill-kill' : 'fill-wipe';
  return (
    <span className="hp">
      <span className="bar" style={{ flex: 1 }}>
        <span className={fill} style={{ width: `${width}%` }} />
      </span>
      <span className="num hp-value">
        {bosses === null ? '—' : t('runs.bossCount', { killed: formatInteger(bosses.killed), total: formatInteger(bosses.total) })}
      </span>
    </span>
  );
}

function TrashRow({ pull, onOpen, shown }: { pull: CombatPullView; onOpen: (fightIndex: number) => void; shown?: OpenView | null }) {
  return (
    <button type="button" className="pull pull-trash" aria-label={combatPullLabel(pull)} {...shownMark(shown, pull.index)} onClick={() => onOpen(pull.index)}>
      <span />
      <span className={`chip ${PULL_CHIP[pull.status]}`}>{t(`status.${pull.status}`)}</span>
      <span className="num text-muted">{pullTime(pull.durationMs, pull.aborted)}</span>
      <span className="combat-enemies">
        <CombatName name={pull.name} more={pull.moreEnemies} />
      </span>
      <PullPlayers count={pull.playerCount} />
      <PullStart time={pull.startUnixMs} />
      <Chevron />
    </button>
  );
}

/** A fold of pulls, open from the start when it holds the pull shown: its state, list id and toggle button props. */
function usePullFold(pulls: CombatPullView[], shown: OpenView | null | undefined) {
  const [open, setOpen] = useState(() => pulls.some((pull) => shown?.kind === 'fight' && shown.fightIndex === pull.index));
  const listId = useId();
  const toggle = { 'aria-expanded': open, 'aria-controls': open ? listId : undefined, onClick: () => setOpen(!open) };
  return { open, listId, toggle };
}

/** Two or more combat pulls between two boss pulls of a run, folded into one row that opens to list them. */
function TrashFold({ pulls, onOpen, shown }: { pulls: CombatPullView[]; onOpen: (fightIndex: number) => void; shown?: OpenView | null }) {
  const { open, listId, toggle } = usePullFold(pulls, shown);
  const count = t('runs.combatPulls', { count: pulls.length });
  const label = t(open ? 'runs.collapseCombatPulls' : 'runs.expandCombatPulls', { count });
  return (
    <>
      <button type="button" className="pull pull-trash pull-fold" aria-label={label} {...toggle}>
        <span />
        <span />
        <span />
        <span className="combat-enemies">
          <span className="combat-name">{label}</span>
        </span>
        <span />
        <PullStart time={pulls[0].startUnixMs} />
        <Chevron open={open} />
      </button>
      {open && (
        <div id={listId}>
          {pulls.map((pull) => (
            <TrashRow key={pull.index} pull={pull} onOpen={onOpen} shown={shown} />
          ))}
        </div>
      )}
    </>
  );
}

interface RunProps {
  runs: RunView[];
  onOpen: (fightIndex: number) => void;
  shown?: OpenView | null;
  onDiagnose?: (fightIndex: number) => void;
}

/** One card per run, with boss and combat pulls in log order. */
export function RunCards({ runs, onOpen, shown, onDiagnose }: RunProps) {
  return runs.map((run) => <RunCard key={run.index} run={run} onOpen={onOpen} shown={shown} onDiagnose={onDiagnose} />);
}

function RunCard({ run, onOpen, shown, onDiagnose }: Omit<RunProps, 'runs'> & { run: RunView }) {
  const [bossesOpen, setBossesOpen] = useState(true);
  const entriesId = useId();
  const level = run.badge;
  const canFoldBosses = run.key === null && run.entries.some((entry) => entry.kind === 'boss');
  const killed = t('runs.bossesKilled', { count: run.killedBosses });
  const reportLabel = t('runs.open', { dungeon: run.dungeon, level });
  const status = <span className={`chip ${RUN_CHIP[run.status]}`}>{t(`runs.status.${run.status}`)}</span>;
  const duration = <span className="num">{formatDuration(runTimeMs(run))}</span>;
  return (
    <section className="panel boss run-card" aria-label={t('runs.heading', { dungeon: run.dungeon, level })}>
      <div className="boss-head">
        <BossTile encounterId={0} name={run.dungeon} />
        <div className="boss-title">
          <div className="boss-name-row">
            <h2 className="boss-name">{run.dungeon}</h2>
            <span className="chip chip-key">{level}</span>
          </div>
          <div className="boss-sub">{runSubtitle(run)}</div>
        </div>
        {onDiagnose && run.key === null && (
          <button type="button" className="btn boss-diagnose" aria-label={t('diagnosis.openDungeon', { dungeon: run.dungeon })} onClick={() => onDiagnose(run.index)}>
            {t('tabs.dungeonDiagnosis')}
          </button>
        )}
        <span className={`chip ${RUN_CHIP[run.status]}`}>{runChipLabel(run)}</span>
      </div>
      <PullColumns />
      {canFoldBosses ? (
        <div className="pull run-summary">
          <button
            type="button"
            className="cap run-label run-report"
            aria-label={reportLabel}
            title={reportLabel}
            {...shownMark(shown, run.index)}
            onClick={() => onOpen(run.index)}
          >
            {t('runs.wholeRun')}
          </button>
          {status}
          {duration}
          <button
            type="button"
            className="run-boss-toggle"
            aria-expanded={bossesOpen}
            aria-controls={entriesId}
            onClick={() => setBossesOpen(!bossesOpen)}
          >
            {t(bossesOpen ? 'runs.collapseBossDetails' : 'runs.expandBossDetails', { count: killed })}
            <Chevron open={bossesOpen} />
          </button>
          <PullPlayers count={run.playerCount} />
          <PullStart time={run.startUnixMs} />
          <Chevron />
        </div>
      ) : (
        <button
          type="button"
          className="pull"
          aria-label={reportLabel}
          {...shownMark(shown, run.index)}
          onClick={() => onOpen(run.index)}
        >
          <span className="cap run-label">{t('runs.run')}</span>
          {status}
          {duration}
          <RunProgress run={run} />
          <PullPlayers count={run.playerCount} />
          <PullStart time={run.startUnixMs} />
          <Chevron />
        </button>
      )}
      <div id={entriesId}>
        {run.entries.map((entry) =>
          entry.kind === 'trash' ? (
            entry.pulls.length === 1 ? (
              <TrashRow key={entry.pulls[0].index} pull={entry.pulls[0]} onOpen={onOpen} shown={shown} />
            ) : (
              <TrashFold key={`trash-after-${entry.after}`} pulls={entry.pulls} onOpen={onOpen} shown={shown} />
            )
          ) : bossesOpen ? (
            <button
              key={entry.pull.index}
              type="button"
              className="pull"
              aria-label={t('runs.openPull', { boss: entry.pull.name, n: entry.pull.n })}
              {...shownMark(shown, entry.pull.index)}
              aria-description={pullDescription(entry.pull)}
              onClick={() => onOpen(entry.pull.index)}
            >
              <span className="num text-muted">#{entry.pull.n}</span>
              <span className={`chip ${PULL_CHIP[entry.pull.status]}`}>{t(`status.${entry.pull.status}`)}</span>
              <span className="num">{pullViewTime(entry.pull)}</span>
              <PullHp pull={entry.pull} name={entry.pull.name} encounterId={entry.pull.encounterId} />
              <PullPlayers count={entry.pull.playerCount} />
              <PullStart time={entry.pull.startUnixMs} />
              <Chevron />
            </button>
          ) : null,
        )}
      </div>
    </section>
  );
}

interface SectionsProps {
  fights: FightRow[];
  hideAborted: boolean;
  onOpen: (fightIndex: number) => void;
  onOpenSet: (set: PullSet) => void;
  shown?: OpenView | null;
  /** The combat pulls outside runs sit in one closed fold, open when the shown pull is one of them. */
  foldCombat?: boolean;
  /** Shown when the log has no pulls. */
  empty?: ReactNode;
}

/** Every pull of a log: runs, then raid bosses, then combat pulls, each section labelled once there are several. */
export function PullSections({ fights, hideAborted, onOpen, onOpenSet, shown = null, foldCombat = false, empty = null }: SectionsProps) {
  const groups = useMemo(() => groupPulls(fights, hideAborted), [fights, hideAborted]);
  const runs = useMemo(() => groupRuns(fights, hideAborted), [fights, hideAborted]);
  const combat = useMemo(() => combatPulls(fights, hideAborted), [fights, hideAborted]);
  const labelled = [runs, groups, combat].filter((section) => section.length > 0).length > 1;
  if (runs.length === 0 && groups.length === 0 && combat.length === 0) return empty;
  return (
    <>
      {labelled && runs.length > 0 && <h2 className="cap section-label">{t('runs.title')}</h2>}
      {runs.length > 0 && <RunCards runs={runs} onOpen={onOpen} shown={shown} />}
      {labelled && groups.length > 0 && <h2 className="cap section-label">{t('pulls.raidBosses')}</h2>}
      {groups.length > 0 && <PullList groups={groups} onOpen={onOpen} onOpenSet={onOpenSet} shown={shown} />}
      {combat.length > 0 &&
        (foldCombat ? (
          <CombatFold pulls={combat} onOpen={onOpen} shown={shown} />
        ) : (
          <>
            <h2 className="cap section-label">{t('combat.title')}</h2>
            <CombatPullList pulls={combat} onOpen={onOpen} />
          </>
        ))}
    </>
  );
}

export function CombatFold({ pulls, onOpen, shown = null, title = t('combat.title') }: { title?: string; pulls: CombatPullView[]; onOpen: (fightIndex: number) => void; shown?: OpenView | null }) {
  const { open, listId, toggle } = usePullFold(pulls, shown);
  return (
    <>
      <button type="button" className="combat-fold" aria-label={title + ' · ' + formatInteger(pulls.length)} {...toggle}>
        <Chevron open={open} />
        <span>{title}</span>
        <span className="num text-muted">{formatInteger(pulls.length)}</span>
      </button>
      {open && (
        <div id={listId}>
          <CombatPullList pulls={pulls} onOpen={onOpen} shown={shown} title={title} />
        </div>
      )}
    </>
  );
}
