import { useMemo, useState } from 'react';
import type { QuickOverview } from '../../api/types';
import { spellNameGameOf } from '../../currentGame';
import { formatEventTime, formatPercent } from '../../i18n/format';
import { locale, localizeChinese, t } from '../../i18n/i18n';
import { spellIcon } from '../../icons';
import { focusedPlayer, useApp } from '../../store';
import { AuraSpellCard } from '../auras/AuraSpellCard';
import { AuraTip, useAuraTip } from '../auras/AuraTip';
import { GameIcon } from '../GameIcon';
import { PlayerName } from '../reports/PlayerName';
import { useConsumableTooltip } from './itemTooltip';
import { ForeverElixirGuide } from './ForeverElixirGuide';
import { inspectPreparation, kinds, preparationCategories, preparationRows, summarize, type Category, type Check, type Effect, type Game, type Kind, type PreparationRow } from './preparationModel';
import type { SetRow } from './setOverviewModel';
import './preparation.css';

export function usePreparation(overview: QuickOverview) {
  const game = useApp(s => spellNameGameOf(s.log));
  return useMemo(() => {
    if (!game || !overview.preparation?.length) return null;
    const pulls = preparationRows(overview, game);
    const rows = pulls.flatMap((players, index) => players.map(row => ({ ...row, index })));
    return rows.length ? { game, rows, summary: summarize(rows) } : null;
  }, [game, overview]);
}

function description(effect: Effect) {
  if (locale === 'en-US' && effect.nameEn) return effect.nameEn;
  const stat = effect.kind === 'food' && effect.description?.match(/提高(?:了你的)?([^。，]+)(?:，持续[^。]+)?。$/)?.[1];
  return localizeChinese(stat ? effect.name + ' · ' + stat : effect.name);
}

function EffectTip({ effect, game }: { effect: Effect; game: Game }) {
  const lines = useConsumableTooltip(game, effect.itemId);
  const openingHint = effect.fromEarlierLog ? 'prep.priorHint' : effect.coverage == null
    ? effect.seenAgainAtMs == null ? 'prep.detailsHint' : 'prep.seenAgainHint'
    : 'prep.opening';
  return <>
    <strong>{description(effect)}</strong>
    {lines?.map((line, i) => <div key={i} className={'item-line ' + (line.tone ?? '')}>{localizeChinese(line.text)} {line.right && localizeChinese(line.right)}</div>)}
    {!lines && effect.description && <p className="hud-aura-tip-description">{localizeChinese(effect.description)}</p>}
    {lines === null && !effect.description && effect.spellId && <AuraSpellCard spellId={effect.spellId} name={description(effect)} game={game} buff />}
    <div className="hud-aura-tip-kind">
      {effect.itemId && <div>{t('prep.item', { id: effect.itemId })}</div>}
      {effect.spellId && <div>{t('prep.effect', { id: effect.spellId })}</div>}
      {effect.enchantId && <div>{t('prep.enchant', { id: effect.enchantId })}</div>}
      {effect.opening && <div>{t(openingHint)}</div>}
      {effect.coverage != null && <div>{t('auras.spellUptime', { value: formatPercent(effect.coverage) })}</div>}
    </div>
  </>;
}

function Buff({ effect, game }: { effect: Effect; game: Game }) {
  const { anchor, handlers, id } = useAuraTip();
  const name = description(effect);
  return <div className="prep-buff" tabIndex={0} {...handlers}>
    {effect.spellId && <GameIcon name={name} icon={spellIcon(effect.spellId)} size={18} />}
    <span>{effect.hand && <small>{t(`setup.slot.${effect.hand}`)} · </small>}{name}
      {effect.fromEarlierLog && <small className="muted"> {t('prep.prior')}</small>}
      {!effect.opening && effect.firstMs != null && <small className="prep-warning"> {t('prep.late', { time: formatEventTime(effect.firstMs) })}</small>}
      {effect.coverage != null && <small className="num"> {formatPercent(effect.coverage)}</small>}
      {effect.lostMs != null && <small className="prep-warning"> {t('prep.ended', { time: formatEventTime(effect.lostMs) })}</small>}
      {effect.seenAgainAtMs != null && <small className="muted"> {t('prep.seenAgain', { time: formatEventTime(effect.seenAgainAtMs) })}</small>}
    </span>
    {anchor && <AuraTip anchor={anchor} id={id}><EffectTip game={game} effect={effect} /></AuraTip>}
  </div>;
}

