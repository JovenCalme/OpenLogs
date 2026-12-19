import type { DataGame, PlayerRef, PreparationPull, PreparationSnapshot, QuickOverview } from '../../api/types';
import data from '../../../../crates/openlogs-gamedata/data/preparation.json';
import { sortedRoster } from './players';

export const kinds = ['flask', 'elixir', 'food', 'weapon', 'other'] as const;
export type Kind = typeof kinds[number];
export type Game = DataGame;
export interface Definition {
  kind: Kind;
  name: string;
  nameEn?: string;
  itemId?: number;
  description?: string;
  supplemental?: boolean;
}
export interface Catalogue {
  auras: Record<number, Definition>;
  enchants: Record<number, Definition>;
}
export const catalogues = data as Record<Game, Catalogue>;
export interface Effect extends Definition {
  spellId?: number;
  enchantId?: number;
  hand?: 'mainHand' | 'offHand';
  fromEarlierLog?: boolean;
  opening: boolean;
  firstMs?: number;
  seenAgainAtMs?: number;
  lostMs?: number;
  coverage?: number;
}
export type Check = 'present' | 'absent' | 'unknown' | 'optional';
export type Category = 'alchemy' | 'flask' | 'elixir' | 'food' | 'weapon';
const combinedCategories: readonly Category[] = ['alchemy', 'food', 'weapon'];
const separateCategories: readonly Category[] = ['flask', 'elixir', 'food', 'weapon'];

export function preparationCategories(game: Game) {
  return game === 'forever' ? separateCategories : combinedCategories;
}

const isAlchemy = (kind: Kind) => kind === 'flask' || kind === 'elixir';
export interface PreparationRow {
  player: PlayerRef;
  effects: Record<Kind, Effect[]>;
  checks: Record<Category, Check>;
  missing: boolean;
  unknown: boolean;
  lost: boolean;
}

function auraEvidence(snapshot: PreparationSnapshot, duration: number, catalogue: Catalogue) {
  const grouped = new Map<number, [number, number][]>();
  for (const id of snapshot.auraIds ?? []) if (catalogue.auras[id]) grouped.set(id, []);
  for (const { spellId, startMs, endMs } of snapshot.intervals) {
    const start = Math.max(0, startMs);
    const end = Math.min(endMs, duration);
    if (end <= start || !catalogue.auras[spellId]) continue;
    const spans = grouped.get(spellId) ?? [];
    spans.push([start, end]);
    grouped.set(spellId, spans);
  }
  const effects: Record<Kind, Effect[]> = { flask: [], elixir: [], food: [], weapon: [], other: [] };
  for (const [spellId, spans] of grouped) {
    const def = catalogue.auras[spellId];
    const merged: [number, number][] = [];
    for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
      const last = merged.at(-1);
      if (last && start <= last[1]) last[1] = Math.max(last[1], end);
      else merged.push([start, end]);
    }
    const opening = Boolean(snapshot.auraIds?.includes(spellId)) || merged[0]?.[0] === 0;
    // A snapshot proves presence, not duration. Do not fabricate an interval
    // between the pull and a later reapplication, or assume a 100% uptime.
    const measurable = merged.length > 0 && (!opening || merged[0][0] === 0);
    const active = merged.reduce((ms, [start, end]) => ms + end - start, 0);
    effects[def.kind].push({
      ...def, spellId, opening, firstMs: opening ? 0 : merged[0]?.[0],
      seenAgainAtMs: opening && isAlchemy(def.kind) ? merged.find(([start]) => start > 0)?.[0] : undefined,
      coverage: measurable ? 100 * active / duration : undefined,
      lostMs: merged.find(([, end]) => end < duration)?.[1],
    });
  }
  return effects;
}

export function inspectPreparation(player: PlayerRef, snapshot: PreparationSnapshot, duration: number, game: Game): PreparationRow {
  const catalogue = catalogues[game];
  const effects = auraEvidence(snapshot, duration, catalogue);
  if (game === 'forever') {
    const addPrior = (id: number, kind: Kind) => {
      const def = catalogue.auras[id];
      if (def?.kind !== kind) return;
      const recorded = effects[kind].find(effect => effect.spellId === id);
      if (recorded?.opening) return;
      if (recorded) {
        if (isAlchemy(kind)) recorded.seenAgainAtMs = recorded.firstMs;
        recorded.opening = true;
        recorded.firstMs = 0;
        recorded.fromEarlierLog = true;
        recorded.coverage = undefined;
      } else {
        effects[kind].push({ ...def, spellId: id, opening: true, firstMs: 0, fromEarlierLog: true });
      }
    };
    if (snapshot.priorFlask && !effects.flask.some(effect => effect.opening)) addPrior(snapshot.priorFlask, 'flask');
    for (const id of snapshot.priorTimedBuffs ?? []) {
      const kind = catalogue.auras[id]?.kind;
      if (kind === 'elixir' || kind === 'other' || kind === 'food') addPrior(id, kind);
    }
  }
  for (const weapon of snapshot.weapons ?? []) {
    const id = weapon.temporaryEnchantId;
    if (id <= 0 || !weapon.itemId) continue;
    const def = catalogue.enchants[id] ?? { kind: 'weapon' as const, name: '#' + id };
    effects.weapon.push({ ...def, enchantId: id, hand: weapon.slot, opening: true });
  }
  const check = (items: Effect[], known: boolean): Check =>
    items.some(item => item.opening) ? 'present' : known ? 'absent' : 'unknown';
  const known = snapshot.auraIds != null && snapshot.atMs != null;
  // In Pandaria, weapon imbues occupy the shaman enchant slot. Other
  // classes may have independent effects (e.g. rogue poison auras).
  const recorded = effects.weapon.some(item => item.opening);
  const optional = game === 'pandaria' && player.classId != null && player.classId !== 7 && !recorded;
  const checks: PreparationRow['checks'] = {
    alchemy: check([...effects.flask, ...effects.elixir], known),
    flask: check(effects.flask, known),
    elixir: check(effects.elixir, known),
    food: check(effects.food.filter(item => !item.supplemental), known),
    weapon: optional ? 'optional' : check(effects.weapon, Boolean(snapshot.weapons?.some(w => w.slot === 'mainHand' && w.itemId > 0))),
  };
  const categories = preparationCategories(game);
  return {
    player, effects, checks,
    missing: categories.some(key => checks[key] === 'absent'),
    unknown: categories.some(key => checks[key] === 'unknown'),
    lost: kinds.some(kind => effects[kind].some(item => item.lostMs != null)),
  };
}

export function preparationRows(overview: QuickOverview, game: Game) {
  const roster = sortedRoster(overview);
  return (overview.preparation ?? []).map((pull: PreparationPull) => {
    const byPlayer = new Map(pull.players.map(p => [p.player, p]));
    return roster.flatMap(player => {
      const snapshot = byPlayer.get(player.actorId);
      return snapshot ? [inspectPreparation(player, snapshot, pull.durationMs, game)] : [];
    });
  });
}

export function summarize(rows: PreparationRow[]) {
  const missing = rows.filter(row => row.missing).length;
  const lost = rows.filter(row => row.lost).length;
  const unknown = rows.filter(row => row.unknown).length;
  return { missing, lost, unknown, total: rows.length };
}
