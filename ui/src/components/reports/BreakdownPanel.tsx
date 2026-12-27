import { type CSSProperties, type ReactNode, type Ref, useState } from 'react';
import type { Breakdown, BreakdownRow, Dimension, GroupedRow, PlayerRef } from '../../api/types';
import { formatScaled, formatShare } from '../../i18n/format';
import { type MessageKey, t } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { spellIcon } from '../../icons';
import { focusedPlayer, type MetricTab, useApp } from '../../store';
import { GameIcon, MonogramTile } from '../GameIcon';
import { rowLabel, rowPet, showOnlyLabel } from '../filters/labels';
import { NoMatch } from '../filters/NoMatch';
import { ReportPickers } from '../filters/ReportPickers';
import { RowsMenu } from '../filters/RowsMenu';
import { captionOf } from '../filters/sides';
import { classColor, gameClassColor } from '../overview/players';
import { AbsorbMarks, absorbNote } from './absorbMarks';
import { PlayerIcon, PlayerRoleIcon } from './PlayerName';
import { RankedHead, SideActions } from './ReportParts';
import { barWidth, rosterIndex } from './reportData';

interface RowsProps {
  tab: MetricTab;
  breakdown: Breakdown;
  title: string;
  unit: string;
  /** Numeric columns between the per-second column and Share. */
  extraColumns?: ExtraColumn[];
  /** The bar's fill; `undefined` keeps the plain fill (class-coloured for players). */
  fill?: (row: GroupedRow, barPct: number) => ReactNode | undefined;
  /** The total next to the bar; `undefined` keeps the plain number. */
  total?: (row: GroupedRow, text: string) => ReactNode | undefined;
  /**
   * Hover on the name and focus of the row preview what selecting it shows; `name` is the anchor, `row`
   * the row; `null` closes it.
   */
  onPreview?: (row: GroupedRow) => PreviewHandler | undefined;
  /** The id of the open popup that describes `row`. */
  describedBy?: (row: GroupedRow) => string | undefined;
}

interface Props extends RowsProps {
  hint?: string;
  sideExtras?: (row: GroupedRow) => ReactNode;
  /** Shown between the head and the rows (the target colour legend). */
  legend?: ReactNode;
  /** The element bar popups are placed in, and the open popup. */
  panelRef?: Ref<HTMLElement>;
  popup?: ReactNode;
}

export interface ExtraColumn {
  label: string;
  render: (row: GroupedRow) => ReactNode;
  /** With it, the column shows only when a row has a value. */
  hasValue?: (row: GroupedRow) => boolean;
  /** In px. */
  width?: number;
}

export type PreviewHandler = (name: HTMLElement | null, row: HTMLElement | null) => void;

const SIDE_ROWS = 7;
const SIDE_ICON = 36;
const COLUMN_WIDTH = 84;

/** The extra columns of the rows' grid, which reports.css lays out around the fixed ones. */
function extraGrid(columns: ExtraColumn[]): CSSProperties | undefined {
  if (columns.length === 0) return undefined;
  const widths = columns.map((column) => column.width ?? COLUMN_WIDTH);
  return {
    '--extra-columns': widths.map((w) => `${w}px`).join(' '),
    '--extra-width': `${widths.reduce((sum, w) => sum + w, 0)}px`,
    '--extra-count': widths.length,
  } as CSSProperties;
}
export const NOTHING_LOGGED: Record<MetricTab, MessageKey> = { damage: 'report.noDamage', healing: 'report.noHealing', taken: 'report.noDamageTaken' };

const keyOf = (row: BreakdownRow) => JSON.stringify(row.key);
const playerIdOf = (row: BreakdownRow) => (row.key.kind === 'unit' && row.key.unit.kind === 'player' ? row.key.unit.actorId : null);

