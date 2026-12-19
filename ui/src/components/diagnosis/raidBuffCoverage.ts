import type { RaidBuffEvidence } from '../../api/types';
import type { BuffRule } from './foreverBuffRules';

type Window = [number, number];
type Player = RaidBuffEvidence['players'][number];
type Aura = RaidBuffEvidence['auras'][number];
type Exposure = { name: string; covered: number; eligible: number; estimated: boolean };
const duration = (ranges: Window[]) => ranges.reduce((ms, [a, b]) => ms + b - a, 0);

function union(ranges: Window[]): Window[] {
  const result: Window[] = [];
  for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
    if (b <= a) continue;
    const prev = result.at(-1);
    if (prev && prev[1] >= a) prev[1] = Math.max(prev[1], b);
    else result.push([a, b]);
  }
  return result;
}

function overlap(windows: Window[], ranges: Window[]) {
  const merged = union(ranges);
  let ms = 0;
  for (const [start, end] of windows) {
    for (const [a, b] of merged) ms += Math.max(0, Math.min(end, b) - Math.max(start, a));
  }
  return ms;
}

function fullStacks(aura: Aura, count: number): Window[] {
  const changes = aura.stacks ?? [];
  return changes.flatMap(({ t, count: stacks }, i): Window[] => stacks >= count
    ? [[Math.max(t, aura.startMs), Math.min(changes[i + 1]?.t ?? aura.endMs, aura.endMs)]] : []);
}

function kind(mask: number) {
  if (mask === 1) return 'physical';
  if (mask > 1 && mask <= 126 && !(mask & 1)) return 'spell';
  return 'other';
}

function relevant(player: Player, rule: BuffRule) {
  const id = player.classId ?? 0;
  const { benefit } = rule;
  if (benefit === 'mana') return [2, 3, 5, 7, 8, 9, 11, 13].includes(id) || player.role === 'healer';
  if (rule.scope !== 'boss' && benefit === 'spell' && player.role === 'healer') return true;
  if (benefit === 'all' || benefit === 'defense') return true;
  if (benefit === 'ranged' && id !== 3) return false;
  if (benefit === 'melee' && ![1, 2, 4, 6, 7, 10, 11, 12].includes(id)) return false;
  if (rule.scope !== 'boss' && benefit === 'spell' && ![2, 5, 7, 8, 9, 10, 11, 13].includes(id) && id) return false;
  return player.damage.some(d => d.amount > 0 && matchesSchool(rule, d.school));
}

function matchesSchool(rule: BuffRule, school: number) {
  if (rule.schools?.length) return kind(school) !== 'other' && rule.schools.some(mask => (mask & school) !== 0);
  return kind(school) === (rule.benefit === 'spell' ? 'spell' : 'physical');
}

