import { localizedBossRows, zoneLabel } from '../../pulls/raidSections';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { FightRow, LogView, RaidLogOverview, RaidLogPull } from '../../api/types';
import { APP_VERSION } from '../../build';
import { EDITION_AUTHOR } from '../../edition';
import { formatAmount, formatDateTime, formatDuration, formatEventTimeTenths, formatPercent, formatSecondsExact } from '../../i18n/format';
import { locale, t } from '../../i18n/i18n';
import { difficultyName, pullStatus } from '../../pulls/groupPulls';
import { useApp } from '../../store';
import { diagnoseWipe, summarizeWipes, type WipeInput } from '../diagnosis/wipe';
import { ROLE_ORDER, roleTitle } from '../overview/players';
import { heartPath } from '../reports/rolePaths';
import { PlayerName, PlayerRoleIcon } from '../reports/PlayerName';
import { hitName, reportSpellName } from '../reports/reportData';
import { exportRaidSummaryPng, RaidSummaryPngSizeError, type RaidSummaryPng, type RaidSummaryPngRow } from './exportPng';

const cache = new WeakMap<LogView, RaidLogOverview>();
const MAX_KEY_PULLS = 3;
const RANKING_SIZE = 4;
const BURST_DEATH_WINDOW_MS = 3_000;

function amountPerSecond(amount: number | undefined, durationMs: number) {
  return amount === undefined || durationMs <= 0 ? '—' : formatAmount(amount * 1000 / durationMs);
}

function keyPulls<T extends { row: FightRow }>(eligible: T[]): T[] {
  const firstByBoss = new Map<number, T>();
  for (const item of eligible) if (!firstByBoss.has(item.row.encounterId)) firstByBoss.set(item.row.encounterId, item);
  const distinct = [...firstByBoss.values()];
  return [...distinct, ...eligible.filter(item => !distinct.includes(item))].slice(0, MAX_KEY_PULLS);
}

