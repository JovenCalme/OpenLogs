import { useEffect, useId, useLayoutEffect, useState } from 'react';
import type { GroupedRow, LogView } from '../../api/types';
import { formatAmount, formatInteger } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import type { RaidSection } from '../../pulls/raidSections';
import { useApp } from '../../store';
import { RaidDeathTable } from '../deaths/RaidDeathTable';
import { reviewFirst } from '../diagnosis/performance';
import { RaidKickTable } from '../interrupts/InterruptsTab';
import { RaidMetricTable } from '../reports/RaidMetricTable';
import type { RaidSummaryPngRow } from './exportPng';
import { memberReviews } from './memberReviews';
import { raidReports, type RaidReports } from './raidReports';

const tabs = [
  ['damage', 'tabs.damageDone'], ['healing', 'tabs.healing'], ['taken', 'tabs.damageTaken'],
  ['deaths', 'tabs.deaths'], ['interrupts', 'kicks.interrupts'], ['dispels', 'kicks.dispels'],
] as const;
type Metric = typeof tabs[number][0];
type Props = Pick<RaidSection, 'roster' | 'bosses'> & {
  log: LogView;
  name?: string;
  onReviews?: (rows: RaidSummaryPngRow[] | undefined) => void;
};

function Ranking({ data, metric, order, bosses }: { data: RaidReports; metric: Metric; order: string; bosses: Props['bosses'] }) {
  const direction = order === 'asc' ? 1 : -1;
  if (metric === 'deaths') {
    const byPlayer = [...data.deaths.byPlayer].sort((a, b) => direction * (a.deaths - b.deaths));
    const names = new Map(bosses.flatMap(boss => boss.pulls.map(pull => [pull.index, boss.name] as const)));
    return <RaidDeathTable report={{ ...data.deaths, byPlayer }} pullNames={names} />;
  }
  if (metric === 'interrupts' || metric === 'dispels') {
    const key = metric === 'interrupts' ? 'interruptRows' : 'dispelRows';
    const rows = [...data.kicks[key]].sort((a, b) => direction * (a.count - b.count));
    return <RaidKickTable kind={metric} report={{ ...data.kicks, [key]: rows }} />;
  }
  const breakdown = data[metric];
  const performance = metric === 'taken' ? undefined : data.performance[metric];
  const member = (row: GroupedRow) => row.key.kind === 'unit' && row.key.unit.kind === 'player'
    ? performance?.get(row.key.unit.actorId) : undefined;
  const ranks = new Map(breakdown.rows.map((row, i) => [row, i + 1]));
  const rows = [...breakdown.rows].sort((a, b) => order === 'review'
    ? reviewFirst(member(a), member(b)) : direction * (a.amount - b.amount));
  return <RaidMetricTable tab={metric} breakdown={{ ...breakdown, rows }} performance={performance} ranks={ranks} />;
}

