import { useId, useMemo, useState } from 'react';
import type { PlayerOverview, PlayerRef, SetupRow } from '../../api/types';
import { useGameTable } from '../player/overview/useGameTable';
import { talentLayouts, type TalentLayout } from '../../gameData';
import { formatInteger } from '../../i18n/format';
import { t, type MessageKey } from '../../i18n/i18n';
import { TalentTrees } from '../player/overview/TalentTrees';
import { classColor } from './players';
import { IN_DESKTOP_APP } from '../../build';
import { useArchonBuilds } from './useArchonBuilds';
import { compareTalents, type TalentPlan } from './talentComparison';

const CONTENT = [
  [5, 'talentCheck.dungeon'],
  [10, 'talentCheck.barrow'],
  [20, 'talentCheck.hyjal'],
] as const satisfies readonly (readonly [number, MessageKey])[];

const FILTERS = [
  ['all', 'prep.all'],
  ['different', 'talentCheck.different'],
  ['match', 'talentCheck.match'],
  ['unknown', 'talentCheck.unknown'],
] as const satisfies readonly (readonly [string, MessageKey])[];
type Filter = typeof FILTERS[number][0];
type Comparison = NonNullable<ReturnType<typeof compareTalents>>;

interface Props {
  players: PlayerRef[];
  rows: Map<number, SetupRow>;
  layouts: Record<string, TalentLayout> | null;
  groupSize?: number;
}

function planName(index: number): string {
  return index === 0 ? t('talentCheck.main') : t('talentCheck.alternative', { n: index });
}

function allocation(points: number[]): string {
  return points.map(formatInteger).join(' / ');
}

function deviation(plan: TalentPlan): string {
  return plan.points > 0 ? t('talentCheck.points', { count: plan.points }) : t('talentCheck.match');
}

export function TalentCheck({ players, rows, layouts, groupSize }: Props) {
  const titleId = useId();
  const [filter, setFilter] = useState<Filter>('all');
  const [expanded, setExpanded] = useState<number | null>(null);
  const content = useContentSize(groupSize, players.length);
  const { size } = content;
  const update = useArchonBuilds(layouts);
  const members = useMemo(() => players.map((player) => {
    const row = rows.get(player.actorId);
    const layoutKey = row?.setup.kind === 'logged' ? row.setup.layoutKey : null;
    const layout = layoutKey === null ? undefined : layouts?.[layoutKey];
    const comparison = compareTalents(player, row, layout, size, update.builds);
    const closest = comparison?.plans[comparison.closest];
    const points = closest?.points ?? -1;
    const status: Exclude<Filter, 'all'> = points > 0 ? 'different' : points === 0 ? 'match' : 'unknown';
    return { player, layoutKey, comparison, closest, points, status };
  }).sort((a, b) => b.points - a.points || a.player.name.localeCompare(b.player.name)), [players, rows, layouts, size, update.builds]);
  const counts = { all: members.length, different: 0, match: 0, unknown: 0 };
  for (const member of members) counts[member.status]++;
  const visible = filter === 'all' ? members : members.filter((member) => member.status === filter);
  return (
    <section className="talent-check" aria-labelledby={titleId}>
      <ReferenceHeader update={update} id={titleId} content={content} onChange={() => setExpanded(null)} />
      <div className="filters">
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" className={filter === key ? 'pill on' : 'pill'}
            aria-pressed={filter === key} onClick={() => setFilter(key)}>
            {t(label)} {formatInteger(counts[key])}
          </button>
        ))}
      </div>
      {visible.length > 0 ? (
        <div className="talent-check-scroll">
          <table className="talent-check-table">
            <thead>
              <tr>
                <th scope="col">{t('setupTable.player')}</th>
                <th scope="col">{t('talentCheck.specialization')}</th>
                <th scope="col">{t('talentCheck.allocation')}</th>
                <th scope="col">{t('talentCheck.closest')}</th>
              </tr>
            </thead>
            {visible.map(({ player, layoutKey, comparison, closest, status }) => {
              const open = expanded === player.actorId;
              const controlId = titleId + '-' + player.actorId;
              const color = classColor(player.classToken);
              return (
                <tbody key={player.actorId}>
                  <tr>
                    <th scope="row">
                      {closest ? (
                        <button type="button" className="setup-name talent-check-player" style={{ color }} aria-expanded={open}
                          aria-controls={open ? controlId : undefined} onClick={() => {
                            setExpanded(open ? null : player.actorId);
                          }}>
                          <span aria-hidden="true">{open ? '▾' : '▸'}</span> {player.name}
                        </button>
                      ) : <span style={{ color }}>{player.name}</span>}
                    </th>
                    {comparison && closest ? (
                      <>
                        <td>{comparison.tree}{layoutKey === 11 && player.role && ' · ' + t(`player.role.${player.role}`)}</td>
                        <td className="num">{allocation(comparison.actual)} → {allocation(closest.expected)}</td>
                        <td>
                          <span className={'talent-check-status talent-check-' + status}>{deviation(closest)}</span>
                          {' '}{planName(comparison.closest)}
                        </td>
                      </>
                    ) : (
                      <td colSpan={3} className="muted">{t('talentCheck.reason')}</td>
                    )}
                  </tr>
                  {open && comparison && (
                    <tr>
                      <td colSpan={4} id={controlId} className="talent-check-details">
                        <PlanDetails key={comparison.closest} comparison={comparison} layoutKey={layoutKey} color={color} />
                      </td>
                    </tr>
                  )}
                </tbody>
              );
            })}
          </table>
        </div>
      ) : <p className="muted talent-check-note">{t('talentCheck.empty')}</p>}
    </section>
  );
}