function overviewContent(rows: FightRow[], report: RaidLogOverview) {
  const names = (id: number) => reportSpellName(report.spells, id);
  const pulls = new Map(report.pulls.map(pull => [pull.fightIndex, pull]));
  const analyzed = rows.flatMap(row => {
    const pull = pulls.get(row.index);
    if (!pull) return [];
    const status = pullStatus(row);
    const input: WipeInput = { outcome: status === 'aborted' ? 'incomplete' : status,
      durationMs: pull.durationMs, rosterSize: pull.playerCount, deaths: pull.deaths };
    return [{ row, pull, input, wave: diagnoseWipe(input).wave }];
  });
  const kills = rows.filter(row => row.outcome === 'kill');
  const wipes = analyzed.filter(({ input, pull }) => input.outcome === 'wipe' && pull.deathCount > 0);
  const candidates = [...wipes].sort((a, b) => (b.wave?.casualties ?? 0) - (a.wave?.casualties ?? 0)
    || b.pull.deathCount - a.pull.deathCount || a.row.startUnixMs - b.row.startUnixMs);
  const reviewPulls = candidates.length > 0 ? keyPulls(candidates)
    : analyzed.length === 1 ? analyzed : [];
  const key = reviewPulls.map(({ row, pull, wave }) => {
    const blow = wave?.killingBlows[0];
    const label = blow && hitName({ spellId: blow.spellId, environmental: blow.env }, names);
    const window = wave ? `${formatEventTimeTenths(wave.startMs)}–${formatEventTimeTenths(wave.endMs)}` : null;
    const primary = wave && window ? t('raidSummary.waveTitle', { time: window, count: wave.casualties })
      : row.outcome === 'kill' ? t('diagnosis.killResult', { time: formatEventTimeTenths(pull.durationMs), count: pull.deathCount })
      : t('raidSummary.noCluster');
    const evidence = blow && label ? t('raidSummary.waveSpell', { spell: label, count: blow.count }) : null;
    const firstDeathMs = pull.firstDeath?.t;
    const timeline = wave || firstDeathMs !== undefined ? {
      durationMs: pull.durationMs,
      firstDeathMs,
      wave: wave ? [wave.startMs, wave.endMs] as const : undefined,
      label: t('raidSummary.wipeTimeline', {
        first: firstDeathMs === undefined ? '—' : formatEventTimeTenths(firstDeathMs),
        wave: window ?? '—',
        end: formatEventTimeTenths(pull.durationMs),
      }),
    } : undefined;
    const nearbyBursts = (pull.bursts ?? []).filter((burst) => !wave
      || (burst.startMs <= wave.endMs && burst.endMs + BURST_DEATH_WINDOW_MS >= wave.startMs));
    const burst = wave && blow ? nearbyBursts.find(candidate => candidate.spellId === blow.spellId) ?? nearbyBursts[0] : nearbyBursts[0];
    const sections: NonNullable<RaidSummaryPngRow['evidence']>[number][] = [];
    if (burst) sections.push({
      title: t('raidSummary.burstEvidence'),
      summary: `${names(burst.spellId)} · ${formatEventTimeTenths(burst.startMs)}${burst.sourceName ? ` · ${burst.sourceName}` : ''}`,
      tone: burst.followingDeaths > 0 ? 'danger' : 'damage',
      lines: [
        t('raidSummary.burstImpact', { hits: burst.playerCount, amount: formatAmount(burst.damage), deaths: burst.followingDeaths, seconds: BURST_DEATH_WINDOW_MS / 1000 }),
        ...(burst.followingDeaths > 0 ? [t('raidSummary.burstDirect', { count: burst.directDeaths })] : []),
      ],
    });
    const first = pull.firstDeath;
    if (first) {
      const killing = first.killingBlow;
      sections.push({
        title: t('diagnosis.firstDeath'),
        summary: `${first.playerName} · ${formatEventTimeTenths(first.t)} · ${killing ? hitName(killing, names) : t('diagnosis.noKillingBlow')}`,
        tone: 'tank',
        lines: [t('raidSummary.firstTotals', { damage: formatAmount(first.damageTaken5s), healing: formatAmount(first.healingTaken5s) })],
        events: (pull.firstDeathEvents ?? []).map(event => ({
          label: [formatSecondsExact(event.t - first.t), hitName(event, names), event.sourceName].filter(Boolean).join(' · '),
          value: `${event.kind === 'damage' ? '−' : '+'}${formatAmount(event.amount)}${event.hpPct === null ? '' : ` · ${t('raidSummary.hpAfter', { hp: formatPercent(event.hpPct) })}`}`,
          tone: event.kind === 'damage' ? 'danger' : event.kind === 'heal' ? 'healing' : 'tank',
        })),
      });
    }
    const reviewTime = wave?.startMs ?? burst?.startMs ?? firstDeathMs;
    const next = reviewTime === undefined ? null : {
      title: `${row.name} · ${formatEventTimeTenths(reviewTime)}`,
      lines: [burst ? t('raidSummary.reviewBurst', { spell: names(burst.spellId), time: formatEventTimeTenths(burst.startMs) })
        : first ? t('raidSummary.reviewDeath', { player: first.playerName, time: formatEventTimeTenths(first.t) })
        : t('raidSummary.reviewCluster')],
    };
    return { row, pull, primary, evidence, timeline, sections, next, first: deathEvidence(pull, names) };
  });
  const wipeSummary = summarizeWipes(analyzed.map(({ input }) => input));
  const top = wipeSummary.waveBlows[0];
  const deaths = analyzed.reduce((sum, { pull }) => sum + pull.deathCount, 0);
  const outcome = t('raidSummary.progress', { kills: new Set(kills.map(row => row.encounterId)).size, bosses: new Set(rows.map(row => row.encounterId)).size,
    attempts: analyzed.length, deaths });
  const finding = top && top.pulls > 1 ? t('raidSummary.recurrence', {
    skill: hitName({ spellId: top.spellId, environmental: top.env }, names), count: top.pulls, deaths: top.casualties,
  }) : null;
  const main = key[0];
  const conclusion = main && main.row.outcome === 'wipe'
    ? [rows.length === 1 ? main.primary : `${main.row.name} · ${main.primary}`, ...[main.evidence, finding].filter((line): line is string => Boolean(line)), outcome]
    : [outcome, t('raidSummary.noCluster')];
  const duration = analyzed.reduce((sum, { pull }) => sum + pull.durationMs, 0);
  const total = (metric: 'damageDone' | 'healingDone') => analyzed.length > 0 && analyzed.every(({ pull }) => pull[metric] !== undefined)
    ? analyzed.reduce((sum, { pull }) => sum + (pull[metric] ?? 0), 0) : undefined;
  const damage = total('damageDone');
  const healing = total('healingDone');
  const kpis: RaidSummaryPng['kpis'] = [
    { tone: 'damage', label: t('raidSummary.damageDone'), value: damage === undefined ? '—' : formatAmount(damage), detail: damage === undefined ? undefined : t('raidSummary.rate', { amount: amountPerSecond(damage, duration) }) },
    { tone: 'healing', label: t('raidSummary.healingDone'), value: healing === undefined ? '—' : formatAmount(healing), detail: healing === undefined ? undefined : t('raidSummary.healingRate', { amount: amountPerSecond(healing, duration) }) },
    { tone: 'danger', label: t('raidSummary.wipes'), value: String(wipeSummary.wipeCount), detail: t('raidSummary.wipeCoverage', { count: wipeSummary.withWaveCount }) },
    { tone: 'tank', label: t('diagnosis.memberDeathMarkers'), value: String(deaths), detail: `${t('raidSummary.members')} ${report.members.length}` },
  ];
  const rankings = (['damage', 'healing'] as const).flatMap((tone) => {
    const metric = tone === 'damage' ? 'damageDone' : 'healingDone';
    const denominator = tone === 'damage' ? damage : healing;
    if (!denominator) return [];
    const members = report.members.filter(member => (member[metric] ?? 0) > 0)
      .sort((left, right) => (right[metric] ?? 0) - (left[metric] ?? 0) || left.player.name.localeCompare(right.player.name))
      .slice(0, RANKING_SIZE);
    if (!members.length) return [];
    return [{
      title: t(tone === 'damage' ? 'raidSummary.damageRanking' : 'raidSummary.healingRanking'),
      tone,
      rows: members.map((member) => {
        const amount = member[metric] ?? 0;
        return {
          name: member.player.name,
          value: formatAmount(amount),
          fraction: Math.min(1, amount / denominator),
          detail: t('diagnosis.raidShare', { value: formatPercent(amount / denominator * 100) }),
        };
      }),
    }];
  });
  const groups = ROLE_ORDER.map(role => ({ role, members: report.members.filter(member => member.player.role === role)
    .sort((a, b) => a.player.name.localeCompare(b.player.name)) })).filter(group => group.members.length > 0);
  return { conclusion, key, kpis, groups, rankings, analyzed, hasFinding: main?.row.outcome === 'wipe' };
}