function isSeparateAlchemy(category: Category, game: Game) {
  return game === 'forever' && (category === 'flask' || category === 'elixir');
}

function openingStatus(check: Check) {
  if (check === 'absent') return <small className="prep-warning">{t('prep.missing')}</small>;
  if (check === 'unknown') return <small className="muted">{t('prep.unknown')}</small>;
  return null;
}

/** Opening evidence stays separate from aura lanes with measured uptime. */
export function PlayerOpeningBuffs() {
  const overview = useApp(s => s.overview);
  const actor = useApp(focusedPlayer);
  const game = useApp(s => spellNameGameOf(s.log));
  if (!game || actor == null || overview?.preparation?.length !== 1) return null;
  const pull = overview.preparation[0];
  const player = overview.players.find(p => p.actorId === actor);
  const snapshot = pull.players.find(p => p.player === actor);
  if (!player || !snapshot) return null;
  const row = inspectPreparation(player, snapshot, pull.durationMs, game);
  return <div className="prep-opening">
    <strong>{t('prep.title')}</strong>
    {preparationCategories(game).filter(key => key !== 'weapon').map(key => {
      const split = isSeparateAlchemy(key, game);
      const check = row.checks[key];
      const items = (key === 'alchemy' ? [...row.effects.flask, ...row.effects.elixir] : row.effects[key])
        .filter(effect => split || effect.opening);
      return <div key={key}>
        <span className="muted">{key === 'alchemy' ? t('prep.flask') + ' / ' + t('prep.elixir') : t(`prep.${key}`)}</span>
        {items.length > 0 && split && openingStatus(check)}
        {items.length ? items.map(effect => <Buff key={effect.spellId} effect={effect} game={game} />)
          : t(check === 'absent' ? 'prep.absent' : 'prep.unknown')}
        {key === 'food' && items.length > 0 && check === 'absent' && t('prep.noMeal')}
      </div>;
    })}
    {row.effects.other.filter(e => e.opening).map(e => <Buff key={e.spellId} effect={e} game={game} />)}
  </div>;
}

function Cell({ row, kind, game, diagnosis }: { row: PreparationRow; kind: Kind; game: Game; diagnosis?: boolean }) {
  const split = kind !== 'other' && isSeparateAlchemy(kind, game);
  const category = !split && (kind === 'flask' || kind === 'elixir') ? 'alchemy' : kind;
  const check = category === 'other' ? 'optional' : row.checks[category];
  const items = row.effects[kind];
  const guide = diagnosis && game === 'forever' && kind === 'elixir' && <ForeverElixirGuide row={row} />;
  if (!items.length) return <td className={check === 'absent' ? 'prep-warning' : 'muted'}>
    {check === 'present' || check === 'optional' ? '—' : t(check === 'absent' ? 'prep.absent' : 'prep.unknown')}
    {guide}
  </td>;
  return <td>
    {split ? openingStatus(check) : check === 'unknown' && <small className="muted">{t('prep.uncertain')}</small>}
    {kind === 'food' && check === 'absent' && items.some(e => e.supplemental) && <small className="prep-warning">{t('prep.noMeal')}</small>}
    {items.map(effect => <Buff key={effect.spellId ?? effect.hand} effect={effect} game={game} />)}
    {guide}
  </td>;
}

const filters = ['all', 'missing', 'lost', 'unknown'] as const;
type Filter = typeof filters[number] | Category;
type Props = { report: NonNullable<ReturnType<typeof usePreparation>>; attempts?: SetRow[]; diagnosis?: boolean };