function useContentSize(groupSize: number | undefined, count: number) {
  const [chosen, setChosen] = useState<number | null>(null);
  const known = groupSize === 5 || groupSize === 10 || groupSize === 20 || groupSize === 40;
  const estimate = count <= 5 ? 5 : count <= 10 ? 10 : 20;
  return { size: chosen ?? (known ? Math.min(groupSize, 20) : estimate), estimated: !known && chosen === null, setChosen };
}

function ReferenceHeader({ id, content, onChange, update }: {
  update: ReturnType<typeof useArchonBuilds>;
  id: string;
  content: ReturnType<typeof useContentSize>;
  onChange?: () => void;
}) {
  return (
    <>
      <div className="talent-check-head">
        <h3 className="h2" id={id}>{t('talentCheck.title')}</h3>
        <label>
          {t('talentCheck.content')}
          <select value={content.size} onChange={(event) => {
            content.setChosen(Number(event.currentTarget.value));
            onChange?.();
          }}>
            {CONTENT.map(([value, key]) => <option key={value} value={value}>{t(key)}</option>)}
          </select>
        </label>
        {content.estimated && <span className="muted">{t('talentCheck.estimated')}</span>}
        {IN_DESKTOP_APP && update.status !== 'bundled' && (
          <button type="button" className="pill" disabled={update.status === 'updating'} onClick={update.refresh}>
            {t('archon.refresh')}
          </button>
        )}
      </div>
      <p className="muted talent-check-note">
        <span role="status">{t(`archon.${update.status}`, { date: update.date })}</span>
        {' · '}{t('talentCheck.note')}
      </p>
    </>
  );
}

export function PlayerTalentReference({ overview, groupSize }: { overview: PlayerOverview; groupSize?: number }) {
  const titleId = useId();
  const content = useContentSize(groupSize, overview.roster.length);
  const layouts = useGameTable(talentLayouts, 'forever');
  const { player, setup } = overview;
  const layout = setup.kind === 'logged' && setup.layoutKey !== null ? layouts?.[setup.layoutKey] : undefined;
  const update = useArchonBuilds(layouts);
  if (layouts === undefined || setup.kind !== 'logged') return null;
  const comparison = compareTalents(player, overview, layout, content.size, update.builds);
  return (
    <section className="talent-check player-talent-reference" aria-labelledby={titleId}>
      <ReferenceHeader update={update} id={titleId} content={content} />
      {comparison ? (
        <PlanDetails key={content.size + '-' + comparison.closest} comparison={comparison} layoutKey={setup.layoutKey} color={classColor(player.classToken)} />
      ) : <p className="muted talent-check-note">{t('talentCheck.reason')}</p>}
    </section>
  );
}

function PlanDetails({ comparison, layoutKey, color }: {
  comparison: Comparison;
  layoutKey: number | null;
  color: string;
}) {
  const [active, onSelect] = useState(comparison.closest);
  const selected = comparison.plans[active] ?? comparison.plans[comparison.closest];
  return (
    <div className="talent-check-plan-details">
      <div className="filters">
        {comparison.plans.map((plan, index) => (
          <button type="button" key={index} className={active === index ? 'pill on' : 'pill'}
            aria-pressed={active === index} onClick={() => onSelect(index)}>
            <strong>{planName(index)}{plan.popularity && ' · ' + plan.popularity}</strong>
            <span>{allocation(plan.expected)} · {deviation(plan)}</span>
          </button>
        ))}
      </div>
      {selected.changes.length > 0 && (
        <div>
          <h4 className="cap">{t('talentCheck.changes')}</h4>
          <ul className="plain talent-check-changes">
            {selected.changes.map(({ name, actual, expected }, index) => (
              <li key={index}>{name} <span className={expected > actual ? 'talent-check-add num' : 'talent-check-remove num'}>{actual} → {expected}</span></li>
            ))}
          </ul>
        </div>
      )}
      <TalentTrees key={active} reference game="forever" talents={selected.picks} layoutKey={layoutKey} color={color} />
    </div>
  );
}
