import type { ForeverRaidInfo } from './api/types';
import { foreverRaidClientSpell, foreverRaidClientSpellIds, raidEncounterSpells, raidReportSpells } from './foreverRaidClientSpells';
import iconManifest from './foreverRaidIconManifest.json';
import { foreverRaidSupplementSpell, foreverRaidSupplementSpells } from './foreverRaidSupplement';

const ASSETS = `${import.meta.env.BASE_URL}forever-assets/`;

type RaidKind = ForeverRaidInfo['kind'];
type SpellEntry = { raid: RaidKind; name: string; nameEn?: string; en: string; zh: string };

/** Names and icon IDs checked against the zhCN Forever 1.60.1.71346 CASC. */
const SPELLS: Readonly<Record<number, SpellEntry>> = {
  15847: { raid: 'onyxiasLair', name: '龙尾扫击', nameEn: 'Tail Sweep', zh: '击退首领背后锥形范围内的敌人。', en: 'Damages and knocks back enemies in a cone behind the boss.' },
  17086: { raid: 'onyxiasLair', name: '吐息', nameEn: 'Breath', zh: '', en: '' },
  18435: { raid: 'onyxiasLair', name: '火息术', nameEn: 'Flame Breath', zh: '对首领正前方锥形范围造成火焰伤害。', en: 'Deals fire damage in a frontal cone.' },
  18500: { raid: 'onyxiasLair', name: '龙翼攻击', nameEn: 'Wing Buffet', zh: '对首领正前方锥形范围造成伤害并击退。', en: 'Damages and knocks back enemies in a frontal cone.' },
  1269585: { raid: 'hyjalSummit', name: '惊惧尖啸', zh: '荒野之王恐惧附近玩家。', en: 'The Wild King fears nearby players.' },
  1269603: { raid: 'hyjalSummit', name: '重度撕裂', zh: '荒野之王使目标流血并降低其受到的治疗。', en: 'The Wild King causes a bleed and reduces healing received.' },
  1271351: { raid: 'hyjalSummit', name: '月光印记', zh: '阿娜拉·寒风施加周期性奥术伤害，印记消失时留下坍缩星辰。', en: 'Anara Chillwind applies periodic arcane damage. A collapsing star forms when it ends.' },
  1271352: { raid: 'hyjalSummit', name: '晦暗印记', zh: '阿娜拉·寒风施加周期性暗影伤害，印记消失时留下会牵引玩家的虚空。', en: 'Anara Chillwind applies periodic shadow damage. A void that pulls players in forms when it ends.' },
  1272446: { raid: 'hyjalSummit', name: '永恒羁绊', zh: '建立共享生命值的羁绊。', en: 'Shares health with Sylvestris Dusksong.' },
  1289927: { raid: 'hyjalSummit', name: '复苏之雾', zh: '老暮暗潜伏者在附近时，周期性恢复最大生命值。', en: 'Periodically restores health while Old Gloomlurker is nearby.' },
  1293889: { raid: 'hyjalSummit', name: '晶化', zh: '长者敏德雷尔被冻结时，更容易受到火焰伤害。', en: 'Freezes Elder Minderel in place and makes him vulnerable to fire.' },
  1293989: { raid: 'hyjalSummit', name: '奇点', zh: '阿娜拉·寒风制造奇点，牵引并伤害附近敌人。', en: 'Anara Chillwind creates a singularity that pulls in and damages nearby enemies.' },
  1294510: { raid: 'hyjalSummit', name: '王者定罪', zh: '荒野之王降低自己受到的伤害。', en: 'The Wild King reduces incoming damage.' },
  1298874: { raid: 'hyjalSummit', name: '皇家蔑视', zh: '荒野之王提高自己造成的伤害与急速。', en: 'The Wild King increases his damage and haste.' },
};

export function foreverRaidSpell(spellId: number): SpellEntry | undefined {
  const curated = SPELLS[spellId] ?? foreverRaidSupplementSpell(spellId);
  const client = foreverRaidClientSpell(spellId);
  if (!curated) return client;
  return !curated.nameEn && client?.nameEn ? { ...curated, nameEn: client.nameEn } : curated;
}

export function foreverRaidSpells(raid: RaidKind, encounterIds: readonly number[] = []): number[] {
  const ids = [
    ...Object.keys(SPELLS).map(Number).filter((id) => SPELLS[id].raid === raid),
    ...foreverRaidSupplementSpells(raid),
    ...foreverRaidClientSpellIds(raid),
  ];
  if (raid === 'onyxiasLair' || encounterIds.length === 0) return ids;
  const encounterSpells = new Set(encounterIds.flatMap((id) => [
    ...(raidEncounterSpells[id] ?? []),
    ...(raidReportSpells[id] ?? []).map(({ spellId }) => spellId),
  ]));
  return ids.filter((id) => encounterSpells.has(id));
}

export function foreverSpellImage(spellId: number): string | null {
  const hasLocalImage = Object.hasOwn(iconManifest.spells, spellId) || SPELLS[spellId] || foreverRaidSupplementSpell(spellId);
  return hasLocalImage ? `${ASSETS}spells/${spellId}.webp` : null;
}

export function foreverBossPortrait(encounterId: number): string | null {
  return encounterId === 1084 ? `${ASSETS}portraits/onyxia.webp` : null;
}

export const onyxiaMap = `${ASSETS}maps/onyxias-lair.webp`;
export const dustwallowMap = `${ASSETS}maps/dustwallow-marsh-explored.webp`;
