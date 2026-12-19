import type { ForeverRaidInfo } from './api/types';

type RaidKind = ForeverRaidInfo['kind'];
type SpellText = { name: string; nameEn: string; zh: string; en: string };
type RaidSpell = SpellText & { raid: RaidKind };

const ASSETS = `${import.meta.env.BASE_URL}forever-assets/`;

// SpellName, Spell and SpellMisc from zhCN Forever 1.60.1.71346. The IDs match
// the readable encounter abilities listed under Hyjal Summit in the 1.60.1 data.
const HYJAL_SPELLS: Readonly<Record<number, SpellText>> = {
  1263738: { name: '腐烂喷吐', nameEn: 'Rotting Spit', zh: '加拉里斯的酸液持续造成自然伤害。', en: "Gharalis's acid applies periodic Nature damage." },
  1268815: { name: '蜘蛛形态', nameEn: 'Spider Form', zh: '荒野之王化身蜘蛛荒野之神，并获得它的能力。', en: 'The Wild King takes the form of a spider Wild God and gains its abilities.' },
  1269045: { name: '梦境陨落', nameEn: 'Dreamfall', zh: '搅乱翡翠梦境，持续对全团造成自然伤害。', en: 'Disrupts the Emerald Dream, dealing periodic Nature damage to the raid.' },
  1269047: { name: '万灵之召', nameEn: 'Convoke the Spirits', zh: '周期性召唤荒野之灵。灵体接近敌人后会引爆。', en: 'Periodically summons Wild Spirits that approach enemies and explode.' },
  1269150: { name: '野性形态', nameEn: 'Wild Form', zh: '荒野之王变身，获得数位荒野之神的能力。', en: 'The Wild King transforms and gains abilities from several Wild Gods.' },
  1269532: { name: '同化', nameEn: 'Assimilation', zh: '魔法区域持续对站在其中的玩家造成自然伤害，并为荒野之王恢复等量生命值。', en: 'The pool deals periodic Nature damage to players inside and heals the Wild King for the same amount.' },
  1269934: { name: '苍穹之冠', nameEn: 'Crown of the Heavens', zh: '激活万灵之召、同化与梦境陨落，持续至战斗结束。', en: 'Activates Convoke the Spirits, Assimilation and Dreamfall for the rest of the encounter.' },
  1270498: { name: '灵魂束缚', nameEn: 'Soul Tether', zh: '卡斯里斯撕裂附近敌人的灵魂，并将破碎之魂拉向自己。', en: 'Kathris sunders nearby souls and draws the fragments back toward himself.' },
  1270643: { name: '不稳定的梦境', nameEn: 'Unstable Dream', zh: '翡翠梦境之力从尼苏斯体内流失，停止他的法力恢复。', en: "The Emerald Dream's power drains from Nythus, suppressing his mana regeneration." },
  1270648: { name: '无梦苏醒', nameEn: 'Dreamless Waking', zh: '尼苏斯从梦境醒来后陷入昏迷，受到的伤害提高。', en: 'Nythus wakes from the dream, becoming stunned and taking increased damage.' },
  1272794: { name: '艾露恩的赐福', nameEn: "Elune's Grace", zh: '降低希尔维斯翠丝受到的伤害。', en: 'Reduces the damage Sylvestris takes.' },
  1286114: { name: '星辰坠落', nameEn: 'Starfall', zh: '阿娜拉连续在随机玩家的位置召唤流星，造成范围奥术伤害。', en: 'Anara calls down a series of stars at random players, dealing Arcane damage around each impact.' },
  1287664: { name: '不稳定附身', nameEn: 'Unstable Possession', zh: '加拉里斯的躯体开始瓦解，同时提高其造成和受到的伤害。', en: 'As Gharalis decays, he deals and takes increased damage.' },
  1288388: { name: '月神瀑流', nameEn: 'Lunar Cascade', zh: '三颗流星坠向阿娜拉的位置，造成奥术伤害并击退范围内的玩家。', en: "Three stars strike Anara's location, dealing Arcane damage and knocking nearby players back." },
  1294620: { name: '恐惧光环', nameEn: 'Aura of Fear', zh: '卡斯里斯的光环使目标陷入恐惧。', en: "Kathris's aura fears affected targets." },
  1299171: { name: '天堂崩塌', nameEn: 'Heavenly Collapse', zh: '翡翠梦境崩塌，身处其中的玩家会立即死亡。', en: 'Players inside the Emerald Dream die when it collapses.' },
  1319611: { name: '翡翠静滞', nameEn: 'Emerald Stasis', zh: '借助翡翠梦境之力压制尼苏斯。', en: 'Subdues Nythus through the power of the Emerald Dream.' },
};

