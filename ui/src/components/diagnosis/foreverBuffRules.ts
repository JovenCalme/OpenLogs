export type BuffRule = {
  key: string;
  zh: string;
  en: string;
  scope: 'raid' | 'party' | 'boss';
  benefit: 'physical' | 'spell' | 'melee' | 'ranged' | 'mana' | 'all' | 'defense';
  providers: number[];
  /** Effect IDs used for observed coverage. */
  ids: number[];
  /** Related casts that do not establish coverage by themselves. */
  castIds?: number[];
  /** Periodic resource events cannot establish continuous aura coverage. */
  castOnly?: boolean;
  /** Extra attack damage and deployment do not establish weapon aura uptime. */
  weaponImbue?: boolean;
  faction?: 'Alliance' | 'Horde';
  optional?: boolean;
  /** Applicable spell-school bit masks. */
  schools?: number[];
  maxStacks?: number;
};

// EasyRaid Forever.lua and RaidStatus.lua establish the intended scope.
// Ranks and effect IDs are checked against Forever 1.60.1.71427 SpellName,
// SpellEffect, SkillLineAbility and SpellAuraOptions. Exclude trainer spells,
// item clones and NPC variants that happen to have the same localized name.
export const foreverBuffRules: BuffRule[] = [
  { key: 'fort', zh: '坚韧', en: 'Fortitude', scope: 'raid', benefit: 'all', providers: [5],
    ids: [1243, 1244, 1245, 2791, 10937, 10938, 21562, 21564] },
  { key: 'spirit', zh: '神圣之灵', en: 'Divine Spirit', scope: 'raid', benefit: 'mana', providers: [5],
    ids: [14752, 14818, 14819, 27841, 27681] },
  { key: 'ai', zh: '奥术智慧', en: 'Arcane Intellect', scope: 'raid', benefit: 'mana', providers: [8],
    ids: [1459, 1460, 1461, 10156, 10157, 23028] },
  { key: 'motw', zh: '野性印记', en: 'Mark of the Wild', scope: 'raid', benefit: 'all', providers: [11],
    ids: [1126, 5232, 5234, 6756, 8907, 9884, 9885, 21849, 21850, 1291335, 1310503] },
  { key: 'shout', zh: '战斗怒吼', en: 'Battle Shout', scope: 'raid', benefit: 'melee', providers: [1],
    ids: [5242, 6192, 6673, 11549, 11550, 11551, 25289] },
  { key: 'trueshot', zh: '强击光环', en: 'Trueshot Aura', scope: 'raid', benefit: 'ranged', providers: [3],
    ids: [19506, 20905, 20906, 1299346, 1299348], optional: true },
  { key: 'kings', zh: '王者祝福', en: 'Blessing of Kings', scope: 'raid', benefit: 'all', providers: [2],
    ids: [20217, 25898] },
  { key: 'might', zh: '力量祝福', en: 'Blessing of Might', scope: 'raid', benefit: 'melee', providers: [2],
    ids: [19740, 19834, 19835, 19836, 19837, 19838, 25291, 25782, 25916], optional: true },
  { key: 'wisdom', zh: '智慧祝福', en: 'Blessing of Wisdom', scope: 'raid', benefit: 'mana', providers: [2],
    ids: [19742, 19850, 19852, 19853, 19854, 25290, 25894, 25918], optional: true },
  { key: 'strength', zh: '大地之力图腾', en: 'Strength of Earth Totem', scope: 'raid', benefit: 'melee', providers: [7],
    ids: [8076, 8162, 8163, 10441, 25362], castIds: [8075, 8160, 8161, 10442, 25361] },
  { key: 'grace', zh: '风之优雅图腾', en: 'Grace of Air Totem', scope: 'raid', benefit: 'physical', providers: [7],
    ids: [8836, 10626, 25360], castIds: [8835, 10627, 25359], optional: true },
  { key: 'windfury', zh: '风怒图腾', en: 'Windfury Totem', scope: 'raid', benefit: 'melee', providers: [7],
    weaponImbue: true, ids: [8515, 10609, 10612], castIds: [8512, 10613, 10614] },
  { key: 'flametongue', zh: '火舌图腾', en: 'Flametongue Totem', scope: 'raid', benefit: 'melee', providers: [7],
    weaponImbue: true, ids: [8230, 8250, 10521, 15036], castIds: [8227, 8249, 10526, 16387] },
  { key: 'moonkin', zh: '枭兽光环', en: 'Moonkin Aura', scope: 'raid', benefit: 'spell', providers: [11],
    ids: [24907], optional: true },
  { key: 'pack', zh: '兽群领袖', en: 'Leader of the Pack', scope: 'raid', benefit: 'physical', providers: [11],
    ids: [24932], optional: true },

  { key: 'manaSpring', zh: '法力之泉图腾', en: 'Mana Spring Totem', scope: 'party', benefit: 'mana', providers: [7],
    ids: [5677, 10491, 10493, 10494], castIds: [5675, 10495, 10496, 10497], castOnly: true },
  { key: 'manaTide', zh: '法力之潮图腾', en: 'Mana Tide Totem', scope: 'party', benefit: 'mana', providers: [7],
    ids: [16191, 17355, 17360, 1325257], castIds: [16190, 17354, 17359, 1325256], castOnly: true, optional: true },
  { key: 'stoneskin', zh: '石肤图腾', en: 'Stoneskin Totem', scope: 'party', benefit: 'defense', providers: [7],
    ids: [8072, 8156, 8157, 10403, 10404, 10405], castIds: [8071, 8154, 8155, 10406, 10407, 10408], optional: true },
  { key: 'devotion', zh: '虔诚光环', en: 'Devotion Aura', scope: 'party', benefit: 'defense', providers: [2],
    ids: [465, 643, 1032, 10290, 10291, 10292, 10293], optional: true },
  { key: 'retribution', zh: '惩罚光环', en: 'Retribution Aura', scope: 'party', benefit: 'defense', providers: [2],
    ids: [7294, 10298, 10299, 10300, 10301], optional: true },
  { key: 'concentration', zh: '专注光环', en: 'Concentration Aura', scope: 'party', benefit: 'spell', providers: [2],
    ids: [19746], optional: true },
  { key: 'bloodpact', zh: '血之契印', en: 'Blood Pact', scope: 'party', benefit: 'all', providers: [9],
    ids: [6307, 7804, 7805, 11766, 11767], optional: true },
  { key: 'darkInspiration', zh: '黑暗启发', en: 'Dark Inspiration', scope: 'party', benefit: 'mana', providers: [5],
    ids: [1326168], optional: true },

  { key: 'resShadowPrayer', zh: '暗影防护', en: 'Shadow Protection', scope: 'raid', benefit: 'defense', providers: [5],
    ids: [976, 10957, 10958, 27683], schools: [32], optional: true },
  { key: 'resFireAura', zh: '火焰抗性光环', en: 'Fire Resistance Aura', scope: 'raid', benefit: 'defense', providers: [2],
    ids: [19891, 19899, 19900], schools: [4], optional: true },
  { key: 'resFrostAura', zh: '冰霜抗性光环', en: 'Frost Resistance Aura', scope: 'raid', benefit: 'defense', providers: [2],
    ids: [19888, 19897, 19898], schools: [16], optional: true },
  { key: 'resShadowAura', zh: '暗影抗性光环', en: 'Shadow Resistance Aura', scope: 'raid', benefit: 'defense', providers: [2],
    ids: [19876, 19895, 19896], schools: [32], optional: true },
  { key: 'resNatureAspect', zh: '野性守护', en: 'Aspect of the Wild', scope: 'raid', benefit: 'defense', providers: [3],
    ids: [20043, 20190], schools: [8], optional: true },
  { key: 'resFireTotem', zh: '抗火图腾', en: 'Fire Resistance Totem', scope: 'raid', benefit: 'defense', providers: [7],
    ids: [8185, 10534, 10535], castIds: [8184, 10537, 10538], schools: [4], optional: true },
  { key: 'resFrostTotem', zh: '抗寒图腾', en: 'Frost Resistance Totem', scope: 'raid', benefit: 'defense', providers: [7],
    ids: [8182, 10476, 10477], castIds: [8181, 10478, 10479], schools: [16], optional: true },
  { key: 'resNatureTotem', zh: '自然抗性图腾', en: 'Nature Resistance Totem', scope: 'raid', benefit: 'defense', providers: [7],
    ids: [10596, 10598, 10599], castIds: [10595, 10600, 10601], schools: [8], optional: true },

  { key: 'sunder', zh: '破甲攻击', en: 'Sunder Armor', scope: 'boss', benefit: 'physical', providers: [1],
    ids: [7386, 7405, 8380, 11596, 11597], maxStacks: 5 },
  { key: 'expose', zh: '破甲', en: 'Expose Armor', scope: 'boss', benefit: 'physical', providers: [4],
    ids: [8647, 8649, 8650, 11197, 11198] },
  { key: 'recklessness', zh: '鲁莽诅咒', en: 'Curse of Recklessness', scope: 'boss', benefit: 'physical', providers: [9],
    ids: [704, 7658, 7659, 11717], optional: true },
  { key: 'faerieFire', zh: '精灵之火', en: 'Faerie Fire', scope: 'boss', benefit: 'physical', providers: [11],
    ids: [770, 778, 9749, 9907] },
  { key: 'dustCloud', zh: '尘雾之云', en: 'Dust Cloud', scope: 'boss', benefit: 'physical', providers: [3],
    ids: [1265899, 1265901, 1265902, 1265903, 1265904], optional: true },
  { key: 'elements', zh: '元素诅咒', en: 'Curse of the Elements', scope: 'boss', benefit: 'spell', providers: [9],
    ids: [1311676, 1311677, 1311680], schools: [126] },
  { key: 'attackPowerDown', zh: '降低目标攻击强度', en: 'Reduced Enemy Attack Power', scope: 'boss', benefit: 'defense', providers: [1, 2, 11],
    ids: [1160, 6190, 11554, 11555, 11556, 99, 1735, 9490, 9747, 9898, 440667], optional: true },
  { key: 'thunderClap', zh: '雷霆一击', en: 'Thunder Clap', scope: 'boss', benefit: 'defense', providers: [1],
    ids: [6343, 8198, 8204, 8205, 11580, 11581], optional: true },
  { key: 'huntersMark', zh: '猎人印记', en: "Hunter's Mark", scope: 'boss', benefit: 'ranged', providers: [3],
    ids: [1130, 14323, 14324, 14325] },
  { key: 'scorpidSting', zh: '毒蝎钉刺', en: 'Scorpid Sting', scope: 'boss', benefit: 'defense', providers: [3],
    ids: [3043], optional: true },
  { key: 'judgementWisdom', zh: '智慧审判', en: 'Judgement of Wisdom', scope: 'boss', benefit: 'mana', providers: [2],
    ids: [20186, 20354, 20355] },
  { key: 'judgementCrusader', zh: '十字军审判', en: 'Judgement of the Crusader', scope: 'boss', benefit: 'spell', providers: [2],
    ids: [20188, 20300, 20301, 20302, 20303, 21183], schools: [2], optional: true },
  { key: 'insectSwarm', zh: '虫群', en: 'Insect Swarm', scope: 'boss', benefit: 'defense', providers: [11],
    ids: [5570, 24974, 24975, 24976, 24977], optional: true },
  // The debuff is applied to the enemy. Healing is delivered to the priest's party.
  { key: 'vampiricEmbrace', zh: '吸血鬼的拥抱', en: 'Vampiric Embrace', scope: 'boss', benefit: 'defense', providers: [5],
    ids: [15286], optional: true },
];

// Alternatives for coverage recommendations. Keep actual spell identities,
// scope and stacks independent, and do not infer that the effects stack.
export const foreverBuffAlternatives: string[][] = [
  ['windfury', 'flametongue'],
  ['sunder', 'expose'],
  ['faerieFire', 'recklessness', 'dustCloud'],
];