export function BreakdownPanel(props: Props) {
  const { tab, breakdown, title, unit, hint, sideExtras, legend, panelRef, popup } = props;
  const scope = useApp((s) => s.scope);
  const showOnly = useApp((s) => s.showOnly);
  const focusPlayer = useApp((s) => s.focusPlayer);
  const hasPlayerPages = useApp((s) => s.view.kind !== 'set');
  const focused = useApp(focusedPlayer);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [splitDimension, setSplitDimension] = useState<Dimension | null>(null);
  const roster = rosterIndex(breakdown.roster);
  const selected = breakdown.rows.find((r) => keyOf(r) === selectedKey) ?? breakdown.rows[0];
  const splits = selected?.splits.filter((s) => breakdown.side.includes(s.dimension)) ?? [];
  const split = splits.find((s) => s.dimension === splitDimension) ?? splits[0];
  const playerPageOf = (row: BreakdownRow) => {
    const player = hasPlayerPages ? playerIdOf(row) : null;
    return player === focused ? null : player;
  };
  const selectedPlayer = selected ? playerPageOf(selected) : null;
  const narrowable = (row: BreakdownRow) => scope[breakdown.group].length === 0 && !(row.key.kind === 'ability' && row.key.rowKind === 'unmatched');
  const narrowTo = (row: BreakdownRow) => void showOnly(breakdown.group, row);
  const nameAction = (row: BreakdownRow) => {
    const player = playerPageOf(row);
    if (player !== null) return { run: () => void focusPlayer(player), opensPlayer: true };
    return narrowable(row) ? { run: () => narrowTo(row), opensPlayer: false } : undefined;
  };

  const { playerOf, icon, name, damageClassFill } = rowVisuals(tab, roster);
  const selectedSpec = localizeSpecName(selected ? playerOf(selected)?.specName : null);

  return (
    <div className="report-layout">
      <section className="panel report-main" aria-labelledby="breakdown-title" ref={panelRef}>
        <div className="panel-head panel-head-report breakdown-head">
          <div className="report-title">
            <h2 className="h2" id="breakdown-title">
              {title}
            </h2>
            {hint && <span className="report-hint">{hint}</span>}
            <ReportPickers tab={tab} />
          </div>
          <RowsMenu tab={tab} group={breakdown.group} />
        </div>
        {legend}
        {breakdown.rows.length === 0 ? (
          <NoMatch nothing={t(NOTHING_LOGGED[tab])} />
        ) : (
          <BreakdownRows {...props} roster={roster} interaction={{ selected, nameAction, choose: setSelectedKey }} />
        )}
        {popup}
      </section>
      {selected && (
        <aside className="panel report-side" aria-labelledby="breakdown-side-title">
          <div className="panel-head panel-head-side">
            {icon(selected, SIDE_ICON)}
            <div className="side-title">
              <h2 className="h2" id="breakdown-side-title">
                {name(selected)}
              </h2>
              <span className="side-sub">
                {selectedSpec && (
                  <>
                    {selectedSpec}
                    {' · '}
                  </>
                )}
                <span className="num value-text">{formatScaled(selected.amount)}</span>
                {' · '}
                <span className="num side-rate">
                  {formatScaled(selected.perSecond)} {unit}
                </span>
              </span>
            </div>
          </div>
          <SideActions
            showOnlyLabel={showOnlyLabel(selected)}
            onFocus={selectedPlayer !== null ? () => void focusPlayer(selectedPlayer) : undefined}
            playerName={rowLabel(selected)}
            onShowOnly={narrowable(selected) ? () => narrowTo(selected) : undefined}
          />
          {splits.length > 1 && (
            <div className="seg side-tabs" role="group" aria-label={t('breakdown.splitBy')}>
              {splits.map((s) => (
                <button key={s.dimension} type="button" className={s === split ? 'on' : undefined} aria-pressed={s === split} onClick={() => setSplitDimension(s.dimension)}>
                  {t(`breakdown.split.${s.dimension}`)}
                </button>
              ))}
            </div>
          )}
          {split ? <SplitList tab={tab} rows={split.rows} icon={icon} name={name} classFill={damageClassFill} /> : <p className="muted side-empty">{t('breakdown.nothingLeft')}</p>}
          {sideExtras?.(selected)}
        </aside>
      )}
    </div>
  );
}

