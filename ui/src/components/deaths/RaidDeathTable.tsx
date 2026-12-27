import { useId } from 'react';
import type { SetDeaths } from '../../api/types';
import { t } from '../../i18n/i18n';
import { reportSpellName, rosterIndex } from '../reports/reportData';
import { DeathRowContent } from './DeathRowContent';
import { PlayerDeathsTable } from './set/PlayerDeathsTable';

export function RaidDeathTable({ report, pullNames }: { report: SetDeaths; pullNames?: ReadonlyMap<number, string> }) {
  const id = useId();
  const pulls = report.pulls.filter((part) => part.deaths.length > 0);
  const count = pulls.reduce((sum, part) => sum + part.deaths.length, 0);
  const roster = rosterIndex(report.roster);
  const spellName = (spellId: number) => reportSpellName(report.spells, spellId);

  return (
    <div className="set-deaths-pair">
      <PlayerDeathsTable report={report} showRoles />
      <section className="panel panel-clip" aria-labelledby={id}>
        <div className="panel-head panel-head-list">
          <h2 className="h2" id={id}>{t('recap.all', { count })}</h2>
        </div>
        {count === 0 ? (
          <p className="muted pad">{t('deaths.noneInSet')}</p>
        ) : (
          <div className="scroll-box" tabIndex={0}>
            {pulls.map(({ fightIndex, deaths }) => {
              const name = pullNames?.get(fightIndex) ?? t('set.pull', { n: fightIndex + 1 });
              return (
                <div key={fightIndex} role="group" aria-label={name}>
                  <div className="dlist-head">
                    <span>{name}</span>
                    <span className="pull-head-count num"> · {t('deaths.count', { count: deaths.length })}</span>
                  </div>
                  {deaths.map((death) => (
                    <div key={`${death.player}-${death.t}`} className="dlink" style={{ cursor: 'default' }}>
                      <DeathRowContent death={death} player={roster.get(death.player)} spellName={spellName} />
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