function deathEvidence(pull: RaidLogPull, names: (id: number) => string): string | null {
  const first = pull.firstDeath;
  if (!first) return null;
  return t('raidSummary.firstDeath', { time: formatEventTimeTenths(first.t), name: first.playerName,
    spell: first.killingBlow ? hitName(first.killingBlow, names) : t('diagnosis.noKillingBlow'),
    damage: formatAmount(first.damageTaken5s), healing: formatAmount(first.healingTaken5s) });
}

const bossRows = (log: LogView) => log.fights.filter(row => row.encounterId > 0 && !row.run && !row.combat);
const pullMeta = (row: FightRow, pull: RaidLogPull) => [
  formatDateTime(row.startUnixMs), difficultyName(row), formatDuration(pull.durationMs),
  t('diagnosis.deathFrequency', { count: pull.deathCount }),
  row.bossHpPercent == null ? null : `${t('diagnosis.bossHp')} ${formatPercent(row.bossHpPercent)}`,
].filter(Boolean).join(' · ');
const memberMeta = (deaths: number) => t('diagnosis.deathFrequency', { count: deaths });

export function raidSummarySnapshot(log: LogView, report: RaidLogOverview, selected?: readonly FightRow[], reviews: readonly RaidSummaryPngRow[] = []): RaidSummaryPng {
  const rows = localizedBossRows(log, selected ?? bossRows(log));
  const content = overviewContent(rows, report);
  const boss = selected?.length ? rows[0] : undefined;
  const title = boss?.name ?? (log.zone ? zoneLabel(log.zone) : t('raidSummary.exportTitle'));
  const stem = log.fileName.replace(/\.[^.]+$/, '');
  const review = content.key.flatMap(({ next }) => next ? [next] : []);
  const pullRates = (pull: RaidLogPull) => t('raidSummary.wipeData', {
    damage: amountPerSecond(pull.damageDone, pull.durationMs), healing: amountPerSecond(pull.healingDone, pull.durationMs),
  });
  const scope = boss ? t(rows.length === 1 ? 'raidSummary.bossSingleScope' : 'raidSummary.bossSetScope', {
    count: rows.length, time: formatDateTime(boss.startUnixMs), difficulty: difficultyName(boss),
  }) : t('raidSummary.exportTitle');
  return {
    title,
    subtitle: `${scope} · ${log.fileName}`,
    fileName: boss ? bossSummaryFileName(log, rows) : `${stem}-raid-summary.png`,
    edition: t('app.edition') + ' ' + APP_VERSION, conclusionTitle: t('raidSummary.conclusion'), conclusion: content.conclusion, kpis: content.kpis,
    conclusionTone: content.hasFinding ? 'danger' : 'progress',
    rankings: content.rankings,
    rankingNote: t('raidSummary.rankingScope'),
    sections: [
      ...(content.key.length > 0 ? [{ title: t(content.hasFinding && rows.length > 1 ? 'raidSummary.keyPulls' : 'raidSummary.pullEvidence'),
        tone: content.hasFinding ? 'danger' as const : 'progress' as const,
        rows: content.key.map(({ row, pull, primary, evidence, timeline, sections }) => ({
        title: rows.length === 1 ? t(`status.${pullStatus(row)}`) : row.name,
        highlight: rows.length === 1 && content.hasFinding ? undefined : primary, timeline, evidence: sections,
        lines: [...(rows.length === 1 ? [] : [evidence]), pullMeta(row, pull), pullRates(pull)].filter((line): line is string => line !== null),
      })) }] : []),
      ...(boss && rows.length > 1 ? [{ title: t('raidSummary.bossAttempts'), tone: 'tank' as const, columns: 2 as const,
        rows: content.analyzed.map(({ row, pull }) => ({
          title: `${t(`status.${pullStatus(row)}`)} · ${formatDateTime(row.startUnixMs)}`,
          lines: [pullRates(pull), `${formatDuration(pull.durationMs)} · ${t('diagnosis.deathFrequency', { count: pull.deathCount })}${row.bossHpPercent === null ? '' : ` · ${t('diagnosis.bossHp')} ${formatPercent(row.bossHpPercent)}`}`],
        })) }] : []),
      ...(reviews.length ? [{ title: t('raidSummary.reviewTitle'), tone: 'danger' as const, rows: reviews }] : []),
      ...(review.length ? [{ title: t('raidSummary.nextReview'), tone: 'progress' as const, rows: review }] : []),
    ], footer: `${t('raidSummary.dataNote')}\n${EDITION_AUTHOR} · OpenLogs`,
  };
}

