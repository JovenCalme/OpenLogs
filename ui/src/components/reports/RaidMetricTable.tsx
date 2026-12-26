import type { Breakdown, GroupedRow } from '../../api/types';
import { t } from '../../i18n/i18n';
import type { MetricTab } from '../../store';
import { PerformanceBenchmark } from '../diagnosis/RaidPerformancePanel';
import type { RaidPerformanceRow } from '../diagnosis/performance';
import { BreakdownRows, NOTHING_LOGGED } from './BreakdownPanel';
import { metricColumns } from './metricColumns';

const headings = {
  damage: ['tabs.damageDone', 'report.dps'],
  healing: ['tabs.healing', 'report.hps'],
  taken: ['tabs.damageTaken', 'report.dtps'],
} as const;

interface Props {
  tab: MetricTab;
  breakdown: Breakdown;
  performance?: ReadonlyMap<number, RaidPerformanceRow>;
  ranks?: ReadonlyMap<GroupedRow, number>;
}

export function RaidMetricTable({ tab, breakdown, performance, ranks }: Props) {
  const [title, unit] = headings[tab];
  const extraColumns = metricColumns(tab);
  const peerPerformance = tab === 'taken' ? undefined : performance;
  const diagnosis = (row: GroupedRow) => row.key.kind === 'unit' && row.key.unit.kind === 'player'
    ? peerPerformance?.get(row.key.unit.actorId)
    : undefined;

  if (peerPerformance?.size) {
    extraColumns.push({
      label: t('diagnosis.peerMedian'),
      width: 156,
      render: (row) => <span className="rrow-end"><PerformanceBenchmark row={diagnosis(row)} /></span>,
    });
  }

  return <div className="report-main">
    {breakdown.rows.length ? <BreakdownRows
      tab={tab}
      breakdown={breakdown}
      title={t(title)}
      unit={t(unit)}
      extraColumns={extraColumns}
      ranks={ranks}
      rowClassName={(row) => diagnosis(row)?.needsReview ? 'diagnosis-review-row' : undefined}
    /> : <div className="report-empty"><p className="muted">{t(NOTHING_LOGGED[tab])}</p></div>}
  </div>;
}