export function RaidRankings({ roster, bosses, log, name, onReviews }: Props) {
  const [excluded, setExcluded] = useState<Set<number>>(new Set());
  const [metric, setMetric] = useState<Metric>('damage');
  const [orders, setOrders] = useState<Partial<Record<Metric, string>>>({});
  const order = orders[metric] ?? 'desc';
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ log: LogView; key: string; data: RaidReports | null }>();
  const opening = useApp(s => s.opening);
  const includeOverkill = useApp(s => s.includeOverkill);
  const id = useId();
  const killed = new Set<number>();
  const indices = new Set<number>();
  for (const boss of bosses) {
    for (const pull of boss.pulls) {
      if (pull.status !== 'kill') continue;
      killed.add(boss.encounterId);
      if (!excluded.has(boss.encounterId)) indices.add(pull.index);
    }
  }
  const selected = [...killed].filter(id => !excluded.has(id)).length;
  const fights = [...indices].sort((a, b) => a - b).join(',');
  const key = [fights, includeOverkill, retry].join(':');
  const data = result?.log === log && result.key === key ? result.data : undefined;
  useLayoutEffect(() => {
    if (!onReviews || !name) return;
    const scope = t('raidSummary.selectedKills', { name, count: indices.size });
    if (!fights) onReviews([]);
    else if (data === undefined) onReviews(undefined);
    else if (!data) onReviews([{ title: scope, lines: [t('raid.rankings.incomplete')] }]);
    else onReviews(memberReviews(data.performance, scope));
  }, [data, fights, indices.size, name, onReviews]);

  useEffect(() => {
    if (!fights || opening) return;
    let stale = false;
    const timer = setTimeout(() => {
      void raidReports(log.id, fights.split(',').map(Number), includeOverkill, () => stale || Boolean(useApp.getState().opening))
        .then(data => { if (!stale) setResult({ log, key, data }); })
        .catch(() => { if (!stale) setResult({ log, key, data: null }); });
    }, 120);
    return () => { stale = true; clearTimeout(timer); };
  }, [log, fights, includeOverkill, opening, key]);

  const message = !killed.size ? 'raid.rankings.noKills' : !selected ? 'raid.rankings.none'
    : data === undefined ? 'raid.rankings.loading' : 'raid.rankings.incomplete';
  const diagnostic = metric === 'damage' || metric === 'healing';
  const reviewCount = (tab: Metric) => data && (tab === 'damage' || tab === 'healing')
    ? [...data.performance[tab].values()].filter(row => row.needsReview).length : 0;

  function toggle(id: number) {
    const next = new Set(excluded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExcluded(next);
  }

  return <>
    <details className="panel raid-roster">
      <summary>{t('raid.roster')}</summary>
      {killed.size > 0 && <div className="raid-selection">
        <span className="muted">{t('raid.rankings.hint')}</span>
        <button type="button" className="btn" disabled={selected === killed.size} onClick={() => setExcluded(new Set())}>{t('raid.rankings.all')}</button>
        <button type="button" className="btn" disabled={!selected} onClick={() => setExcluded(killed)}>{t('raid.rankings.clear')}</button>
      </div>}
      <ul>
        {roster.map(({ id, name, extra }) => {
          const kill = killed.has(id);
          return <li key={id}>
            <label>
              <input type="checkbox" aria-label={name} disabled={!kill} checked={kill && !excluded.has(id)} onChange={() => toggle(id)} />
              {name}{extra && <small>{t('raid.extraBoss')}</small>}
            </label>
            <span className={kill ? 'raid-roster-kill' : 'muted'}>
              {t(kill ? 'status.kill' : bosses.some(boss => boss.encounterId === id) ? 'raid.attempted' : 'raid.unrecorded')}
            </span>
          </li>;
        })}
      </ul>
    </details>
    <section className="panel raid-rankings" aria-label={t('raid.rankings.title')}>
      <header>
        <h3>{t('raid.rankings.title')}</h3>
        <span className="muted" aria-live="polite">{t('raid.rankings.scope', { selected, total: killed.size, count: indices.size })}</span>
      </header>
      <div className="raid-ranking-tabs">
        <div className="tabs" role="tablist" aria-label={t('raid.rankings.title')}>
          {tabs.map(([tab, label], i) => {
            const count = reviewCount(tab);
            return <button type="button" role="tab" id={id + tab} key={tab} aria-controls={id}
              className={metric === tab ? 'tab on' : 'tab'} aria-selected={metric === tab}
              tabIndex={metric === tab ? 0 : -1} onClick={() => setMetric(tab)}
              onKeyDown={event => {
                const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: tabs.length - 1 }[event.key];
                if (next === undefined) return;
                event.preventDefault();
                const target = tabs[(next + tabs.length) % tabs.length][0];
                setMetric(target);
                document.getElementById(id + target)?.focus();
              }}>
              {t(label)}{count > 0 && <span className="diagnosis-count">{t('diagnosis.reviewCount', { count })}</span>}
            </button>;
          })}
        </div>
        <div className="diagnosis-ranking-controls">
          <label>{t('diagnosis.rankingOrder')}
            <select value={order} onChange={event => setOrders({ ...orders, [metric]: event.currentTarget.value })}>
              <option value="desc">{t(diagnostic ? 'diagnosis.rankingRate' : 'raid.rankings.desc')}</option>
              {diagnostic && <option value="review">{t('diagnosis.rankingReviewFirst')}</option>}
              <option value="asc">{t('raid.rankings.asc')}</option>
            </select>
          </label>
        </div>
      </div>
      <div role="tabpanel" id={id} aria-labelledby={id + metric} className="raid-ranking-results" key={metric + order + key}>
        {data ? <>
          {metric !== 'deaths' && metric !== 'interrupts' && metric !== 'dispels' &&
            <div className="raid-ranking-total">
              {t('raid.rankings.total')} <span className="num">{formatInteger(data[metric].total)}</span>
              {metric === 'damage' && data.raidVehicleDamage > 0 && <>
                {' · '}{t('report.raidVehicleDamage', { amount: formatAmount(data.raidVehicleDamage) })}
                {data.vehicleDominant && <> · {t('raid.rankings.vehicleDominant')}</>}
              </>}
            </div>}
          <Ranking data={data} metric={metric} order={order} bosses={bosses} />
        </> : <div role="status" className="muted pad">{t(message)}{' '}
          {data === null && <button type="button" className="btn" onClick={() => setRetry(retry + 1)}>{t('view.retry')}</button>}
        </div>}
      </div>
    </section>
  </>;
}