export function bossSummaryFileName(log: LogView, rows: readonly FightRow[]): string {
  const boss = rows[0];
  return `${log.fileName.replace(/\.[^.]+$/, '')}-${boss?.name ?? 'boss'}-${rows.length === 1 ? boss?.index : 'attempts'}-summary.png`;
}

export function MemberReviewList({ reviews, pending }: { reviews: readonly RaidSummaryPngRow[]; pending: boolean }) {
  if (pending) return <p className="muted">{t('diagnosis.loadingPerformance')}</p>;
  return reviews.map(({ title, lines, members }, i) => <details key={i} className="log-summary-reviews">
    <summary>{t('raidSummary.reviewTitle')} · {title}
      {members && (['damage', 'healer'] as const).map(role => <span className="review-count" key={role}>
        <PlayerRoleIcon role={role} />{members.filter(m => m.role === role).length}
      </span>)}
    </summary>
    <div>
      {lines?.map((line, j) => <p key={j}>{line}</p>)}
      {members?.map(m => <div className={`review-member ${m.role}`} key={`${m.role}:${m.player.actorId}`}>
        <PlayerRoleIcon role={m.role} />
        <PlayerName player={m.player} size={17} />
        <span className="num">{m.rate}</span>
        <span className="review-track" title={m.median}><span style={{ width: `${100 * m.fraction}%` }} /></span>
        <strong className="num" title={m.median}>{m.gap}</strong>
        <span className="review-alive num" title={t('setDeaths.lifetime')}>
          <svg viewBox="0 0 16 16" width="12" height="12" role="img" aria-label={t('setDeaths.lifetime')}><path d={heartPath} /></svg>
          {m.alive}
        </span>
      </div>)}
    </div>
  </details>);
}

