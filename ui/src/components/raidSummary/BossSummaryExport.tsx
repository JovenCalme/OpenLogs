import { useEffect, useState } from 'react';
import { memberReviews } from './memberReviews';
import { bossSummaryReports } from './raidReports';
import type { FightRow, LogView } from '../../api/types';
import { t } from '../../i18n/i18n';
import { bossSummaryFileName, raidSummarySnapshot } from './LogSummary';
import { exportRaidSummaryPng, RaidSummaryPngSizeError } from './exportPng';

type BossReports = Awaited<ReturnType<typeof bossSummaryReports>>;

export function useSetReview(logId: string | undefined, indices: string) {
  const [result, setResult] = useState<{ logId: string; indices: string; data: BossReports | null }>();
  useEffect(() => {
    if (!logId || !indices) return;
    let stale = false;
    const timer = setTimeout(() => {
      void bossSummaryReports(logId, indices.split(',').map(Number), () => stale)
        .then(data => { if (!stale) setResult({ logId, indices, data }); })
        .catch(() => { if (!stale) setResult({ logId, indices, data: null }); });
    }, 120);
    return () => { stale = true; clearTimeout(timer); };
  }, [logId, indices]);
  return result && result.logId === logId && result.indices === indices ? result.data : undefined;
}

export function BossSummaryExport({ log, rows, prepared }: {
  log: LogView; rows: readonly FightRow[]; prepared?: BossReports | null;
}) {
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
          const { report, performance } = prepared ?? await bossSummaryReports(log.id, indexes);
          if (!report || !Array.isArray(report.pulls) || !Array.isArray(report.members) || !report.spells
              || report.pulls.length !== indexes.length || !report.pulls.every((pull, i) => pull.fightIndex === indexes[i])) {
            throw new Error('The selected boss report is incomplete');
          }
          return raidSummarySnapshot(log, report, rows, memberReviews(performance, boss.name));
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
