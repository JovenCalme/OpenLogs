import type { BuffRule } from './foreverBuffRules';

// 12.1.7.71423 zhCN retail client. IDs are effective SpellName/SpellEffect rows.
// For multiple spell rows, ids are the auras and castIds are the player actions.
export const retailBuffRules: BuffRule[] = [
  { key: 'battleShout', zh: '战斗怒吼', en: 'Battle Shout', scope: 'raid', benefit: 'physical', providers: [1], ids: [6673] },
  { key: 'devotionAura', zh: '虔诚光环', en: 'Devotion Aura', scope: 'raid', benefit: 'defense', providers: [2], ids: [465], optional: true },
  { key: 'huntersMark', zh: '猎人印记', en: "Hunter's Mark", scope: 'boss', benefit: 'all', providers: [3], ids: [257284] },
  { key: 'powerWordFortitude', zh: '真言术：韧', en: 'Power Word: Fortitude', scope: 'raid', benefit: 'defense', providers: [5], ids: [21562] },
  { key: 'skyfury', zh: '天怒', en: 'Skyfury', scope: 'raid', benefit: 'all', providers: [7], ids: [462854] },
  { key: 'arcaneIntellect', zh: '奥术智慧', en: 'Arcane Intellect', scope: 'raid', benefit: 'spell', providers: [8], ids: [1459] },
  { key: 'mysticTouch', zh: '玄秘掌', en: 'Mystic Touch', scope: 'boss', benefit: 'physical', providers: [10], ids: [113746] },
  { key: 'markOfTheWild', zh: '野性印记', en: 'Mark of the Wild', scope: 'raid', benefit: 'all', providers: [11], ids: [1126] },
  { key: 'chaosBrand', zh: '混乱烙印', en: 'Chaos Brand', scope: 'boss', benefit: 'spell', providers: [12], ids: [1490] },

  // The cast distributes different movement cooldown auras according to class.
  {
    key: 'blessingOfTheBronze', zh: '青铜龙的祝福', en: 'Blessing of the Bronze', scope: 'raid', benefit: 'all',
    providers: [13], castIds: [364342],
    ids: [381732, 381741, 381746, 381748, 381749, 381750, 381751, 381752, 381753, 381754, 381756, 381757, 381758],
    optional: true,
  },

  // These choices depend on talent, encounter, target or aura assignment.
  { key: 'concentrationAura', zh: '专注光环', en: 'Concentration Aura', scope: 'raid', benefit: 'defense', providers: [2], ids: [317920], optional: true },
  { key: 'atrophicPoison', zh: '萎缩药膏', en: 'Atrophic Poison', scope: 'boss', benefit: 'defense', providers: [4], ids: [392388], optional: true },
  { key: 'numbingPoison', zh: '迟钝药膏', en: 'Numbing Poison', scope: 'boss', benefit: 'defense', providers: [4], ids: [5760], optional: true },
  { key: 'curseOfWeakness', zh: '虚弱诅咒', en: 'Curse of Weakness', scope: 'boss', benefit: 'defense', providers: [9], ids: [702], optional: true },
  { key: 'curseOfTongues', zh: '语言诅咒', en: 'Curse of Tongues', scope: 'boss', benefit: 'defense', providers: [9], ids: [1714], optional: true },
  { key: 'curseOfExhaustion', zh: '疲劳诅咒', en: 'Curse of Exhaustion', scope: 'boss', benefit: 'defense', providers: [9], ids: [334275], optional: true },
];
