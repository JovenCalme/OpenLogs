import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { api } from '../../api/client';
import type { Breakdown, Phase, PlayerAmount, PlayerRef, ReportFilter, Scope, TargetDetail } from '../../api/types';
import { formatAmount, formatEventTimeMs, formatEventTimeTenths, formatFixed, formatInteger, formatPercent, formatSeconds } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { useApp } from '../../store';
import { phaseLabel } from '../overview/timelineGeometry';
import { PlayerName } from '../reports/PlayerName';

export interface TargetFocusSummary {
  name: string;
  baseline: number;
  measured: number;
  total: number;
  medianDamageDelay: number | null;
}

type Props = {
  logId: string;
  fightIndex: number;
  phases?: Phase[];
  bossName?: string;
  players?: readonly PlayerRef[];
  onFocus?: (summary: TargetFocusSummary | null) => void;
};
type Request<T> = { key: string; data: T | null };
const FILTER: ReportFilter = { startMs: null, endMs: null, attribution: 'augmented', includeOverkill: false, deathCutoff: null };
const SCOPE: Scope = { perspective: 'friendly', source: [], target: [], ability: [] };

function useTargetRequest<T>(key: string | null, load: () => Promise<T>) {
  const [response, setResponse] = useState<Request<T> | null>(null);
  useEffect(() => {
    if (key === null) return;
    let active = true;
    void Promise.resolve().then(load).then(data => {
      if (active) setResponse({ key, data: data ?? null });
    }, () => {
      if (active) setResponse({ key, data: null });
    });
    return () => { active = false; };
    // The key includes the arguments that vary within this mounted instance.
  }, [key]);
  return response?.key === key ? response : null;
}

export function TargetPriorityPanel(props: Props) {
  return <TargetPriority key={JSON.stringify([props.logId, props.fightIndex])} {...props} />;
}

function TargetPriority({ phases = [], ...props }: Props) {
  const [index, setIndex] = useState(-1);
  const phase = phases[index];
  const filter = phase ? { ...FILTER, startMs: phase.startMs, endMs: phase.endMs } : FILTER;
  return <TargetRange key={JSON.stringify([filter.startMs, filter.endMs])} {...props} filter={filter}>
    {phases.length > 1 && <div className="diagnosis-performance-nav diagnosis-ranking-controls">
      <label><span>{t('compare.phase')}</span>
        <select value={index} onChange={event => setIndex(Number(event.target.value))}>
          <option value={-1}>{t('timeline.fullFight')}</option>
          {phases.map((entry, i) => <option key={entry.startMs} value={i}>
            {phaseLabel(entry)} · {formatEventTimeTenths(entry.startMs)} – {formatEventTimeTenths(entry.endMs)}
          </option>)}
        </select>
      </label>
    </div>}
  </TargetRange>;
}

