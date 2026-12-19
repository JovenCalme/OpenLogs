import { useRef } from 'react';
import type { FightRow, PullComparison } from '../../api/types';
import { useFocusRequest } from '../../hooks/useFocusRequest';
import { formatDuration, formatEventTime } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { bossHpLabel, PULL_CHIP, type PullView, pullView } from '../../pulls/groupPulls';
import { analysedEndMs, useApp } from '../../store';
import { ComparisonCutoffChip } from '../chrome/DeathCutoffChip';
import { afterCutTitle } from '../reports/CutoffShade';
import { AttributionToggle } from '../reports/AttributionToggle';
import { CompareChart } from './CompareChart';
import { CompareDeaths } from './CompareDeaths';
import { CompareDelta } from './CompareDelta';
import { ComparePlayers } from './ComparePlayers';
import { durationChange, durationDelta, kpiRows, phaseRows } from './compareData';

const startLabel = (ms: number | null) => (ms === null ? '—' : formatEventTime(ms));

/** Two pulls side by side; replaces the pull's tabs until "Back". */
export function PullComparisonView({ row }: { row: FightRow }) {
  const comparison = useApp((s) => s.comparison);
  const log = useApp((s) => s.log);
  const closeComparison = useApp((s) => s.closeComparison);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useFocusRequest('compare', () => titleRef.current);
  const fights = log?.fights ?? [];
  const pullA = comparison ? pullView(fights, comparison.a) : null;
  const pullB = comparison ? pullView(fights, comparison.b) : null;
  const shown = pullView(fights, row.index);
  if (!comparison || !pullA || !pullB || !shown) return null;

  return (
    <div className="ui-scaled">
      <header className="fight-head">
        <button type="button" className="btn" onClick={() => void closeComparison()}>
          {t('compare.back', { n: shown.n })}
        </button>
        <h1 ref={titleRef} tabIndex={-1} className="fight-title">
          {t('compare.title', { boss: row.name, a: pullA.n, b: pullB.n })}
        </h1>
        <ComparisonCutoffChip
          pulls={
            comparison.data
              ? [
                  { n: pullA.n, cutoffMs: comparison.data.a.overview.timeline.cutoffMs, deaths: comparison.data.a.overview.timeline.markers.deaths.length },
                  { n: pullB.n, cutoffMs: comparison.data.b.overview.timeline.cutoffMs, deaths: comparison.data.b.overview.timeline.markers.deaths.length },
                ]
              : []
          }
        />
        <AttributionToggle label={t('compare.aug')} />
      </header>
      <div className="layout">
        <main className="content">
          <section className="cmp-pulls" aria-label={t('compare.pulls')}>
            <PullCard pull={pullA} side="a" />
            <PullCard pull={pullB} side="b" />
          </section>
          {comparison.error !== null ? (
            <p className="muted">{t('compare.failed', { reason: comparison.error })}</p>
          ) : comparison.data === null ? (
            <p className="muted">{t('compare.loading')}</p>
          ) : (
            <>
              {/* The shown numbers stay while another Aug mode is calculated. */}
              {comparison.loading && (
                <p className="muted" role="status">
                  {t('compare.loading')}
                </p>
              )}
              <ComparisonBody data={comparison.data} nA={pullA.n} nB={pullB.n} />
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function PullCard({ pull, side }: { pull: PullView; side: 'a' | 'b' }) {
  const label = t('compare.pull', { n: pull.n });
  return (
    <div role="group" aria-label={label} className={`panel panel-pad cmp-pull cmp-side-${side}`}>
      <span className={`cmp-swatch cmp-swatch-${side}`} aria-hidden="true" />
      <h2 className="h2">{label}</h2>
      <span className={`chip ${PULL_CHIP[pull.status]}`}>{t(`status.${pull.status}`)}</span>
      <div className="cmp-pull-details">
        <span className="num">{formatDuration(pull.durationMs)}</span>
        <span className="muted">{t('fight.bossHp', { percent: bossHpLabel(pull) })}</span>
      </div>
    </div>
  );
}

function PhaseStart({ startMs, afterCut, side }: { startMs: number | null; afterCut: string | undefined; side: 'a' | 'b' }) {
  return (
    <td className={`r num cmp-side-${side}`} title={afterCut}>
      <span className={afterCut || startMs === null ? 'text-muted' : undefined}>{startLabel(startMs)}</span>
    </td>
  );
}

function ComparisonBody({ data, nA, nB }: { data: PullComparison; nA: number; nB: number }) {
  const deathCutoff = useApp((s) => s.deathCutoff);
  const labelA = t('compare.pull', { n: nA });
  const labelB = t('compare.pull', { n: nB });
  const phases = phaseRows(data.a.overview.timeline.phases, data.b.overview.timeline.phases);
  const endA = analysedEndMs(data.a.overview);
  const endB = analysedEndMs(data.b.overview);
  const afterCut = (startMs: number | null, endMs: number) => (startMs === null ? undefined : afterCutTitle(startMs, endMs, deathCutoff));
  return (
    <>
      <section className="panel" aria-labelledby="cmp-kpis-title">
        <div className="panel-head">
          <h2 id="cmp-kpis-title" className="h2">
            {t('overview.kpis')}
          </h2>
        </div>
        <table className="ctable rtable cmp-table cmp-summary-table" aria-labelledby="cmp-kpis-title">
          <thead>
            <tr>
              <th scope="col" className="cap">{t('compare.figure')}</th>
              <th scope="col" className="cap r cmp-side-a">{labelA}</th>
              <th scope="col" className="cap r cmp-side-b">{labelB}</th>
              <th scope="col" className="cap r cmp-difference">{t('compare.difference')}</th>
            </tr>
          </thead>
          <tbody>
            {kpiRows(data.a.overview.kpis, data.b.overview.kpis).map((kpi) => (
              <tr key={kpi.label}>
                <th scope="row">{t(kpi.label)}</th>
                <td className="r num cmp-side-a">{kpi.a}</td>
                <td className="r num cmp-side-b">{kpi.b}</td>
                <td className="r num cmp-difference"><CompareDelta text={kpi.delta} change={kpi.change} preferred={kpi.preferred} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <CompareChart data={data} labelA={labelA} labelB={labelB} />
      <section className="panel" aria-labelledby="cmp-phases-title">
        <div className="panel-head">
          <h2 id="cmp-phases-title" className="h2">
            {t('compare.phases')}
          </h2>
        </div>
        {phases.length === 0 ? (
          <p className="muted pad">{t('compare.noPhases')}</p>
        ) : (
          <table className="ctable rtable cmp-table cmp-summary-table" aria-labelledby="cmp-phases-title">
            <thead>
              <tr>
                <th scope="col" className="cap">{t('compare.phase')}</th>
                <th scope="col" className="cap r cmp-side-a">{labelA}</th>
                <th scope="col" className="cap r cmp-side-b">{labelB}</th>
                <th scope="col" className="cap r cmp-difference">{t('compare.difference')}</th>
              </tr>
            </thead>
            <tbody>
              {phases.map(({ label, a, b }) => {
                const afterA = afterCut(a, endA);
                const afterB = afterCut(b, endB);
                return (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    <PhaseStart startMs={a} afterCut={afterA} side="a" />
                    <PhaseStart startMs={b} afterCut={afterB} side="b" />
                    <td className="r num cmp-difference">
                      {a !== null && b !== null && !afterA && !afterB
                        ? <CompareDelta text={durationDelta(a, b)} change={durationChange(a, b)} />
                        : <CompareDelta text="—" change={null} />}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <ComparePlayers players={data.players} nA={nA} nB={nB} />
      <CompareDeaths data={data} labelA={labelA} labelB={labelB} />
    </>
  );
}
