import type { FightRow, PlayerRef, SetupRow, TalentPick } from '../../api/types';
import type { TalentLayout } from '../../gameData';
import talentSpells from '../auras/talentSpellIds.json';
import snapshot from './retailBuilds.json';
import traitDefinitions from './retailTraitDefinitions.json';

export type RetailSnapshot = typeof snapshot;

export type RetailScope =
  | { kind: 'mythicPlus'; level: number; bracket: 'standard' | 'high' }
  | { kind: 'raid'; difficulty: 'normal' | 'heroic' | 'mythic' };

export interface RetailComparison {
  code: string;
  hero: string;
  popularity: string;
  url: string;
  picks: TalentPick[];
  changes: { name: string; actual: number; expected: number }[] | null;
  points: number | null;
}

interface Build {
  code: string;
  hero: string;
  popularity: string;
  url: string;
  picks?: number[][];
}

export function retailScope(row: FightRow, fights: FightRow[]): RetailScope | undefined {
  const key = row.run?.key ?? (row.runIndex === null ? null : fights.find(fight => fight.index === row.runIndex)?.run?.key);
  if (key) {
    const level = key.keystoneLevel;
    if (Number.isInteger(level) && level >= 7) {
      return { kind: 'mythicPlus', level, bracket: level >= 25 ? 'high' : 'standard' };
    }
    return undefined;
  }
  if (row.run || row.runIndex !== null || row.combat || row.encounterId <= 0) return undefined;
  switch (row.difficulty) {
    case 14: return { kind: 'raid', difficulty: 'normal' };
    case 15: return { kind: 'raid', difficulty: 'heroic' };
    case 16:
    case 233: return { kind: 'raid', difficulty: 'mythic' };
    default: return undefined;
  }
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function decodeSpecId(code: string): number | undefined {
  const [a, b, c, d] = [...code.slice(0, 4)].map(ch => ALPHABET.indexOf(ch));
  if (code.length < 4 || a < 0 || b < 0 || c < 0 || d < 0) return undefined;
  // The in-game import format writes an 8-bit version, then the 16-bit specialization ID, low bits first.
  return (a | (b << 6) | (c << 12) | (d << 18)) >>> 8;
}

export function indexRetail(data: RetailSnapshot) {
  const builds = new Map<string, Build>();
  for (const build of data.builds) {
    const [, , , , , mode, , bracket] = new URL(build.url).pathname.split('/');
    builds.set(`${mode}:${bracket}:${decodeSpecId(build.code)}`, build);
  }
  return builds;
}

const bundledBuilds = indexRetail(snapshot);

const spells: Readonly<Record<string, number | undefined>> = talentSpells.retail;
// TraitNodeEntry.csv for the bundled Retail build maps displayed definitions to logged entry IDs.
const definitions: Readonly<Record<string, readonly number[] | undefined>> = traitDefinitions.definitions;

interface Selection extends TalentPick {
  name: string;
  maxRank: number;
  kind: 'single' | 'tiered' | 'choice';
}

function getSelections(layout: TalentLayout) {
  return [...layout.trees, ...layout.hero].flatMap(tree => tree.nodes.flatMap(node =>
    node.entries.map(entry => ({ node: node.id, entry: entry.id, rank: 0, name: entry.name, maxRank: entry.maxRank, kind: node.kind }))));
}

function referenceSelections(build: Build, entries: Selection[]): Selection[] | undefined {
  if (!build.picks?.length) return undefined;
  const selected = new Map<number, Selection>();
  const usedNodes = new Set<number>();
  for (const [definition, rank, spell] of build.picks) {
    const direct = entries.filter(entry => definitions[definition]?.includes(entry.entry));
    const candidates = direct.length || !spell ? direct : entries.filter(entry => spells[entry.entry] === spell);
    if (candidates.length !== 1 || !Number.isInteger(rank) || rank < 1) return undefined;
    const entry = candidates[0];
    if (usedNodes.has(entry.node)) return undefined;
    usedNodes.add(entry.node);
    // Archon reports the total spent in an Apex node. The log stores its tier entries individually.
    const tiers = entry.kind === 'tiered' ? entries.filter(tier => tier.node === entry.node) : [entry];
    let remaining = rank;
    for (const tier of tiers) {
      const portion = Math.min(tier.maxRank, remaining);
      if (portion > 0) selected.set(tier.entry, { ...tier, rank: portion });
      remaining -= portion;
    }
    if (remaining > 0) return undefined;
  }
  return [...selected.values()];
}

export function validateRetail(input: unknown, catalog: RetailSnapshot, layouts: Record<string, TalentLayout>): RetailSnapshot {
  const { date, builds } = input as RetailSnapshot;
  if (typeof date !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(date) || date < catalog.date ||
      new Date(date).toISOString().slice(0, 10) !== date || !Array.isArray(builds) || builds.length !== catalog.builds.length) {
    throw new Error('Invalid Retail snapshot');
  }
  const byUrl = new Map(builds.map(build => [build.url, build]));
  return { date, builds: catalog.builds.map(base => {
    const build = byUrl.get(base.url);
    const spec = decodeSpecId(base.code);
    if (!build || !spec || !layouts[spec] || typeof build.code !== 'string' ||
        !/^[A-Za-z0-9+/]{30,512}$/.test(build.code) || decodeSpecId(build.code) !== spec ||
        typeof build.hero !== 'string' || !build.hero.trim() || build.hero.length > 80 ||
        typeof build.popularity !== 'string' || !/^\d+(\.\d+)?%$/.test(build.popularity) || Number(build.popularity.slice(0, -1)) > 100 ||
        !Array.isArray(build.picks) || build.picks.length < 40 || build.picks.length > 120 ||
        !build.picks.every(p => Array.isArray(p) && p.length === 3 && p.every(n => Number.isSafeInteger(n) && n > 0))) {
      throw new Error('Invalid Retail build');
    }
    const layout = layouts[spec];
    const selected = referenceSelections(build, getSelections(layout));
    if (!selected || layout.hero.filter(tree => tree.nodes.some(node => selected.some(e => e.node === node.id))).length !== 1) {
      throw new Error('Incompatible Retail talents');
    }
    return { url: base.url, code: build.code, hero: build.hero, popularity: build.popularity, picks: build.picks };
  }) };
}

export function compareRetail(player: PlayerRef, setup: SetupRow['setup'] | undefined, layout: TalentLayout | undefined, scope: RetailScope, builds = bundledBuilds): RetailComparison | undefined {
  const specId = setup?.kind === 'logged' && setup.game === 'retail' ? setup.layoutKey ?? player.specId : player.specId;
  const key = scope.kind === 'raid'
    ? `raid:${scope.difficulty}:${specId}`
    : `mythic-plus:${scope.bracket === 'high' ? 'high-keys' : '10'}:${specId}`;
  const build = builds.get(key);
  if (!build) return undefined;
  const { code, hero, popularity, url } = build;
  const entries = layout ? getSelections(layout) : [];
  const selected = referenceSelections(build, entries);
  if (!selected || !layout) return { code, hero, popularity, url, picks: [], changes: null, points: null };

  const picks: TalentPick[] = selected.map(({ node, entry, rank }) => ({ node, entry, rank }));
  const heroTree = layout.hero.find(tree => tree.nodes.some(node => selected.some(entry => entry.node === node.id)));
  const heroChoice = heroTree && layout.heroChoices?.find(choice => choice.tree === heroTree.id);
  if (heroChoice) picks.push({ node: heroChoice.node, entry: heroChoice.entry, rank: 1 });
  if (setup?.kind !== 'logged' || setup.game !== 'retail' || !setup.talents.length) {
    return { code, hero, popularity, url, picks, changes: null, points: null };
  }
  const logged = new Map(setup.talents.map(pick => [pick.entry, pick]));
  const entryIndex = new Map(entries.map(entry => [entry.entry, entry]));
  // A logged talent from another layout build means a point count could understate the difference.
  if (setup.talents.some(pick => entryIndex.get(pick.entry)?.node !== pick.node
      && !layout.heroChoices?.some(choice => choice.node === pick.node && choice.entry === pick.entry))) {
    return { code, hero, popularity, url, picks, changes: null, points: null };
  }
  const wanted = new Map(selected.map(entry => [entry.entry, entry.rank]));
  const changes = entries.flatMap(entry => {
    const actual = logged.get(entry.entry)?.rank ?? 0;
    const expected = wanted.get(entry.entry) ?? 0;
    return actual === expected ? [] : [{ name: entry.name, actual, expected }];
  });
  const missing = changes.reduce((sum, change) => sum + Math.max(change.expected - change.actual, 0), 0);
  const extra = changes.reduce((sum, change) => sum + Math.max(change.actual - change.expected, 0), 0);
  return { code, hero, popularity, url, picks, changes, points: Math.max(missing, extra) };
}
