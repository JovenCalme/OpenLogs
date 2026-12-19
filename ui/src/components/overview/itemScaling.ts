import type { DataGame, GearItem } from '../../api/types';

type Rows<T> = Readonly<Record<number, T>>;
type Allocation = readonly [stat: number, value: number, socketMultiplier: number];
type ItemRow = readonly [
  quality: number, baseLevel: number, inventory: number, armor: number, weaponCurve: number,
  speedMs: number, variance: number, allocations: readonly Allocation[], baseSockets: number,
];

export interface ScalingTable {
  build: string;
  items: Rows<ItemRow>;
  budget: Rows<readonly (readonly number[])[]>;
  armorTotal: Rows<readonly number[]>;
  armorQuality: Rows<readonly number[]>;
  shield: Rows<readonly number[]>;
  armorLocation: Rows<readonly number[]>;
  weapon: readonly Rows<readonly number[]>[];
  ratings: Rows<readonly number[]>;
  stamina: Rows<readonly number[]>;
  socketCost: Rows<readonly number[]>;
}

export interface ScalingBonuses {
  bonus: Rows<{
    statChoices?: readonly number[];
    extraStats?: readonly (readonly [stat: number, value: number])[];
    quality?: number;
  }>;
}

const number = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 0 });
const labels: Rows<string> = {
  0: '法力值', 1: '生命值', 3: '敏捷', 4: '力量', 5: '智力', 6: '精神', 7: '耐力',
  12: '防御', 13: '躲闪', 14: '招架', 15: '格挡', 16: '近战命中', 17: '远程命中',
  18: '法术命中', 19: '近战爆击', 20: '远程爆击', 21: '法术爆击',
  31: '命中', 32: '爆击', 35: '韧性', 36: '急速', 37: '精准', 38: '攻击强度',
  39: '远程攻击强度', 40: '全能', 41: '法术治疗', 42: '法术伤害', 43: '每5秒恢复法力值',
  44: '护甲穿透', 45: '法术强度', 46: '生命值恢复', 47: '法术穿透', 48: '格挡值', 49: '精通',
  50: '护甲加成', 51: '火焰抗性', 52: '冰霜抗性', 53: '神圣抗性', 54: '暗影抗性',
  55: '自然抗性', 56: '奥术抗性', 57: 'PvP强度', 61: '加速', 62: '吸血',
  63: '闪避', 64: '永不磨损', 71: '敏捷、力量或智力', 72: '敏捷或力量',
  73: '敏捷或智力', 74: '力量或智力', 83: '物理伤害', 84: '神圣伤害', 85: '火焰伤害',
  86: '自然伤害', 87: '冰霜伤害', 88: '暗影伤害', 89: '奥术伤害',
};
const primaryIDs: Readonly<Record<string, number>> = { agility: 3, strength: 4, intellect: 5 };
const primaryChoices: Rows<readonly number[]> = { 71: [3, 4, 5], 72: [3, 4], 73: [3, 5], 74: [4, 5] };
const ratingStats = new Set([12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 40, 44, 49, 57, 61, 62, 63]);
const budgetSlots: Rows<number> = {
  1: 0, 4: 0, 5: 0, 7: 0, 15: 0, 17: 0, 20: 0, 25: 0,
  3: 1, 6: 1, 8: 1, 10: 1, 12: 1, 2: 2, 9: 2, 11: 2,
  14: 2, 16: 2, 23: 2, 13: 3, 21: 3, 22: 3, 28: 4,
};
const budgetQualities: Rows<number> = { 2: 0, 3: 1, 4: 2, 5: 2, 6: 2, 7: 1 };

function armorAmount(table: ScalingTable, level: number, quality: number, inventory: number, armor: number): number {
  if (armor === 6) return table.shield[level]?.[quality] ?? 0;
  if (!armor) return 0;
  const total = table.armorTotal[level]?.[armor - 1];
  const factor = table.armorQuality[level]?.[quality];
  const location = table.armorLocation[inventory === 20 ? 5 : inventory]?.[armor - 1];
  return Math.fround(Math.fround((total ?? 0) * (factor ?? 0)) * (location ?? 0));
}

function ratingCategory(inventory: number, weaponCurve: number): number {
  if (weaponCurve >= 0) return 1;
  if (inventory === 12) return 2;
  if (inventory === 2 || inventory === 11) return 3;
  return 0;
}