export function LogSummary({ log, reviews, pending }: {
  log: LogView; reviews: readonly RaidSummaryPngRow[]; pending: boolean;
}) {
  const [result, setResult] = useState<{ log: LogView; report: RaidLogOverview | null } | null>(null);
  const [progress, setProgress] = useState(0);
  const [retry, setRetry] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const opening = useApp(state => state.opening);
  const openFight = useApp(state => state.openFight);
  const rows = useMemo(() => bossRows(log), [log.fights]);
  const report = result?.log === log ? result.report : cache.get(log);
  const content = useMemo(() => report ? overviewContent(localizedBossRows(log, rows), report) : null, [log, rows, report, locale]);

  useEffect(() => {
    if (rows.length === 0 || opening || cache.has(log)) return;
    let stale = false;
    setProgress(0);
    void Promise.resolve().then(() => api.pullSet(log.id, rows.map(row => row.index), [{ command: 'raid_overview', args: {} }], {
      isStale: () => stale || Boolean(useApp.getState().opening) || useApp.getState().view.kind !== 'start',
      onProgress: ({ done }) => { if (!stale) setProgress(done); },
    })).then(payload => {
      if (stale) return;
      const candidate = payload?.[0] as RaidLogOverview | undefined;
      const report = candidate && Array.isArray(candidate.pulls) && Array.isArray(candidate.members) && candidate.spells ? candidate : undefined;
      if (report) cache.set(log, report);
      setResult({ log, report: report ?? null });
    }, () => { if (!stale && !useApp.getState().opening) setResult({ log, report: null }); });
    return () => { stale = true; };
  }, [log, opening, retry, rows]);

  if (rows.length === 0) return null;

  async function save() {
    if (!report) return;
    setExporting(true);
    setNotice('');
    try {
      if (await exportRaidSummaryPng(raidSummarySnapshot(log, report, undefined, reviews))) setNotice(t('raidSummary.exportDone'));
    } catch (error) {
      setNotice(t(error instanceof RaidSummaryPngSizeError ? 'raidSummary.exportTooLarge' : 'raidSummary.exportFailed'));
    } finally {
      setExporting(false);
    }
  }

  return <section className="panel log-summary" aria-labelledby="raid-log-summary-title">
    <header className="log-summary-head">
      <div><h2 id="raid-log-summary-title">{t('raidSummary.title')}</h2><p className="muted">{t('raidSummary.scope')}</p></div>
      <a href="#log-fight-list" className="btn">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11" />
        </svg>
        {t('raidSummary.fights')}
      </a>
      <button type="button" className="btn btn-accent" disabled={!content || pending || exporting} onClick={() => void save()}>
        {t(exporting ? 'raidSummary.exporting' : 'raidSummary.export')}
      </button>
    </header>
    {notice && <p role="status" className="log-summary-notice">{notice}</p>}
    {report === null ? <div className="log-summary-notice" role="status">{t('raidSummary.failed')} <button type="button" className="btn" onClick={() => { setResult(null); setRetry(value => value + 1); }}>{t('diagnosis.retry')}</button></div>
      : !content ? <div className="log-summary-notice" role="status"><p>{t('raidSummary.loading', { done: progress, count: rows.length })}</p><progress max={rows.length} value={progress} aria-label={t('raidSummary.title')} /></div>
      : <>
        <dl className="log-summary-kpis">{content.kpis.map(item => <div key={item.label} data-tone={item.tone}><dt>{item.label}</dt><dd className="num">{item.value}</dd>{item.detail && <small>{item.detail}</small>}</div>)}</dl>
        <div className="log-summary-columns">
          <div className="log-summary-findings">
            <h3>{t('raidSummary.conclusion')}</h3>
            {content.conclusion.map(line => <p key={line}>{line}</p>)}
            <MemberReviewList reviews={reviews} pending={pending} />
            {content.key.length > 0 && <>
              <h3>{t('raidSummary.keyPulls')}</h3>
              <ol className="log-summary-evidence">{content.key.map(({ row, pull, primary, evidence, first }) => <li key={row.index}>
                <button type="button" className="log-summary-pull" onClick={() => void openFight(row.index, 'diagnosis')}>
                  <strong>{row.name}</strong><span className="muted">{pullMeta(row, pull)}</span>
                  <span>{primary}</span>{evidence && <span>{evidence}</span>}{first && <span className="muted">{first}</span>}
                </button>
              </li>)}</ol>
            </>}
          </div>
          <div className="log-summary-roster">
            <h3>{t('raidSummary.members')} <span className="num muted">{report?.members.length}</span></h3>
            {content.groups.length === 0 ? <p className="muted">{t('raidSummary.noMembers')}</p>
              : <div className="log-summary-roster-scroll" tabIndex={0} role="region" aria-label={t('raidSummary.members')}>
                {content.groups.map(({ role, members }) => <div key={role ?? 'unknown'}>
                  <h4>{roleTitle(role)} <span className="muted num">{members.length}</span></h4>
                  <ul>{members.map(({ player, deaths }) => <li key={player.actorId}>
                    <PlayerName player={player} size={18} showRole /><span className="muted">{memberMeta(deaths)}</span>
                  </li>)}</ul>
                </div>)}
              </div>}
          </div>
        </div>
      </>}
  </section>;
}
