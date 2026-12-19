import { useState } from 'react';
import { api } from '../../api/client';
import type { FightRow, LogView, RaidLogOverview } from '../../api/types';
import { t } from '../../i18n/i18n';
import { bossSummaryFileName, raidSummarySnapshot } from './LogSummary';
import { exportRaidSummaryPng, RaidSummaryPngSizeError } from './exportPng';

export function BossSummaryExport({ log, rows }: { log: LogView; rows: readonly FightRow[] }) {
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState('');
  const boss = rows[0];
  if (!boss) return null;

  async function save() {
    setNotice('');
    setExporting(true);
    try {
      const saved = await exportRaidSummaryPng({
        title: boss.name,
        fileName: bossSummaryFileName(log, rows),
        prepare: async () => {
          const indexes = rows.map(row => row.index);
          const [payload] = await api.pullSet(log.id, indexes, [{ command: 'raid_overview', args: {} }]);
          const report = payload as RaidLogOverview | undefined;
          if (!report || !Array.isArray(report.pulls) || !Array.isArray(report.members) || !report.spells
              || report.pulls.length !== indexes.length || !report.pulls.every((pull, i) => pull.fightIndex === indexes[i])) {
            throw new Error('The selected boss report is incomplete');
          }
          return raidSummarySnapshot(log, report, rows);
        },
      });
      if (saved) setNotice(t('raidSummary.exportDone'));
    } catch (error) {
      setNotice(t(error instanceof RaidSummaryPngSizeError ? 'raidSummary.exportTooLarge' : 'raidSummary.exportFailed'));
    } finally {
      setExporting(false);
    }
  }

  return <div className="diagnosis-export">
    <button type="button" className="btn btn-accent" title={t('raidSummary.bossExportScope')} disabled={exporting} onClick={() => void save()}>
      {t(exporting ? 'raidSummary.exporting' : 'raidSummary.bossExport')}
    </button>
    {notice && <span role="status">{notice}</span>}
  </div>;
}