function rowVisuals(tab: MetricTab, roster: Map<number, PlayerRef>) {
  const playerOf = (row: BreakdownRow) => {
    const unitRef = row.key.kind === 'unit' ? row.key.unit : null;
    return unitRef?.kind === 'player' ? roster.get(unitRef.actorId) : undefined;
  };

  const icon = (row: BreakdownRow, size?: number) => {
    const player = playerOf(row);
    if (player) return <PlayerIcon player={player} size={size} />;
    if (row.key.kind === 'ability') return <GameIcon name={rowLabel(row)} icon={spellIcon(row.spellId)} size={size} />;
    return <MonogramTile name={rowLabel(row)} size={size} />;
  };

  const damageClassFill = (row: BreakdownRow) => {
    const token = playerOf(row)?.classToken;
    return tab === 'damage' && row.amount > 0 && token ? gameClassColor(token, 'var(--faint)') : undefined;
  };

  const plainFill = (row: BreakdownRow, barPct: number) => {
    const player = playerOf(row);
    const fillColor = tab === 'damage' ? damageClassFill(row) : player && classColor(player.classToken);
    return (
      <span
        style={{ width: barWidth(barPct), background: fillColor }}
        className={fillColor ? (tab === 'damage' ? 'bar-fill-class' : undefined) : 'bar-fill-normal'}
        title={absorbNote(row, tab)}
      >
        <AbsorbMarks amount={row.amount} absorbed={row.absorbed} healAbsorbed={row.healAbsorbed} />
      </span>
    );
  };
  const name = (row: BreakdownRow) => {
    const player = playerOf(row);
    const pet = rowPet(row.key);
    return (
      <span className="player-name" style={player ? { color: classColor(player.classToken) } : undefined}>
        <span className="name-label" title={rowLabel(row)}>{rowLabel(row)}</span>
        {pet && <span className="ab-pet">{pet}</span>}
        {row.key.kind === 'ability' && row.key.rowKind === 'support' && <span className="rtag rtag-support">{t('report.supportTag')}</span>}
      </span>
    );
  };

  return { playerOf, icon, name, plainFill, damageClassFill };
}

interface RowInteraction {
  selected: GroupedRow | undefined;
  choose: (key: string) => void;
  nameAction: (row: GroupedRow) => { run: () => void; opensPlayer: boolean } | undefined;
}

/** Shared ranked rows for the fight report and the raid overview. */
export function BreakdownRows({
  tab, breakdown, title, unit, extraColumns = [], fill, total, onPreview, describedBy,
  interaction, roster = rosterIndex(breakdown.roster), rowClassName, ranks, showRoles,
}: RowsProps & {
  interaction?: RowInteraction;
  roster?: Map<number, PlayerRef>;
  showRoles?: boolean;
  rowClassName?: (row: GroupedRow) => string | undefined;
  ranks?: ReadonlyMap<GroupedRow, number>;
}) {
  const columns = extraColumns.filter((column) => !column.hasValue || breakdown.rows.some(column.hasValue));
  const grid = extraGrid(columns);
  const top = Math.max(0, ...breakdown.rows.map((r) => r.amount));
  const { playerOf, icon, name, plainFill } = rowVisuals(tab, roster);
  return (
    <div className="scroll-x">
      <div className="report-rows breakdown-rows" data-metric={tab} style={grid} role="group" aria-label={t('breakdown.rowsOf', { title })}>
        <RankedHead
          columns={[
            { label: t('report.rank') },
            { label: captionOf(tab, breakdown.group) },
            { label: title },
            { label: unit, end: true },
            ...columns.map((column) => ({ label: column.label, end: true })),
            { label: t('report.share'), end: true },
          ]}
        />
        {breakdown.rows.map((row, index) => {
          const barPct = top > 0 ? (row.amount / top) * 100 : 0;
          const amount = formatScaled(row.amount);
          const preview = onPreview?.(row);
          const onName = interaction?.nameAction(row);
          const role = showRoles && playerOf(row)?.role;
          const cells = (
            <>
              <span className="num rrow-rank">{ranks?.get(row) ?? index + 1}</span>
              {/* A mouse shortcut for the side panel's buttons: a control inside the row button would be nested interactive content. */}
              <span
                className={onName ? (onName.opensPlayer ? 'rrow-name rrow-name-link opens-player' : 'rrow-name rrow-name-link') : 'rrow-name'} data-spell-id={row.key.kind === 'ability' && !preview ? row.spellId : undefined} data-spell-name={rowLabel(row)}
                onClick={
                  onName
                    ? (event) => {
                        event.stopPropagation();
                        onName.run();
                      }
                    : undefined
                }
                onMouseEnter={preview && ((event) => preview(event.currentTarget, event.currentTarget.closest<HTMLElement>('.rrow')))}
                onMouseLeave={preview && (() => preview(null, null))}
              >
                {role && <PlayerRoleIcon role={role} />}
                {icon(row)}
                {name(row)}
              </span>
              <span className="rrow-bar">
                <span className="bar bar-lg" aria-hidden="true">
                  {fill?.(row, barPct) ?? plainFill(row, barPct)}
                </span>
                <span className="rrow-total num">{total?.(row, amount) ?? amount}</span>
              </span>
              <span className="rrow-metrics">
                <span className="rrow-metric" data-label={unit}>
                  <span className="num rrow-end">{formatScaled(row.perSecond)}</span>
                </span>
                {columns.map((column) => (
                  <span className="rrow-metric" data-label={column.label} key={column.label}>
                    {column.render(row)}
                  </span>
                ))}
                <span className="rrow-metric" data-label={t('report.share')}>
                  <span className="num rrow-share">{formatShare(row.share * 100)}</span>
                </span>
              </span>
            </>
          );
          if (!interaction) {
            const extra = rowClassName?.(row);
            return <div key={keyOf(row)} className={extra ? 'rrow rrow-static ' + extra : 'rrow rrow-static'}>{cells}</div>;
          }
          return (
            <button
              key={keyOf(row)}
              type="button"
              className={row === interaction.selected ? 'rrow rrow-sel' : 'rrow'}
              aria-pressed={row === interaction.selected}
              aria-describedby={describedBy?.(row)}
              onClick={() => {
                interaction.choose(keyOf(row));
                preview?.(null, null);
              }}
              onFocus={preview && ((event) => preview(event.currentTarget.querySelector<HTMLElement>('.player-name') ?? event.currentTarget, event.currentTarget))}
              onBlur={preview && (() => preview(null, null))}
              onKeyDown={preview && ((event) => event.key === 'Escape' && preview(null, null))}
            >
              {cells}
            </button>
          );
        })}
      </div>
    </div>
  );
}

