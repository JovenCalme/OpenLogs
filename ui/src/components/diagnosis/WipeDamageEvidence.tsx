import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { DamageTakenReport, DeathSignal, TakenAbility } from '../../api/types';
import { formatAmount, formatEventTimeTenths } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { hitName, reportSpellName } from '../reports/reportData';
import { damageEvidenceWindows, DEATH_CHAIN_WINDOW_MS, GROUP_DAMAGE_MARGIN_MS, type DamageEvidenceWindow, type WipeSpellCount } from './wipe';

type Wave = { startMs: number; endMs: number; casualties: number; killingBlows: WipeSpellCount[] };
const MIN_PLAYERS_HIT = 3;

function topGroupHit(report: DamageTakenReport, wave?: Wave | null): TakenAbility | undefined {
  const byCoverage = (a: TakenAbility, b: TakenAbility) => b.playersHit - a.playersHit || b.amount - a.amount;
  const groups = report.byAbility.filter(hit => hit.spellId !== 0 && hit.amount > 0 && hit.playersHit >= MIN_PLAYERS_HIT);
  const spell = wave?.killingBlows[0];
  const matching = spell ? groups.filter(hit => hit.spellId === spell.spellId && hit.environmental === spell.env) : [];
  return (matching.length ? matching : groups).sort(byCoverage)[0];
}

export function WipeDamageEvidence({ logId, fightIndex, durationMs, wave, deaths }: {
  logId: string;
  fightIndex: number;
  durationMs: number;
  wave: Wave | null;
  deaths: readonly DeathSignal[];
}) {
  const windows = useMemo(() => damageEvidenceWindows(deaths, durationMs, wave), [deaths, durationMs, wave]);
  const [data, setData] = useState<{ window: DamageEvidenceWindow; report: DamageTakenReport | null }[] | null>(null);

  useEffect(() => {
    let stale = false;
    void Promise.all(windows.map(async window => {
      const report = await Promise.resolve(api.damageTakenReport(logId, fightIndex, {
        startMs: window.startMs, endMs: window.endMs, deathCutoff: null, attribution: 'reattributed', includeOverkill: false,
      })).catch(() => null);
      return { window, report };
    })).then(result => { if (!stale) setData(result); });
    return () => { stale = true; };
  }, [logId, fightIndex, windows]);

  if (!windows.length) return null;
  return <section className="panel panel-pad diagnosis-pressure" aria-labelledby="diagnosis-pressure-title">
    <h3 className="h2" id="diagnosis-pressure-title">{t('diagnosis.groupDamage')}</h3>
    {data ? <ul className="diagnosis-list">{data.map(({ window, report }) => {
      const hit = report ? topGroupHit(report, window.kind === 'wave' ? wave : null) : undefined;
      return <li className="diagnosis-pressure-row" key={window.kind}>
        <span>
          <strong>{t(window.kind === 'whole' ? 'range.whole' : window.kind === 'wave' ? 'diagnosis.wipeWave' : wave ? 'diagnosis.precedingDeath' : 'diagnosis.firstDeath')}</strong>
          <span className="diagnosis-row-secondary num">{window.kind === 'whole' ? `0:00–${formatEventTimeTenths(window.endMs)}` : formatEventTimeTenths(window.anchorMs)}</span>
        </span>
        <span>
          {hit && report ? <><strong>{hitName(hit, id => reportSpellName(report.spells, id))}</strong>
            <span className="diagnosis-row-secondary">{hit.sourceName && `${hit.sourceName} · `}{t('diagnosis.hitPlayers', { count: hit.playersHit, hits: hit.hits, amount: formatAmount(Math.max(0, hit.amount - hit.absorbed)) })}
              {hit.absorbed > 0 && <> · {t('diagnosis.absorbs', { amount: formatAmount(hit.absorbed) })}</>}
            </span></>
            : <span className="muted">{t(report ? 'diagnosis.noGroupDamage' : 'diagnosis.unavailableGroupDamage', { count: MIN_PLAYERS_HIT })}</span>}
        </span>
        {window.kind !== 'whole' && <span className="num">{t(window.kind === 'wave' ? 'diagnosis.waveCount' : 'diagnosis.deathChain', { count: window.deaths, seconds: DEATH_CHAIN_WINDOW_MS / 1000 })}</span>}
      </li>;
    })}</ul> : <p className="muted" role="status">{t('diagnosis.loadingGroupDamage')}</p>}
    <p className="diagnosis-note muted">{t(!deaths.length ? 'diagnosis.groupDamageMethodWhole' : wave ? 'diagnosis.groupDamageMethodWithWave' : 'diagnosis.groupDamageMethod', { seconds: GROUP_DAMAGE_MARGIN_MS / 1000 })}</p>
  </section>;
}