function TargetRange({ logId, fightIndex, bossName, players, onFocus, filter, children }: Props & { filter: ReportFilter; children: ReactNode }) {
  const [target, setTarget] = useState<string | null>(null);
  const [actor, setActor] = useState<number | 'all' | null>(null);
  const [retry, setRetry] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const openTarget = useApp(s => s.openTarget);
  const groups = useTargetRequest(`${retry}`, () => api.breakdownReport(logId, fightIndex, filter, SCOPE, 'damageDone', 'target'));
  const targets = groups?.data?.rows.flatMap(row => row.key.kind === 'unit' && row.key.unit.kind === 'unit' && row.amount > 0
    ? [{ name: row.key.unit.name, amount: row.amount }] : []) ?? [];
  const requested = target ?? targets.find(row => row.name !== bossName)?.name ?? targets[0]?.name ?? null;
  const detail = useTargetRequest(requested === null ? null : JSON.stringify([retry, requested, target]), async () => {
    const first = await api.targetDetail(logId, fightIndex, requested!, filter, SCOPE);
    // Encounter titles can differ from the unit name, and councils have several bosses.
    if (target !== null || !first || (!first.isBoss && !first.sharesBossHp)) return first;
    const add = first.enemies.find(enemy => !enemy.isBoss && !enemy.sharesBossHp
      && targets.some(row => row.name === enemy.name));
    return add ? api.targetDetail(logId, fightIndex, add.name, filter, SCOPE) : first;
  });
  const selected = detail?.data;
  const name = selected?.name ?? requested;
  const unit = actor === null && selected && selected.units.length > 1 && !selected.isBoss && !selected.sharesBossHp
    ? selected.units[0]
    : selected?.units.find(unit => unit.actor === actor);
  const single = selected?.units.length === 1 ? selected.units[0] : unit;
  const instance = useTargetRequest(unit ? JSON.stringify([retry, unit.actor]) : null, () => api.breakdownReport(
    logId, fightIndex, filter, { ...SCOPE, target: [{ kind: 'instance', actorId: unit!.actor }] }, 'damageDone', 'source',
  ));

  const ready = selected && (!unit || instance?.data);
  const failed = groups?.data === null || detail?.data === null || instance?.data === null;
  const pending = !groups || (name !== null && (!detail || (unit && !instance)));
  const index = single && selected ? selected.units.indexOf(single) : -1;
  const instanceName = selected && index >= 0 ? t('replay.addName', { name: selected.name, number: index + 1 }) : null;
  const focused = single?.focusByPlayer;
  const baseline = single?.firstFocusedHit;
  const availableRoster = players ?? selected?.roster;
  const focus = useMemo<TargetFocusSummary | null>(() => {
    if (index < 0 || instanceName === null || !selected || selected.isBoss || selected.sharesBossHp || baseline == null || !focused) return null;
    const damage = new Set(availableRoster?.filter(player => player.role === 'damage').map(player => player.actorId));
    const times = focused.filter(row => damage.has(row.player)).map(row => row.firstFocusedHit - baseline).sort((a, b) => a - b);
    const medianDamageDelay = times.length > 0 ? (times[Math.floor((times.length - 1) / 2)] + times[Math.floor(times.length / 2)]) / 2 : null;
    return { name: instanceName, baseline, measured: focused.length, total: availableRoster?.length ?? focused.length, medianDamageDelay };
  }, [index, instanceName, selected, baseline, focused, availableRoster]);
  useEffect(() => { onFocus?.(focus); }, [onFocus, focus]);
  const selectTarget = (next: string) => {
    setTarget(next);
    setActor(null);
    setShowAll(false);
  };

  return <section id="diagnosis-target" className="panel panel-pad diagnosis-performance" aria-labelledby="diagnosis-target-title">
    <div className="diagnosis-section-header">
      <div>
        <h3 className="h2" id="diagnosis-target-title">{t('diagnosis.targetPriority')}</h3>
        <p className="muted">{t('diagnosis.targetMethod')}</p>
      </div>
      {selected && <button className="btn" type="button" onClick={() => void openTarget(selected.name)}>{t(unit ? 'diagnosis.targetOpenGroup' : 'diagnosis.targetOpen')}</button>}
    </div>
    {children}
    {name !== null && <div className="diagnosis-performance-nav diagnosis-ranking-controls">
      <label><span>{t('ability.target')}</span>
        <select value={name} onChange={event => selectTarget(event.target.value)}>
          {targets.map(target => <option key={target.name} value={target.name}>{target.name} · {formatAmount(target.amount)}</option>)}
        </select>
      </label>
      {selected && selected.units.length > 1 && <label><span>{t('diagnosis.targetInstance')}</span>
        <select value={unit?.actor ?? ''} onChange={event => { setActor(event.target.value === '' ? 'all' : Number(event.target.value)); setShowAll(false); }}>
          <option value="">{t('diagnosis.targetAllInstances')}</option>
          {selected.units.map((entry, index) => <option key={entry.actor} value={entry.actor}>
            {t('replay.addName', { name: selected.name, number: index + 1 })} · {formatEventTimeTenths(entry.firstHit)}
          </option>)}
        </select>
      </label>}
    </div>}
    {failed ? <p role="status" className="muted">{t('diagnosis.targetUnavailable')}{' '}
      <button type="button" className="btn" onClick={() => setRetry(retry + 1)}>{t('diagnosis.retry')}</button>
    </p> : pending ? <p role="status" className="muted diagnosis-loading">{t('diagnosis.targetLoading')}</p>
        : ready ? <TargetFacts detail={selected} instance={instance?.data ?? null} single={single} roster={availableRoster ?? []} focus={focus}
          showAll={showAll} toggle={() => setShowAll(!showAll)} />
          : <p className="muted">{t('diagnosis.targetEmpty')}</p>}
  </section>;
}