interface SplitListProps {
  tab: MetricTab;
  rows: BreakdownRow[];
  icon: (row: BreakdownRow) => ReactNode;
  name: (row: BreakdownRow) => ReactNode;
  classFill: (row: BreakdownRow) => string | undefined;
}

function sideFill(row: BreakdownRow): string {
  if (row.amount < 0) return 'bar-fill-negative';
  return row.key.kind === 'ability' && row.key.rowKind === 'support' ? 'bar-fill-support' : 'bar-fill-normal';
}

function SplitList({ tab, rows, icon, name, classFill }: SplitListProps) {
  const shown = rows.slice(0, SIDE_ROWS);
  const rest = rows.slice(SIDE_ROWS);
  const restAmount = rest.reduce((sum, r) => sum + r.amount, 0);
  const top = Math.max(1, ...shown.map((r) => Math.abs(r.amount)));
  return (
    <div>
      {shown.map((row) => (
        <div key={keyOf(row)} className="side-row">
          <span>{icon(row)}</span>
          <span className="side-cell">
            <span className="side-label">{name(row)}</span>
            <span className="bar bar-thin" aria-hidden="true">
              <span className={sideFill(row)} style={{ width: barWidth((Math.abs(row.amount) / top) * 100), background: classFill(row) }} title={absorbNote(row, tab)}>
                <AbsorbMarks amount={row.amount} absorbed={row.absorbed} healAbsorbed={row.healAbsorbed} />
              </span>
            </span>
          </span>
          <span className={row.amount < 0 ? 'num side-amount side-amount-negative' : 'num side-amount'}>{formatScaled(row.amount)}</span>
          <span className="num side-share">{row.amount < 0 ? '' : formatShare(row.share * 100)}</span>
        </div>
      ))}
      {rest.length > 0 && (
        <div className="side-row side-row-other">
          <span />
          <span>{t('breakdown.other', { count: rest.length })}</span>
          <span className="num side-amount">{formatScaled(restAmount)}</span>
          <span />
        </div>
      )}
    </div>
  );
}
