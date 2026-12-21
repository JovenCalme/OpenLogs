import { type CSSProperties, memo, useId } from 'react';
import type { PlayerRef, QuickOverview, Setup, SetupRow, SetupSnapshot } from '../../api/types';
import { currentDataGame } from '../../currentGame';
import { type EnchantInfo, type ItemInfo, type TalentLayout, enchantTable, itemTable, talentLayouts } from '../../gameData';
import { formatInteger } from '../../i18n/format';
import { type MessageKey, t, tAround } from '../../i18n/i18n';
import { localizeSpecName } from '../../i18n/specNames';
import { useApp } from '../../store';
import { snapshotLabel } from '../player/overview/StatsStrip';
import type { Table } from '../player/overview/gearModel';
import { type PlacedTree, placeTrees, rankSum } from '../player/overview/talentModel';
import { useGameTable } from '../player/overview/useGameTable';
import { PlayerIcon } from '../reports/PlayerName';
import { GearCell, TalentCell } from './SetupCells';
import { classColor } from './players';
import { type SetupGroup, commonSnapshot, setupGroups, talentColumns } from './setupTableModel';
import { TalentCheck } from './TalentCheck';
import { RetailTalentCheck } from './RetailTalentCheck';
import type { RetailScope } from './retailTalents';
import { useSetupTable } from './useSetupTable';

const SNAPSHOT_PHRASES: Record<SetupSnapshot['kind'], MessageKey> = {
  pullStart: 'setupTable.atPull',
  keyStart: 'setupTable.atKey',
  before: 'setupTable.before',
};

const RETAIL_HEADS: MessageKey[] = ['setupTable.classTalents', 'setupTable.heroTalents', 'setupTable.specTalents'];
const TALENT_WIDTHS: Record<Setup['game'], number[]> = { retail: [30, 13, 30], forever: [24, 24, 25] };
const PLAYER_WIDTH = 14;
const GEAR_WIDTH = 13;
const TREE_COLUMNS = 3;
const PLAYER_ICON = 34;

interface Tables {
  layouts: Record<string, TalentLayout> | null | undefined;
  items: Table<ItemInfo>;
  enchants: Table<EnchantInfo>;
}

interface Props {
  logId: string;
  fightIndex: number;
  whole: QuickOverview;
  groupSize?: number;
  retailReference?: RetailScope;
}

export const SetupPanel = memo(function SetupPanel({ logId, fightIndex, whole, groupSize, retailReference }: Props) {
  const game = currentDataGame();
  const { rows, failed } = useSetupTable(logId, fightIndex, whole);
  if (game !== 'retail' && game !== 'forever') return null;
  const answered = rows ? [...rows.values()] : [];
  if (rows && answered.every((row) => row.setup.kind === 'unsupported') && (game !== 'retail' || !retailReference)) return null;
  const common = commonSnapshot(answered);
  const summary = [t('setupTable.count', { count: whole.players.length }), ...(common ? [t(SNAPSHOT_PHRASES[common])] : [])].join(' · ');
  return (
    <section className="panel" aria-labelledby="setup-title">
      <div className="panel-head panel-head-ov setup-head">
        <h2 id="setup-title" className="h2">
          {t('setupTable.title')}
        </h2>
        {rows && <span className="panel-hint">{summary}</span>}
        {rows && <Legend game={game} />}
      </div>
      {failed ? (
        <p className="muted pad">{t('setupTable.failed')}</p>
      ) : !rows ? (
        <p className="muted pad">{t('report.loading')}</p>
      ) : (
        <Groups key={`${logId}:${fightIndex}`} groupSize={groupSize} retailReference={retailReference}
          players={whole.players} rows={rows} common={common} game={game} />
      )}
    </section>
  );
});

function Groups({ players, rows, common, game, groupSize, retailReference }: {
  players: PlayerRef[];
  rows: Map<number, SetupRow>;
  common: SetupSnapshot['kind'] | null;
  game: Setup['game'];
  groupSize?: number;
  retailReference?: RetailScope;
}) {
  const tables: Tables = {
    layouts: useGameTable(talentLayouts, game),
    items: useGameTable(itemTable, game),
    enchants: useGameTable(enchantTable, game),
  };
  return (
    <div className="setup-groups">
      {game === 'forever' && tables.layouts !== undefined && (
        <TalentCheck players={players} rows={rows} layouts={tables.layouts} groupSize={groupSize} />
      )}
      {game === 'retail' && retailReference && tables.layouts !== undefined && (
        <RetailTalentCheck players={players} rows={rows} layouts={tables.layouts} scope={retailReference} />
      )}
      {setupGroups(players, game, classNames([...rows.values()])).map((group) => (
        <GroupTable key={group.title} group={group} game={game} rows={rows} common={common} tables={tables} />
      ))}
    </div>
  );
}

function classNames(rows: SetupRow[]): Map<number, string> {
  const names = new Map<number, string>();
  for (const row of rows) if (row.className) names.set(row.actorId, row.className);
  return names;
}