export function analyzeBuffs(pulls: RaidBuffEvidence[], rules: BuffRule[], alternatives: string[][] = []) {
  const damage = { physical: 0, spell: 0, other: 0 };
  const roster = pulls.flatMap(p => p.players);
  for (const { damage: hits } of roster) for (const hit of hits) damage[kind(hit.school)] += hit.amount;
  const total = damage.physical + damage.spell + damage.other;
  const rows = rules.map(rule => {
    const altKeys = alternatives.find(keys => keys.includes(rule.key)) ?? [];
    const altIds = new Set(rules.filter(r => altKeys.includes(r.key)).flatMap(r => r.ids));
    const candidates = new Set<string>(), sources = new Set<string>();
    const targets = new Map<string, Exposure>();
    let eligible = 0, covered = 0, maxed = 0, combined = 0, affected = 0, absent = 0;
    let partyPair: string[] | undefined;
    const seenIds = new Set<number>();
    let missingWeaponAura = false;
    let observed = false, stackEvidence = false, bestGap = 0;
    const offensive = ['physical', 'melee', 'ranged', 'spell'].includes(rule.benefit);
    for (const pull of pulls) {
      const players = new Map(pull.players.map(p => [p.actor, p]));
      const providers = pull.players.filter(p => rule.providers.includes(p.classId ?? 0));
      for (const p of providers) candidates.add(p.name);
      const auras = pull.auras.filter(a => rule.ids.includes(a.spellId));
      if (rule.weaponImbue && !auras.length) missingWeaponAura = true;
      if (auras.some(a => a.stacks?.length)) stackEvidence = true;
      const casts = pull.casts.filter(c => rule.ids.includes(c.spellId) || rule.castIds?.includes(c.spellId));
      observed ||= casts.length > 0 || auras.length > 0;
      for (const { source, spellId } of [...auras, ...casts]) {
        seenIds.add(spellId);
        const player = players.get(source);
        if (player && rule.providers.includes(player.classId ?? 0)) sources.add(player.name);
      }
      if (!providers.length && !auras.length && !casts.length && pull.players.length && pull.players.every(p => p.classId)) absent++;
      const recipients = pull.players.filter(p => relevant(p, rule));
      if (offensive) for (const p of recipients) for (const hit of p.damage) {
        if (matchesSchool(rule, hit.school)) affected += hit.amount;
      }
      const units = rule.castOnly ? [] : rule.scope === 'boss' ? pull.bosses.filter(b => b.damageTaken > 0) : recipients;
      for (const unit of units) {
        const windows = union(('alive' in unit ? unit.alive : unit.active).map(([a,b]) => [Math.max(0,a), Math.min(b,pull.durationMs)]));
        const time = duration(windows);
        if (!time) continue;
        const applied = auras.filter(a => a.target === unit.actor);
        const ranges = applied.map((a): Window => [a.startMs, a.endMs]);
        const uptime = overlap(windows, ranges);
        if (rule.maxStacks) maxed += overlap(windows, applied.flatMap(a => fullStacks(a, rule.maxStacks!)));
        if (altIds.size) combined += overlap(windows, pull.auras.filter(a => a.target === unit.actor && altIds.has(a.spellId))
          .map(a => [a.startMs, a.endMs]));
        eligible += time;
        covered += uptime;
        const tank = 'role' in unit && unit.role === 'tank';
        const priorityRecipient = 'role' in unit && (rule.benefit === 'mana' || rule.benefit === 'spell' ? unit.role === 'healer' || unit.role === 'damage' : tank);
        const t = targets.get(unit.name) ?? { name: unit.name, eligible: 0, covered: 0, estimated: false };
        t.estimated ||= applied.some(a => a.estimated);
        t.eligible += time;
        t.covered += uptime;
        targets.set(unit.name, t);
        if (rule.scope === 'party' && priorityRecipient && uptime < time * .8 && providers.length && time - uptime > bestGap) {
          const provider = providers.find(p => auras.some(a => a.source === p.actor)) ?? providers[0];
          if (provider.actor !== unit.actor) {
            bestGap = time - uptime;
            partyPair = [unit.name, provider.name];
          }
        }
      }
    }
    const share = offensive && total ? affected / total : null;
    const deploymentOnly = observed && !covered && rule.scope !== 'boss' && rule.castIds?.length;
    const ratio = eligible && !deploymentOnly && !missingWeaponAura ? covered / eligible : null;
    const substitute = combined > covered ? combined / eligible : null;
    const gap = ratio == null ? 0 : 1 - (substitute ?? ratio);
    // Rank review items only; this is not an estimate of DPS gained.
    const weight = rule.optional ? (observed ? .35 : .04) : 1;
    const priority = gap * (share ?? .35) * weight * (rule.scope === 'party' ? .5 : 1);
    const icons = rule.castIds ?? rule.ids;
    const spellId = icons.findLast(id => seenIds.has(id)) ?? icons[0];
    return { rule, spellId, estimated: [...targets.values()].some(t => t.estimated), stackEvidence, observed, share, ratio, eligible, covered, maxed, substitute, altKeys, priority, absent, partyPair,
      candidates: [...candidates], sources: [...sources],
      targets: [...targets.values()].sort((a,b) => a.covered / a.eligible - b.covered / b.eligible) };
  }).sort((a,b) => b.priority - a.priority);
  // EasyRaid's single-provider choices apply to a specific lineup, never a union of rosters.
  const get = (key: string) => rows.find(r => r.rule.key === key);
  const raid = pulls.length === 1 && get('elements') ? roster : [];
  const one = (id: number) => raid.filter(p => p.classId === id).length === 1;
  const armor = get('faerieFire');
  const curse = one(9) && damage.physical + damage.spell > 0 && armor?.ratio != null
    ? damage.physical > damage.spell && (armor.substitute ?? armor.ratio) < .8 ? 'recklessness' : 'elements'
    : null;
  const windfury = get('windfury');
  const plans = {
    curse,
    singlePaladin: one(2),
    singleShaman: one(7),
    needsWindfury: !!windfury && raid.some(p => p.classId !== 11 && (p.role === 'tank' || relevant(p, windfury.rule))),
  };
  const playerClasses = new Map<string, number | null>();
  for (const p of roster) {
    const prior = playerClasses.get(p.name);
    if (prior === undefined || p.classId != null) playerClasses.set(p.name, p.classId ?? prior ?? null);
  }
  return { damage, total, rows, pulls: pulls.length, plans, playerClasses };
}

export type BuffAnalysis = ReturnType<typeof analyzeBuffs>;
export type BuffRow = BuffAnalysis['rows'][number];
