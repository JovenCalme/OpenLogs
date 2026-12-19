import { useEffect, useState } from 'react';
import { api } from '../../api/client';
import type { RaidBurstsReport } from '../../api/types';
import { formatAmount, formatEventTimeTenths, formatPercent } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { PlayerName } from '../reports/PlayerName';
import { reportSpellName, rosterIndex } from '../reports/reportData';

const VISIBLE_BURSTS = 6;

export function RaidBurstsPanel({ logId, fightIndex }: { logId: string; fightIndex: number }) {
  const [visible, setVisible] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<RaidBurstsReport | null>();
  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => api.raidBursts(logId, fightIndex)).then(report => {
      if (active) setData(report ?? null);
    }, () => { if (active) setData(null); });
    return () => { active = false; };
  }, [logId, fightIndex, visible, retry]);
  const players = data && rosterIndex(data.roster);
  return <details id="diagnosis-bursts" className="panel panel-pad diagnosis-disclosure" onToggle={event => { if (event.currentTarget.open) setVisible(true); }}>
    <summary className="h2">{t('diagnosis.bursts')}</summary>
    {visible && data === undefined && <p className="muted" role="status">{t('diagnosis.loadingGroupDamage')}</p>}
    {data === null && <p className="muted" role="status">{t('diagnosis.unavailableGroupDamage')}{' '}
      <button className="btn" type="button" onClick={() => { setData(undefined); setRetry(retry + 1); }}>{t('diagnosis.retry')}</button>
    </p>}
    {data && <>
      <p className="muted">{t('diagnosis.burstMethod', { window: data.windowMs / 1000, minimum: data.minPlayers, deathWindow: data.deathWindowMs / 1000 })}</p>
      {data.bursts.length > 0 ? <ul className="diagnosis-list">
        {data.bursts.slice(0, showAll ? undefined : VISIBLE_BURSTS).map((burst, index) => <li key={`${burst.startMs}:${burst.spellId}:${burst.sourceName}:${index}`}>
          <details className="diagnosis-burst-row">
            <summary>
              <span className="num">{formatEventTimeTenths(burst.startMs)}</span>
              <span><strong>{reportSpellName(data.spells, burst.spellId)}</strong><span className="diagnosis-row-secondary">{burst.sourceName}</span></span>
              <span><strong className="num">{formatAmount(burst.damage)}</strong><span className="diagnosis-row-secondary">{t('diagnosis.burstAbsorb', { amount: formatAmount(burst.absorbed) })}</span>
                {burst.averageDamagePct != null && burst.maxDamagePct != null && <span className="diagnosis-row-secondary">
                  {t('diagnosis.burstHealthLoss', { average: formatPercent(burst.averageDamagePct), max: formatPercent(burst.maxDamagePct), count: burst.healthSamples })}
                </span>}
              </span>
              <span className="muted">{t('diagnosis.burstImpact', { count: burst.players.length, hits: burst.hits, deaths: burst.deaths.length })}</span>
            </summary>
            <ul className="diagnosis-burst-victims">{burst.players.map(id => <li key={id}>
              <PlayerName player={players?.get(id)} size={18} showRole />
              {burst.deaths.includes(id) && <span className="chip wipe">{t('diagnosis.burstDeath')}</span>}
            </li>)}</ul>
          </details>
        </li>)}
      </ul> : <p className="muted">{t('diagnosis.noGroupDamage', { count: data.minPlayers })}</p>}
      {data.bursts.length > VISIBLE_BURSTS && <button type="button" className="btn diagnosis-show-all" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
        {showAll ? t('diagnosis.showLess') : t('diagnosis.burstShow', { count: data.bursts.length, total: data.totalBursts })}
      </button>}
    </>}
  </details>;
}