function TargetFacts({ detail, instance, single, roster, focus, showAll, toggle }: {
  detail: TargetDetail;
  instance: Breakdown | null;
  single: TargetDetail['units'][number] | undefined;
  roster: readonly PlayerRef[];
  focus: TargetFocusSummary | null;
  showAll: boolean;
  toggle: () => void;
}) {
  const amount = instance?.total ?? detail.damageTaken;
  const firstHit = single?.firstHit ?? detail.units[0]?.firstHit;
  const killed = detail.units.filter(unit => unit.death !== null).length;
  const death = single?.death;
  const contributions = instance ? instance.rows.flatMap(row => row.key.kind === 'unit' && row.key.unit.kind === 'player'
    ? [{ player: row.key.unit.actorId, amount: row.amount }] : []) : detail.byPlayer;
  const details = new Map(contributions.map(row => [row.player, row.amount]));
  const showFocus = single !== undefined && !detail.isBoss && !detail.sharesBossHp;
  const firstFocused = showFocus ? single.firstFocusedHit : null;
  const times = new Map(showFocus ? single.focusByPlayer?.map(row => [row.player, row.firstFocusedHit]) : []);
  const players = new Map([...detail.roster, ...(instance?.roster ?? []), ...(single ? roster : [])].map(player => [player.actorId, player]));
  const ids = new Set(single ? [...players.keys(), ...details.keys(), ...times.keys()] : details.keys());
  const rows = [...ids].map(player => ({ player, amount: details.get(player) ?? 0 }))
    .sort((a, b) => b.amount - a.amount || a.player - b.player);
  const limit = 8;
  return <>
    <dl className="diagnosis-totals diagnosis-target-totals">
      <div><dt>{t('target.damageTaken')}</dt><dd>{formatAmount(amount)}</dd></div>
      <div><dt>{t('diagnosis.targetFirstHit')}</dt><dd>{firstHit === undefined ? '—' : formatEventTimeTenths(firstHit)}</dd></div>
      {showFocus && <div><dt>{t('diagnosis.focusBaseline')}</dt><dd>{firstFocused == null ? '—' : formatEventTimeMs(firstFocused)}</dd></div>}
      {showFocus && <div><dt>{t('diagnosis.focusCoverage')}</dt><dd>{times.size}/{rows.length}</dd></div>}
      <div><dt>{t('diagnosis.targetKill')}</dt><dd>{single
        ? death == null ? t('diagnosis.targetNoKill') : <>{formatEventTimeTenths(death)} · <span title={t('target.avgLifeHint')}>{formatSeconds(death - single.firstHit)}</span></>
        : `${killed}/${detail.units.length}`}</dd></div>
    </dl>
    {showFocus && <p className="muted diagnosis-note">{firstFocused == null ? t('diagnosis.focusMissing') : t('diagnosis.focusMethod')}
      {focus?.medianDamageDelay != null && <> · {t('diagnosis.focusMedian', { time: focusDelay(focus.medianDamageDelay) })}</>}
    </p>}
    {rows.length > 0 && <>
      <div className="diagnosis-table-scroll" tabIndex={0} role="region" aria-label={t('target.byPlayer')}>
        <table className="diagnosis-table">
          <thead><tr>
            <th scope="col">{t('diagnosis.member')}</th><th scope="col">{t('diagnosis.damageTotal')}</th>
            <th scope="col">{t('diagnosis.targetShare')}</th>
            {showFocus && <th scope="col">{t('diagnosis.switchDelay')}</th>}
          </tr></thead>
          <tbody>{rows.slice(0, showAll ? undefined : limit).map(row => (
            <TargetContributor key={row.player} row={row} player={players.get(row.player)} total={amount} showFocus={showFocus}
              delay={times.has(row.player) && firstFocused != null ? times.get(row.player)! - firstFocused : null} />
          ))}</tbody>
        </table>
      </div>
      {rows.length > limit && <button type="button" className="btn diagnosis-show-all" aria-expanded={showAll} onClick={toggle}>
        {showAll ? t('diagnosis.showLess') : t('diagnosis.showAll', { count: rows.length })}
      </button>}
    </>}
  </>;
}

export function focusDelay(ms: number) {
  return t('unit.seconds', { value: formatFixed(ms / 1000, 3) });
}

function TargetContributor({ row, player, total, showFocus, delay }: {
  row: PlayerAmount;
  player: PlayerRef | undefined;
  total: number;
  showFocus: boolean;
  delay: number | null;
}) {
  return <tr>
    <th scope="row">{player ? <PlayerName player={player} size={18} showRole /> : `#${row.player}`}</th>
    <td className="num" title={formatInteger(row.amount)}>{formatAmount(row.amount)}</td>
    <td className="num">{total > 0 ? formatPercent(row.amount / total * 100) : '—'}</td>
    {showFocus && <td className="num">{delay === null ? '—' : `+${focusDelay(delay)}`}</td>}
  </tr>;
}