function Legend({ game }: { game: Setup['game'] }) {
  const layouts = useGameTable(talentLayouts, game);
  if (layouts === undefined) return null;
  if (layouts === null) return <span className="po-legend">{t('setup.noTrees')}</span>;
  return (
    <span className="po-legend">
      {game === 'retail' && (
        <span className="po-legend-item">
          <span className="setup-legend-choice" aria-hidden="true" />
          {t('setupTable.choice')}
        </span>
      )}
      <span className="po-legend-item">
        <span className="num setup-legend-rank" aria-hidden="true">
          2
        </span>
        {t('setupTable.rankLegend')}
      </span>
    </span>
  );
}

interface GroupProps {
  group: SetupGroup;
  game: Setup['game'];
  rows: Map<number, SetupRow>;
  common: SetupSnapshot['kind'] | null;
  tables: Tables;
}

function GroupTable({ group, game, rows, common, tables }: GroupProps) {
  const titleId = useId();
  const talentHeads = game === 'forever' ? Array.from({ length: TREE_COLUMNS }, (_, index) => t('setupTable.tree', { n: index + 1 })) : RETAIL_HEADS.map((key) => t(key));
  return (
    <div className="setup-group">
      <h3 id={titleId} className="cap setup-group-title">
        {t(group.title)} <span className="num setup-group-count">{formatInteger(group.players.length)}</span>
      </h3>
      <table className="setup-table" aria-labelledby={titleId}>
        <colgroup>
          {[PLAYER_WIDTH, ...TALENT_WIDTHS[game], GEAR_WIDTH].map((width, index) => (
            <col key={index} style={{ width: `${width}%` }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            <th scope="col" className="cap">
              {t('setupTable.player')}
            </th>
            {talentHeads.map((head) => (
              <th key={head} scope="col" className="cap">
                {head}
              </th>
            ))}
            <th scope="col" className="cap">
              {t('setupTable.gear')}
            </th>
          </tr>
        </thead>
        <tbody>
          {group.players.map((player) => (
            <PlayerRow key={player.actorId} player={player} row={rows.get(player.actorId)} game={game} common={common} tables={tables} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface RowProps {
  player: PlayerRef;
  row: SetupRow | undefined;
  game: Setup['game'];
  common: SetupSnapshot['kind'] | null;
  tables: Tables;
}

function PlayerRow({ player, row, game, common, tables }: RowProps) {
  const focusPlayer = useApp((s) => s.focusPlayer);
  const setup = row?.setup.kind === 'logged' ? row.setup : null;
  const color = classColor(player.classToken);
  const subline = game === 'forever' ? row?.className : localizeSpecName(player.specName);
  const [ilvlBefore, ilvlAfter] = tAround('setupTable.itemLevel', 'ilvl');
  return (
    <tr style={{ '--setup-class': color } as CSSProperties}>
      <th scope="row">
        <div className="setup-player">
          <PlayerIcon player={player} size={PLAYER_ICON} />
          <span className="setup-player-text">
            <button type="button" className="setup-name" style={{ color }} onClick={() => void focusPlayer(player.actorId)}>
              {player.name}
            </button>
            {subline && <span className="setup-sub">{subline}</span>}
            {row?.itemLevel != null && (
              <span className="setup-sub">
                {ilvlBefore}
                <span className="num setup-ilvl">{formatInteger(row.itemLevel)}</span>
                {ilvlAfter}
              </span>
            )}
            {setup && setup.snapshot.kind !== common && <span className="setup-sub">{snapshotLabel(setup.snapshot)}</span>}
          </span>
        </div>
      </th>
      {setup ? (
        <>
          <TalentCells setup={setup} game={game} layouts={tables.layouts} />
          <GearCell setup={setup} game={game} gear={setup.gear} items={tables.items} enchants={tables.enchants} />
        </>
      ) : (
        <td colSpan={TREE_COLUMNS + 1} className="muted">
          {t('setupTable.noSetup')}
        </td>
      )}
    </tr>
  );
}

function TalentCells({ setup, game, layouts }: { setup: Setup; game: Setup['game']; layouts: Tables['layouts'] }) {
  const layout = setup.layoutKey === null ? undefined : layouts?.[String(setup.layoutKey)];
  if (!layout && layouts !== undefined && setup.talents.length > 0) {
    return (
      <td colSpan={TREE_COLUMNS} className="muted">
        {t('setup.talentPoints', { points: formatInteger(rankSum(setup.talents)) })}
      </td>
    );
  }
  // The table reads only the node order, so a unit grid is enough.
  const columns: (PlacedTree | null)[] = layout ? talentColumns(layout, placeTrees(layout, setup.talents, game, 1, 1).trees, game) : [];
  return Array.from({ length: TREE_COLUMNS }, (_, index) => <TalentCell key={index} tree={columns[index] ?? null} game={game} />);
}