const ONYXIA_FIREBALL: SpellText = { name: '火球术', nameEn: 'Fireball', zh: '对目标周围的玩家造成范围火焰伤害。', en: 'Deals Fire damage to players around the target.' };
const BELLOWING_ROAR: SpellText = { name: '低沉咆哮', nameEn: 'Bellowing Roar', zh: '咆哮声使范围内的玩家陷入恐惧。', en: 'The roar fears players in range.' };
const ONYXIA_SPELLS: Readonly<Record<number, SpellText>> = {
  17646: { name: '召唤奥妮克希亚雏龙', nameEn: 'Summon Onyxia Whelp', zh: '召唤奥妮克希亚雏龙参战。', en: 'Summons an Onyxian whelp into the fight.' },
  17731: { name: '爆发', nameEn: 'Eruption', zh: '地面裂隙喷涌熔岩，对附近玩家造成火焰伤害。', en: 'Lava erupts from a fissure, dealing Fire damage to nearby players.' },
  18392: ONYXIA_FIREBALL,
  19633: { name: '击退', nameEn: 'Knock Away', zh: '用武器攻击目标并将其击退。', en: 'Strikes and knocks the target back.' },
  19983: { name: '顺劈斩', nameEn: 'Cleave', zh: '武器攻击同时命中主目标和附近玩家。', en: 'A weapon attack strikes the main target and nearby players.' },
  22686: BELLOWING_ROAR,
  1297001: { name: '熔岩喷射', nameEn: 'Lava Eruption', zh: '低沉咆哮触发的熔岩喷射效果。', en: 'A lava effect triggered by Bellowing Roar.' },
};

// Show companion client rows by their own ID when logged.
const ONYXIA_VARIANTS: Readonly<Record<number, SpellText>> = {
  1214028: BELLOWING_ROAR,
  1335330: { name: '火球术', nameEn: 'Fireball', zh: '火球术命中时一同触发的附加效果。', en: 'An additional effect triggered by Onyxia’s Fireball.' },
  1335338: { name: '吐息', nameEn: 'Breath', zh: '', en: '' },
};

export function foreverRaidSupplementSpell(id: number): RaidSpell | undefined {
  const hyjal = HYJAL_SPELLS[id];
  if (hyjal) return { raid: 'hyjalSummit', ...hyjal };
  const onyxia = ONYXIA_SPELLS[id] ?? ONYXIA_VARIANTS[id];
  return onyxia && { raid: 'onyxiasLair', ...onyxia };
}

export function foreverRaidSupplementSpells(raid: RaidKind): number[] {
  if (raid === 'hyjalSummit') return Object.keys(HYJAL_SPELLS).map(Number);
  if (raid === 'onyxiasLair') return Object.keys(ONYXIA_SPELLS).map(Number);
  return [];
}

/** Blackthorne's official Road to Eternity illustration, credited to Surfside 3D. */
export function foreverRaidSupplementPortrait(raid: RaidKind | undefined, encounterName: string): string | null {
  if (raid !== 'hyjalSummit') return null;
  const name = encounterName.trim().toLowerCase();
  return ['the wild king', '荒野之王', '荒野之王黑棘', 'wild king blackthorne'].includes(name)
    ? `${ASSETS}portraits/the-wild-king.webp`
    : null;
}