function itemLevelBudget(table: ScalingTable, level: number, quality: number, inventory: number, weaponCurve: number): number | undefined {
  const index = inventory === 26 ? (weaponCurve === 1 ? 3 : 0) : budgetSlots[inventory];
  return table.budget[level]?.[budgetQualities[quality]]?.[index];
}

/** Numeric tooltip lines for the logged item level, from the matching client tables. */
export function scaledStats(
  game: DataGame, item: GearItem, table: ScalingTable, primary?: string, bonuses?: ScalingBonuses,
): string[] {
  if (game !== 'retail' && game !== 'forever') return [];
  const row = table.items[item.itemId];
  if (!row || !Number.isInteger(item.itemLevel) || item.itemLevel <= 0) return [];
  const [baseQuality, baseLevel, inventory, armorClass, weaponCurve, speedMs, variance, allocations, baseSockets] = row;
  // Without the matching Infinite Realm GameTables, only verified fixed-budget base levels are used.
  if (game === 'forever' && item.itemLevel !== baseLevel) return [];
  const level = item.itemLevel;
  const adjustments = item.bonusIds?.map(id => bonuses?.bonus[id]).filter(entry => entry !== undefined) ?? [];
  const quality = adjustments.reduce((value, entry) => entry.quality ?? value, baseQuality);
  const armorQuality = quality === 7 ? 3 : quality;
  const lines: string[] = [];
  const armor = armorAmount(table, level, armorQuality, inventory, armorClass);
  if (armor > 0) lines.push(number.format(Math.round(armor)) + '护甲');
  if (speedMs > 0 && game === 'retail') {
    const dps = table.weapon[weaponCurve]?.[level]?.[armorQuality];
    if (dps && variance >= 0 && variance <= 2) {
      const average = dps * speedMs / 1000;
      const min = Math.floor(average * (1 - variance / 2));
      const max = Math.round(average * (1 + variance / 2));
      lines.push(number.format(min) + ' - ' + number.format(max) + '点伤害  速度 ' + (speedMs / 1000).toFixed(2));
      lines.push('（每秒伤害' + ((min + max) * 500 / speedMs).toFixed(1) + '点）');
    } else {
      lines.push('速度 ' + (speedMs / 1000).toFixed(2));
    }
  }

  const budget = itemLevelBudget(table, level, quality, inventory, weaponCurve);
  if (!budget) return lines;
  const category = ratingCategory(inventory, weaponCurve);
  const socketCost = table.socketCost[level]?.[0];
  const choices = adjustments.flatMap(entry => entry.statChoices ?? []);
  const extra = adjustments.flatMap(entry => entry.extraStats ?? []);
  const totals = new Map<number, number>();
  for (const [rawStat, allocation, socketMultiplier] of [...allocations, ...extra.map(([id, value]): Allocation => [id, value, 0])]) {
    const selected = rawStat === 24 || rawStat === 25 ? choices[rawStat - 24] : rawStat;
    if (selected === undefined) continue;
    const preferred = primaryIDs[primary?.toLowerCase() ?? ''];
    const stat = primaryChoices[selected]?.includes(preferred) ? preferred : selected;
    if (!labels[stat]) continue;
    if (socketMultiplier && socketCost === undefined) continue;
    if (game === 'forever' && baseSockets) continue;
    let multiplier = 1;
    if (game === 'retail' && (ratingStats.has(stat) || stat === 7)) {
      const value = (stat === 7 ? table.stamina : table.ratings)[level]?.[category];
      if (value === undefined) continue;
      multiplier = value;
    }
    const value = (allocation * budget * 0.0001 - socketMultiplier * (socketCost ?? 0)) * multiplier;
    if (value > 0) totals.set(stat, (totals.get(stat) ?? 0) + value);
  }
  const rank = (id: number) => id === 7 ? 1 : (primaryChoices[id] || id >= 3 && id <= 5) ? 0 : 2;
  for (const [id, value] of [...totals].sort(([a], [b]) => rank(a) - rank(b) || a - b)) {
    const amount = Math.round(value);
    if (amount) lines.push('+' + number.format(amount) + ' ' + labels[id]);
  }
  return lines;
}
