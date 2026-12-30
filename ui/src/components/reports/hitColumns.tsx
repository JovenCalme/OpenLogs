import type { GroupedRow } from '../../api/types';
import { formatInteger, formatScaled, formatShare } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import type { ExtraColumn } from './BreakdownPanel';
import { averageHits, directAndTick, directHits, missCount, missShare } from './hitStats';

export interface NumericColumn extends ExtraColumn {
  format: (row: GroupedRow) => string | null;
}

export function numericColumn(
  column: Omit<NumericColumn, 'render'>,
  tooltip?: (row: GroupedRow) => string,
): NumericColumn {
  return {
    ...column,
    render: (row) => {
      const text = column.format(row);
      return <span className="num rrow-end" title={text === null ? undefined : tooltip?.(row)}>
        {text ?? <span className="dash">—</span>}
      </span>;
    },
  };
}

export const castsColumn = () => numericColumn({
  label: t('report.casts'),
  width: 64,
  hasValue: (row) => row.casts > 0,
  format: (row) => row.casts > 0 ? formatInteger(row.casts) : null,
});

const hitsColumn = () => numericColumn({
  label: t('report.hits'),
  width: 104,
  hasValue: (row) => row.hits > 0,
  format: (row) => {
    const direct = directHits(row);
    return directAndTick(direct > 0 ? formatInteger(direct) : null, row.ticks > 0 ? formatInteger(row.ticks) : null);
  },
});

const avgHitColumn = () => numericColumn({
  label: t('report.avgHit'),
  width: 140,
  hasValue: (row) => row.hits > 0,
  format: (row) => {
    const { direct, tick } = averageHits(row);
    return directAndTick(direct === null ? null : formatScaled(direct), tick === null ? null : formatScaled(tick));
  },
});

const missTypes = (row: GroupedRow): string => row.misses.map((miss) => `${formatInteger(miss.count)} ${t(`missType.${miss.type}`)}`).join(' · ');

const missColumn = () => numericColumn({
  label: t('report.missShare'),
  width: 64,
  hasValue: (row) => missCount(row) > 0,
  format: (row) => {
    const share = missShare(row);
    return share === null ? null : formatShare(share * 100);
  },
}, missTypes);

/** Hits and their average, with casts and misses where the tab's attacks can have them. */
export function hitColumns(attacks: boolean): NumericColumn[] {
  return attacks ? [castsColumn(), hitsColumn(), avgHitColumn(), missColumn()] : [hitsColumn(), avgHitColumn()];
}
