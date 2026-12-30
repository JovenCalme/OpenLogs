import { formatScaled, formatShare } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import type { MetricTab } from '../../store';
import { castsColumn, hitColumns, numericColumn, type NumericColumn } from './hitColumns';
import { overhealShare } from './overheal';

export function metricColumns(tab: MetricTab, singleSource = false): NumericColumn[] {
  switch (tab) {
    case 'damage':
      return singleSource ? hitColumns(true) : [castsColumn()];
    case 'healing':
      return [
        ...(singleSource ? hitColumns(false) : []),
        numericColumn({
          label: t('report.overheal'),
          hasValue: (row) => row.overheal > 0,
          format: (row) => {
            const share = overhealShare(row.overheal, row.healed);
            return share === null ? null : formatShare(share * 100);
          },
        }),
      ];
    case 'taken':
      return [
        ...hitColumns(true),
        numericColumn({
          label: t('report.absorbed'),
          hasValue: (row) => row.absorbed > 0,
          format: (row) => formatScaled(row.absorbed),
        }),
      ];
  }
}
