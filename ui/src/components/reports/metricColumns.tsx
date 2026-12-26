import { formatScaled, formatShare } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import type { MetricTab } from '../../store';
import type { ExtraColumn } from './BreakdownPanel';
import { castsColumn, hitColumns } from './hitColumns';
import { overhealShare } from './overheal';

export function metricColumns(tab: MetricTab, singleSource = false): ExtraColumn[] {
  switch (tab) {
    case 'damage':
      return singleSource ? hitColumns(true) : [castsColumn()];
    case 'healing':
      return [
        ...(singleSource ? hitColumns(false) : []),
        {
          label: t('report.overheal'),
          hasValue: (row) => row.overheal > 0,
          render: (row) => {
            const share = overhealShare(row.overheal, row.healed);
            return <span className="num rrow-end">{share === null ? <span className="dash">—</span> : formatShare(share * 100)}</span>;
          },
        },
      ];
    case 'taken':
      return [
        ...hitColumns(true),
        {
          label: t('report.absorbed'),
          hasValue: (row) => row.absorbed > 0,
          render: (row) => <span className="num rrow-end">{formatScaled(row.absorbed)}</span>,
        },
      ];
  }
}
