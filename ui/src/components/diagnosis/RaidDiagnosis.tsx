import { useMemo, useState } from 'react';
import type { DeathEntry, FightRow, Outcome, QuickOverview } from '../../api/types';
import { formatAmount, formatDuration, formatEventTimeMs, formatEventTimeTenths, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { PULL_CHIP, isDungeonContext, pullStatus } from '../../pulls/groupPulls';
import { useApp } from '../../store';
import type { SetRow } from '../overview/setOverviewModel';
import { hitName, reportSpellName, rosterIndex } from '../reports/reportData';
import { PlayerName } from '../reports/PlayerName';
import { BossTile } from '../BossTile';
import { MemberReviewList } from '../raidSummary/LogSummary';
import { memberReviews } from '../raidSummary/memberReviews';
import { BossSummaryExport, useSetReview } from '../raidSummary/BossSummaryExport';
import { RaidAssetsPanel } from './RaidAssetsPanel';
import { RaidPerformancePanel, type RaidPerformanceSummary } from './RaidPerformancePanel';
import { WipeDamageEvidence } from './WipeDamageEvidence';
import { TargetPriorityPanel, focusDelay, type TargetFocusSummary } from './TargetPriorityPanel';
import { RaidBuffPanel } from './RaidBuffPanel';
import { RaidBurstsPanel } from './RaidBurstsPanel';
import { PreparationPanel, usePreparation } from '../overview/PreparationPanel';
import { RaidOpeningPanel } from './RaidOpeningPanel';
import { MemberEvidencePanel } from './MemberEvidencePanel';
import { diagnoseWipe, summarizeWipes, WIPE_EARLIER_WINDOW_MS, WIPE_WAVE_WINDOW_MS } from './wipe';

type Props = { overview: QuickOverview } & ({ fight: FightRow; rows?: never } | { rows: SetRow[]; fight?: never });
const MAX_EVIDENCE_ROWS = 5;

function killingBlow(death: DeathEntry, overview: QuickOverview): string {
  return death.killingBlow
    ? hitName(death.killingBlow, (id) => reportSpellName(overview.spells, id))
    : t('diagnosis.noKillingBlow');
}

function clueName(overview: QuickOverview, clue: { spellId: number; env: boolean }) {
  return hitName({ spellId: clue.spellId, environmental: clue.env }, id => reportSpellName(overview.spells, id));
}

export function RaidDiagnosis({ overview, fight, rows }: Props) {
  const openDeathRecap = useApp((s) => s.openDeathRecap);
  const openFight = useApp((s) => s.openFight);
  const openReplayAt = useApp((s) => s.openReplayAt);
  const setTab = useApp((s) => s.setTab);
  const setDeathCutoff = useApp((s) => s.setDeathCutoff);
  const overviewCutoff = useApp((s) => s.overviewCutoff);
  const log = useApp((s) => s.log);
  const [review, setReview] = useState<RaidPerformanceSummary | null>(null);
  const [focus, setFocus] = useState<TargetFocusSummary | null>(null);
  const dungeon = fight && log?.dataGame === 'forever' && isDungeonContext(fight, log.fights);
  const dungeonRun = dungeon && fight.run ? fight.run : null;
  const parentRun = dungeon && log ? log.fights.find((row) => row.index === fight.runIndex)?.run : null;
  const dungeonBosses = dungeonRun && fight && log
    ? log.fights.filter((row) => row.runIndex === fight.index && row.encounterId > 0)
    : [];
  const assetFight = fight ?? log?.fights.find((row) => row.index === rows?.[0]?.pull.fightIndex);
  const exportRows = assetFight && assetFight.encounterId > 0 && !assetFight.run
    ? (fight ? [fight] : (log?.fights ?? []).filter(row => row.encounterId === assetFight.encounterId && rows?.some(({ pull }) => pull.fightIndex === row.index)))
    : [];
  const buffIndices = exportRows.filter(row => row.runIndex === null).map(row => row.index).join();
  const assetEncounters = assetFight?.run && log
    ? log.fights.filter((row) => row.runIndex === assetFight.index && row.encounterId > 0)
    : assetFight ? [assetFight] : [];
  const raid = assetFight?.raid;
  const deaths = useMemo(() => [...overview.deaths].sort((a, b) => a.t - b.t), [overview.deaths]);
  const players = useMemo(() => rosterIndex(overview.players), [overview.players]);
  const first = deaths[0];
  const status = fight && pullStatus(fight);
  const diagnosis = useMemo(() => fight && diagnoseWipe({
    outcome: status === 'aborted' ? 'incomplete' : fight.outcome,
    durationMs: overview.timeline.durationMs,
    rosterSize: overview.kpis.players || fight.playerCount,
    deaths: overview.timeline.cutoffMs === null ? deaths : undefined,
  }), [fight, status, overview.timeline.durationMs, overview.timeline.cutoffMs, overview.kpis.players, deaths]);
  const wave = diagnosis?.wave ?? null;
  const attempts = rows?.map(row => {
    const { pull, view } = row;
    const outcome: Outcome = view.status === 'aborted' ? 'incomplete' : view.status;
    const input = {
      outcome,
      durationMs: pull.pullDurationMs,
      rosterSize: pull.kpis.players,
      deaths: pull.cutoffMs === null ? pull.deathSignals : undefined,
    };
    return { ...row, input, evidence: diagnoseWipe(input) };
  });
  const recurrent = attempts && summarizeWipes(attempts.map(({ input }) => input));
  const kills = rows?.filter(({ view }) => view.status === 'kill').length ?? 0;
  const wipes = rows?.filter(({ view }) => view.status === 'wipe') ?? [];
  const bestWipe = wipes.reduce<number | null>((best, { view }) => {
    const hp = view.bossHpPercent;
    return hp !== null && (best === null || hp < best) ? hp : best;
  }, null);
  const title = dungeonRun
    ? t('diagnosis.dungeonTitle')
    : rows
    ? t('diagnosis.setTitle', { count: rows.length })
    : t(status === 'kill' ? 'diagnosis.killed' : status === 'wipe' && first ? 'diagnosis.wiped' : status === 'aborted' ? 'diagnosis.aborted' : status === 'ended' || status === 'wipe' ? 'diagnosis.ended' : 'diagnosis.incomplete');
  const lead = dungeonRun
    ? t('diagnosis.dungeonLead', { count: dungeonBosses.length, kills: dungeonRun.killedBosses, wipes: dungeonBosses.filter((row) => row.outcome === 'wipe').length })
    : rows
    ? t('diagnosis.setLead', { kills, wipes: wipes.length, other: rows.length - kills - wipes.length })
    : status === 'kill' ? t('diagnosis.killResult', { time: formatEventTimeTenths(fight.durationMs), count: deaths.length })
    : wave ? t('diagnosis.waveLead', { time: formatEventTimeTenths(wave.startMs), count: wave.casualties, total: overview.kpis.players || fight.playerCount })
    : first ? t('diagnosis.deathLead', { player: first.playerName, time: formatEventTimeTenths(first.t) }) : t('diagnosis.clean');
  const available = first?.context.filter((entry) => entry.item === 'defensive' && (entry.state === 'available' || entry.state === 'never_used')) ?? [];
  const shownDeaths = wave?.deaths ?? deaths;
  const cut = overview.timeline.cutoffMs !== null || rows?.some(({ pull }) => pull.cutoffMs !== null);
  const reviewIndices = rows && !cut && exportRows.length === rows.length ? exportRows.map(row => row.index).join() : '';
  const setReports = useSetReview(log?.id, reviewIndices);
  const recurring = recurrent?.waveBlows[0];
  const mainBlow = wave?.killingBlows[0];
  const preparation = usePreparation(overview);
  const findings = [];
  if (preparation && !fight?.run) findings.push({
    title: t('prep.diagnosis'), body: t('prep.finding', preparation.summary),
    href: '#prep-title', link: t('prep.details'),
  });
  if (recurring && recurrent) findings.push({
    title: t('diagnosis.summaryMechanic'),
    body: `${clueName(overview, recurring)} · ${t('diagnosis.waveRepeat', { count: recurring.pulls, total: recurrent.withWaveCount, deaths: recurring.casualties })}`,
    href: '#diagnosis-blows-title', link: t('diagnosis.summaryAttempts'),
  });
  if (wave) findings.push({
    title: t('diagnosis.summaryMechanic'),
    body: `${formatEventTimeTenths(wave.startMs)} · ${t('diagnosis.waveCount', { count: wave.casualties })}${mainBlow ? ` · ${clueName(overview, mainBlow)} × ${mainBlow.count}` : ''}`,
    href: '#diagnosis-order-title', link: t('diagnosis.wipeWave'),
  });
  if (first && !wave) findings.push({
    title: t('diagnosis.firstDeath'), body: `${formatEventTimeTenths(first.t)} · ${killingBlow(first, overview)}`,
    href: '#diagnosis-first-title', link: t('diagnosis.summaryDeaths'),
  });
  if (!rows && review && (review.comparable || review.damage > 0 || review.healing > 0)) findings.push({
    title: t('diagnosis.performance'),
    body: review.damage + review.healing > 0
      ? t('diagnosis.summaryPerformance', { damage: review.damage, healing: review.healing, end: formatEventTimeTenths(review.end) })
      : t('diagnosis.summaryNoOutliers', { end: formatEventTimeTenths(review.end) }),
    href: '#diagnosis-performance-title', link: t('diagnosis.summaryMembers'),
  });
  if (!rows && focus) findings.push({
    title: t('diagnosis.switchAnalysis'),
    body: `${focus.name} · ${t('diagnosis.summaryFocus', { time: formatEventTimeMs(focus.baseline), seen: focus.measured, total: focus.total })}${focus.medianDamageDelay == null ? '' : ` · ${t('diagnosis.focusMedian', { time: focusDelay(focus.medianDamageDelay) })}`}`,
    href: '#diagnosis-target', link: t('diagnosis.summaryTargets'),
  });
  const deathRows = (items: DeathEntry[]) => <ol className="diagnosis-list">
    {items.slice(0, MAX_EVIDENCE_ROWS).map((death, index) => <li key={`${death.player}-${death.t}-${index}`}>
      <button type="button" className="diagnosis-row" onClick={() => void openDeathRecap(death.player, death.t)}>
        <span>{players.has(death.player) ? <PlayerName player={players.get(death.player)} size={18} showRole /> : <strong>{death.playerName}</strong>}
          <span className="diagnosis-row-secondary">{killingBlow(death, overview)}</span></span>
        <span className="num">{formatEventTimeTenths(death.t)}</span>
      </button>
    </li>)}
  </ol>;

  return (
    <section className="raid-diagnosis" aria-labelledby="diagnosis-title">
      <header className="panel diagnosis-summary">
        <div>
          <h2 id="diagnosis-title">{title}</h2>
          <p>{lead}</p>
        </div>
        {rows ? (
          bestWipe !== null && <SummaryValue label={t('diagnosis.bestWipe')} value={formatPercent(bestWipe)} />
        ) : !dungeonRun && (
          <SummaryValue label={t('diagnosis.bossHp')} value={fight.bossHpPercent !== null ? formatPercent(fight.bossHpPercent) : t('diagnosis.noHp')} />
        )}
        {log && exportRows.length > 0 && <BossSummaryExport key={`${log.id}:${exportRows.map(row => row.index).join(',')}`} log={log} rows={exportRows} prepared={setReports} />}
      </header>
      {!cut && !dungeonRun && <section className="panel panel-pad diagnosis-findings" aria-labelledby="diagnosis-findings-title">
        <h3 id="diagnosis-findings-title" className="h2">{t('diagnosis.summaryTitle')}</h3>
        {findings.length > 0 ? <ul>{findings.map(item => <li key={item.href}>
          <strong>{item.title}</strong><p>{item.body}</p><a href={item.href}>{item.link}</a>
        </li>)}</ul> : <p className="muted">{t(rows ? 'diagnosis.summaryNoWave' : 'diagnosis.summaryNoDeaths')}</p>}
        {reviewIndices && (setReports === null ? <p className="muted">{t('diagnosis.performanceUnavailable')}</p> :
          <MemberReviewList pending={!setReports} reviews={setReports ? memberReviews(setReports.performance, exportRows[0].name) : []} />)}
      </section>}
      {!cut && buffIndices && log && (log.dataGame === 'forever' || log.dataGame === 'retail') &&
        <RaidBuffPanel key={`${log.id}:${buffIndices}`} logId={log.id} indices={buffIndices} game={log.dataGame} />}
      {preparation && !fight?.run && <PreparationPanel key={fight?.index ?? rows?.map(row => row.pull.fightIndex).join()}
        report={preparation} attempts={rows} diagnosis />}
      {cut && <aside className="panel panel-pad diagnosis-cutoff">
        <span>{t('diagnosis.cutOffEvidence')}</span>
        <button type="button" className="btn" onClick={() => void setDeathCutoff(null)}>{t('diagnosis.restoreFull')}</button>
      </aside>}
      {dungeonRun && <DungeonBosses bosses={dungeonBosses} onOpen={(index) => void openFight(index, 'diagnosis')} />}
      {(attempts || first) && <div className="diagnosis-grid">
        {attempts ? (
          <>
            <section className="panel panel-pad" aria-labelledby="diagnosis-attempts-title">
              <h3 id="diagnosis-attempts-title" className="h2">{t('diagnosis.attempts')}</h3>
              <p className="muted">{t('diagnosis.attemptLink')}</p>
              <ol className="diagnosis-list">
                {attempts.map(({ pull, view, evidence }) => (
                  <li key={pull.fightIndex}>
                    <button type="button" className="diagnosis-row diagnosis-attempt" onClick={() => void openFight(pull.fightIndex, 'diagnosis')}>
                      <span><strong>{t('diagnosis.openPull', { n: view.n })}</strong>{' '}
                        <span className={`chip ${PULL_CHIP[view.status]}`}>{t(`status.${view.status}`)}</span>
                        <span className="diagnosis-row-secondary">{pull.kpis.firstDeathMs === null ? t('diagnosis.noDeathsInPull') : t('diagnosis.firstAt', { time: formatEventTimeTenths(pull.kpis.firstDeathMs) })}</span>
                      </span>
                      {evidence.wave && <span className="diagnosis-attempt-wave">
                        <strong className="num">{formatEventTimeTenths(evidence.wave.startMs)}–{formatEventTimeTenths(evidence.wave.endMs)}</strong>
                        <span className="diagnosis-row-secondary">{t('diagnosis.waveCount', { count: evidence.wave.casualties })}{evidence.wave.killingBlows[0] && <> · {clueName(overview, evidence.wave.killingBlows[0])}</>}</span>
                      </span>}
                    </button>
                  </li>
                ))}
              </ol>
            </section>
            <section className="panel panel-pad" aria-labelledby="diagnosis-blows-title">
              <h3 id="diagnosis-blows-title" className="h2">{t('diagnosis.wavePatterns')}</h3>
              {recurrent && recurrent.wipeCount > 0 && <p className="muted">{t('diagnosis.waveCoverage', { waves: recurrent.withWaveCount, recorded: recurrent.withDeathDataCount, total: recurrent.wipeCount })}</p>}
              {recurrent && recurrent.waveBlows.length > 0 ? (
                <ol className="diagnosis-list">
                  {recurrent.waveBlows.slice(0, MAX_EVIDENCE_ROWS).map(clue => <li key={`${clue.spellId}:${clue.env}`} className="diagnosis-fact">
                    <strong>{clueName(overview, clue)}</strong>
                    <span className="num">{t('diagnosis.waveRepeat', { count: clue.pulls, total: recurrent.withWaveCount, deaths: clue.casualties })}</span>
                  </li>)}
                </ol>
              ) : <p className="muted">{t(recurrent?.wipeCount ? 'diagnosis.noWaveEvidence' : 'diagnosis.noWipes')}</p>}
              {recurrent && recurrent.earlierClues.length > 0 && <details className="diagnosis-method">
                <summary>{t('diagnosis.earlierEvidence', { seconds: WIPE_EARLIER_WINDOW_MS / 1000 })}</summary>
                <p className="muted">{t('diagnosis.earlierNote')}</p>
                <ul className="diagnosis-list">{recurrent.earlierClues.slice(0, MAX_EVIDENCE_ROWS).map(clue => <li className="diagnosis-fact" key={`${clue.spellId}:${clue.env}`}>
                  <span>{clueName(overview, clue)}</span><span>{t('diagnosis.earlierRepeat', { count: clue.pulls })}</span>
                </li>)}</ul>
              </details>}
              {recurrent && recurrent.withWaveCount > 0 && <p className="diagnosis-note muted">{t('diagnosis.waveMethod', { seconds: WIPE_WAVE_WINDOW_MS / 1000 })}</p>}
            </section>
          </>
        ) : (
          <>
            <section className="panel panel-pad" aria-labelledby="diagnosis-order-title">
              <h3 id="diagnosis-order-title" className="h2">{t(wave ? 'diagnosis.wipeWave' : 'diagnosis.deathOrder')}</h3>
              {wave && <>
                <p className="diagnosis-blow"><strong className="num">{formatEventTimeTenths(wave.startMs)}–{formatEventTimeTenths(wave.endMs)}</strong>
                  <span className="muted">{t('diagnosis.waveCount', { count: wave.casualties })}</span></p>
                {wave.killingBlows.length > 0 && <p className="diagnosis-note">{wave.killingBlows.slice(0, 3).map(clue => `${clueName(overview, clue)} × ${clue.count}`).join(' · ')}</p>}
                <p className="diagnosis-note muted">{t('diagnosis.waveMethod', { seconds: WIPE_WAVE_WINDOW_MS / 1000 })}</p>
                <div className="diagnosis-actions">
                  {log?.advancedLogging && <button type="button" className="btn" onClick={() => openReplayAt(wave.startMs)}>{t('diagnosis.replayWave')}</button>}
                  <button type="button" className="btn" onClick={() => void openDeathRecap(wave.deaths[0].player, wave.startMs)}>{t('diagnosis.openWaveRecap')}</button>
                </div>
              </>}
              {shownDeaths.length > 0 ? deathRows(shownDeaths) : <p className="muted">{t('diagnosis.noDeathsInPull')}</p>}
              {shownDeaths.length > MAX_EVIDENCE_ROWS && <p className="muted">{t('diagnosis.moreDeaths', { count: MAX_EVIDENCE_ROWS })}</p>}
              {!wave && !cut && status === 'wipe' && <p className="diagnosis-note muted">{t('diagnosis.noWaveEvidence')}</p>}
            </section>
            <section className="panel panel-pad" aria-labelledby="diagnosis-first-title">
              <h3 id="diagnosis-first-title" className="h2">{t('diagnosis.firstDeath')}</h3>
              {first ? (
                <>
                  <p className="diagnosis-note">{players.has(first.player) ? <PlayerName player={players.get(first.player)} size={18} showRole /> : <strong>{first.playerName}</strong>} <span className="num">{formatEventTimeTenths(first.t)}</span></p>
                  <p className="diagnosis-blow"><strong>{killingBlow(first, overview)}</strong>{first.killingBlow?.sourceName && <span className="muted">{first.killingBlow.sourceName}</span>}</p>
                  <p className="cap">{t('diagnosis.beforeDeath')}</p>
                  <dl className="diagnosis-totals">
                    <div><dt>{t('diagnosis.damageReceived')}</dt><dd>{formatAmount(first.damageTaken5s)}</dd></div>
                    <div><dt>{t('diagnosis.healingReceived')}</dt><dd>{formatAmount(first.healingTaken5s)}</dd></div>
                  </dl>
                  {available.length > 0 && <p className="muted">{t('diagnosis.defensives')} · {[...new Set(available.map(({ spellId }) => reportSpellName(overview.spells, spellId)))].join('、')}</p>}
                  <button type="button" className="btn btn-accent" onClick={() => void openDeathRecap(first.player, first.t)}>{t('diagnosis.recap')}</button>
                  {diagnosis && diagnosis.earlierDeaths.length > 0 && <details className="diagnosis-method">
                    <summary>{t('diagnosis.earlierEvidence', { seconds: WIPE_EARLIER_WINDOW_MS / 1000 })}</summary>
                    {deathRows(diagnosis.earlierDeaths)}
                  </details>}
                </>
              ) : <p className="muted">{t('diagnosis.noDeathsInPull')}</p>}
            </section>
          </>
        )}
      </div>}
      {(first || status === 'wipe') && fight && log && !dungeonRun && !cut && <WipeDamageEvidence key={`${log.id}:${fight.index}:${wave?.startMs ?? first?.t ?? 'whole'}`} logId={log.id} fightIndex={fight.index}
        durationMs={overview.timeline.durationMs} wave={wave} deaths={deaths} />}
      {fight && log && !dungeonRun && !cut && <RaidPerformancePanel key={`${log.id}:${fight.index}`} logId={log.id} fightIndex={fight.index}
        overview={overview} waveStart={wave?.startMs ?? null} onReview={setReview} />}
      {fight && log && !dungeonRun && !cut && status !== 'aborted' && <>
        <TargetPriorityPanel logId={log.id} fightIndex={fight.index} bossName={fight.name} phases={overview.timeline.phases} players={overview.players} onFocus={setFocus} />
        <RaidOpeningPanel overview={overview} />
        <RaidBurstsPanel key={`${log.id}:${fight.index}`} logId={log.id} fightIndex={fight.index} />
        <MemberEvidencePanel key={`${log.id}:${fight.index}`} logId={log.id} fightIndex={fight.index} overview={overview} />
      </>}
      {(raid || dungeon || assetEncounters.some(({ encounterId }) => encounterId > 0)
        || Boolean(overview.encounterSpellSources?.length) || Boolean(overview.bossSpellIds?.length)) && <RaidAssetsPanel
        key={fight?.index ?? rows?.[0]?.pull.fightIndex}
        game={log?.game?.kind ?? log?.dataGame ?? 'retail'}
        raid={raid?.kind}
        run={dungeonRun ?? parentRun}
        encounters={assetEncounters}
        overview={overview}
        onOpenScene={assetFight && log?.advancedLogging ? () => {
          if (fight) void setTab('replay');
          else void openFight(assetFight.index, 'replay');
        } : undefined}
      />}
      <footer className="panel panel-pad diagnosis-followup">
        <div>
          <h3 className="h2">{t('diagnosis.nextActions')}</h3>
          <p className="muted">{t('diagnosis.evidenceNote')}</p>
          <p className="muted">{t(overviewCutoff === null ? 'diagnosis.fullPull' : 'diagnosis.cutReview')}</p>
        </div>
        <div className="diagnosis-actions">
          <button type="button" className="btn" onClick={() => void setTab('deaths', 'tab')}>{t('diagnosis.allDeaths')}</button>
          <button type="button" className="btn" onClick={() => void setTab('interrupts', 'tab')}>{t('diagnosis.interrupts')}</button>
          <button type="button" className="btn" onClick={() => void setTab('overview', 'tab')}>{t('diagnosis.overview')}</button>
        </div>
      </footer>
    </section>
  );
}

function DungeonBosses({ bosses, onOpen }: { bosses: FightRow[]; onOpen: (index: number) => void }) {
  return (
    <section className="panel panel-pad" aria-labelledby="diagnosis-dungeon-bosses">
      <h3 className="h2" id="diagnosis-dungeon-bosses">{t('diagnosis.dungeonBosses')}</h3>
      {bosses.length === 0 ? <p className="muted">{t('diagnosis.dungeonNoBosses')}</p> : (
        <ol className="diagnosis-list">
          {bosses.map((boss) => {
            const status = pullStatus(boss);
            return (
              <li key={boss.index}>
                <button type="button" className="diagnosis-row" onClick={() => onOpen(boss.index)}>
                  <span className="diagnosis-boss"><BossTile encounterId={boss.encounterId} name={boss.name} /><strong>{boss.name}</strong></span>
                  <span className={`chip ${PULL_CHIP[status]}`}>{t(`status.${status}`)}</span>
                  <span className="num">{formatDuration(boss.durationMs)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function SummaryValue({ label, value }: { label: string; value: string }) {
  return <div className="diagnosis-value"><span className="cap">{label}</span><strong>{value}</strong></div>;
}