export function PreparationPanel({ report, attempts, diagnosis }: Props) {
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [pull, setPull] = useState(-1);
  const { rows, game } = report;
  const categories = preparationCategories(game);
  const activeFilter = filters.some(key => key === filter) || categories.some(key => key === filter) ? filter : 'all';
  const multiple = Boolean(attempts && attempts.length > 1);
  const active = multiple && pull >= 0 && attempts?.[pull] ? rows.filter(row => row.index === pull) : rows;
  const columns = active.some(row => row.effects.other.length) ? kinds : kinds.filter(kind => kind !== 'other');
  const counts = { ...summarize(active), all: active.length };
  const stats = categories.map(key => {
    const known = active.filter(row => row.checks[key] === 'present' || row.checks[key] === 'absent').length;
    const have = active.filter(row => row.checks[key] === 'present').length;
    return { key, known, have, gaps: known - have };
  });
  const missing = stats.filter(stat => stat.gaps).sort((a, b) => b.gaps - a.gaps);
  const query = search.trim().toLowerCase();
  const shown = active.filter(row => {
    if (!row.player.name.toLowerCase().includes(query)) return false;
    if (activeFilter === 'all') return true;
    return activeFilter === 'missing' || activeFilter === 'unknown' || activeFilter === 'lost' ? row[activeFilter] : row.checks[activeFilter] === 'absent';
  });
  const number = (i: number) => attempts?.[i]?.view.n ?? i + 1;
  return <section className="panel prep" aria-labelledby="prep-title">
    <div className="panel-head panel-head-ov">
      <h2 className="h2" id="prep-title">{t(diagnosis ? 'prep.diagnosis' : 'prep.title')}</h2>
      <div className="prep-stats" title={t('prep.help')}>
        {stats.map(({ key, have, known }) => <span key={key}>{t(`prep.${key}`)} <b className="num">{known ? have + '/' + known : isSeparateAlchemy(key, game) ? t('prep.unknown') : '—'}</b></span>)}
      </div>
    </div>
    {diagnosis && <p className="prep-diagnosis">
      {missing.length ? t('prep.advice', { items: missing.map(s => t(`prep.${s.key}`) + ' ×' + s.gaps).join(' · ') })
        : t(stats.some(s => s.known) ? 'prep.noMissing' : 'prep.noEvidence')}
    </p>}
    <div className="prep-controls">
      <div className="filters">
        {filters.map(key => <button type="button" key={key} className={key === activeFilter ? 'pill on' : 'pill'}
          aria-pressed={key === activeFilter} onClick={() => setFilter(key)}>{t(`prep.${key}`)} {counts[key]}</button>)}
      </div>
      <select aria-label={t('prep.missingFor')} value={categories.find(key => key === activeFilter) ?? ''}
        onChange={e => setFilter((e.target.value || 'all') as Filter)}>
        <option value="">{t('prep.missingFor')}</option>
        {stats.map(({ key, gaps }) => <option key={key} value={key}>{t(`prep.${key}`)} · {gaps}</option>)}
      </select>
      {multiple && <select aria-label={t('prep.pullLabel')} value={pull} onChange={e => setPull(Number(e.target.value))}>
        <option value={-1}>{t('prep.allPulls')}</option>
        {attempts?.map((attempt, i) => <option key={attempt.pull.fightIndex} value={i}>{t('prep.pull', { n: number(i) })}</option>)}
      </select>}
      <input type="search" aria-label={t('prep.search')} placeholder={t('prep.search')} value={search} onChange={e => setSearch(e.target.value)} />
    </div>
    <div className="prep-scroll">
      <table>
        <thead><tr>
          {multiple && <th>{t('prep.pullLabel')}</th>}
          <th>{t('consumables.player')}</th>
          {columns.map(kind => <th key={kind}>{t(`prep.${kind}`)}</th>)}
        </tr></thead>
        <tbody>{shown.map(row => <tr key={row.index + '-' + row.player.actorId}>
          {multiple && <td className="num muted">#{number(row.index)}</td>}
          <th scope="row"><PlayerName player={row.player} size={18} showRole /></th>
          {columns.map(kind => <Cell key={kind} row={row} kind={kind} game={game} diagnosis={diagnosis} />)}
        </tr>)}</tbody>
      </table>
      {!shown.length && <p className="muted">{t('prep.none')}</p>}
    </div>
    <p className="muted prep-note">{t('prep.help')} · {t(game === 'forever' ? 'prep.foreverNote' : 'prep.note')} {game === 'pandaria' && t('prep.pandariaWeapon')} {t('prep.time')} {multiple && t('prep.counts')}</p>
  </section>;
}

export function PreparationOverview({ overview, attempts }: { overview: QuickOverview; attempts?: SetRow[] }) {
  const report = usePreparation(overview);
  return report && <PreparationPanel report={report} attempts={attempts} />;
}
