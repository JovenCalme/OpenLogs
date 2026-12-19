import type { ForeverRaidInfo } from './api/types';
import type { SpellDetails } from './components/auras/auraSpellDescriptions';

type RaidKind = ForeverRaidInfo['kind'];
export type RaidSpellText = { name: string; nameEn: string; zh: string; en: string };
export type RaidClientSpell = RaidSpellText & { raid: RaidKind };

// Boss associations come from named client tooltips, their explicit spell ID
// references, SpellEffect trigger links, or the public aura evidence below.
// SpellName is checked in zhCN and enUS.
const BARROW_SPELLS: Readonly<Record<number, RaidSpellText>> = {
  1293537: { name: '势不可挡', nameEn: 'Power Overwhelming', zh: '可叠加的光环，使技能不消耗资源并提高急速。', en: 'A stacking aura that removes ability resource costs and increases haste.' },
  1292098: { name: "盘绕的绞架", nameEn: "Coiled Gallows", zh: "用蛛网困住目标，使其无法移动、攻击或施法。", en: "Traps a target in a web, preventing movement, attacks and spellcasting." },
  1292099: { name: "盘绕的绞架", nameEn: "Coiled Gallows", zh: "盘绕的绞架触发的召唤效果。", en: "A summon effect triggered by Coiled Gallows." },
  1292100: { name: "盘绕的绞架", nameEn: "Coiled Gallows", zh: "盘绕的绞架触发的蛛网束缚效果。", en: "An effect linked to the Coiled Gallows web restraint." },
  1292119: { name: "盘绕的绞架", nameEn: "Coiled Gallows", zh: "盘绕的绞架触发的召唤效果。", en: "A summon effect triggered by Coiled Gallows." },
  1308190: { name: "麻痹毒液", nameEn: "Paralyzing Venom", zh: "使目标昏迷 10 秒。", en: "Stuns the target for 10 seconds." },
  1308194: { name: "盘绕的绞架", nameEn: "Coiled Gallows", zh: "用蛛网困住目标，并触发麻痹毒液。", en: "Traps the target in a web and triggers Paralyzing Venom." },
  1308207: { name: "凝视", nameEn: "Fixate", zh: "被凝视，持续 20 秒。", en: "Fixated for 20 seconds." },
  1308289: { name: "终生伴侣", nameEn: "Life Mate", zh: "与蛛丝编织者阿拉克斯共享生命值。", en: "Shares health with Broodweaver Arrax." },
  1292353: { name: '永恒束缚', nameEn: 'Eternal Bondage', zh: '与拉弗斯共享生命值。', en: 'Shares health with Ravus.' },
  1292369: { name: '拉弗斯崇拜者', nameEn: 'Ravus Reverer', zh: '使玩家崇拜拉弗斯。他会在崇拜者达到一定数量时激怒。', en: 'Charms a player into revering Ravus. Enough reverers enrage him.' },
  1292374: { name: '达莉莎狂热者', nameEn: 'Darlissa Devotee', zh: '使玩家追随达莉莎。她会在狂热者达到一定数量时激怒。', en: 'Charms a player into following Darlissa. Enough devotees enrage her.' },
  1292375: { name: '原始吸引', nameEn: 'Primal Attraction', zh: '迫使玩家走向其灵魂伴侣。接触对方会触发疯狂痴迷。', en: 'Forces players to approach their soulmates. Contact triggers Love Crazed.' },
  1292383: { name: '疯狂痴迷', nameEn: 'Love Crazed', zh: '原始吸引期间，玩家接触其灵魂伴侣时触发。', en: 'Triggered when players touch their soulmates during Primal Attraction.' },
  1292396: { name: '刀扇', nameEn: 'Fan of Knives', zh: '向周围敌人投掷飞刀，造成物理伤害并持续使其受伤。', en: 'Hits nearby enemies with knives and deals periodic physical damage.' },
  1292989: { name: '笼罩之影', nameEn: 'Enveloping Shadows', zh: '暗影隐匿典狱官并持续伤害敌人，她会从中发动伏击。', en: 'Shadows conceal the warden and damage affected enemies while she ambushes targets.' },
  1293002: { name: '暗影渐深', nameEn: 'Deepening Shadows', zh: '被笼罩之影影响时持续受到暗影伤害。', en: 'Deals periodic Shadow damage during Enveloping Shadows.' },
  1293030: { name: '臣民', nameEn: 'Subjects', zh: '崇拜者越多，拉弗斯越强。达到 7 名臣民时，他会激怒。', en: 'Ravus gains power as his following grows and enrages at seven devotees.' },
  1293031: { name: '臣民', nameEn: 'Subjects', zh: '狂热者越多，达莉莎越强。达到 7 名臣民时，她会激怒。', en: 'Darlissa gains power as her following grows and enrages at seven devotees.' },
  1293181: { name: '暗影步', nameEn: 'Shadowstep', zh: '典狱官现身于一名玩家身旁，并向该位置释放暗影能量。', en: 'The warden appears beside a player and sends a wave of Shadow energy to their location.' },
  1293251: { name: '暗影波', nameEn: 'Shadow Wave', zh: '典狱官引导暗影能量。', en: 'The warden channels Shadow energy.' },
  1293254: { name: '潜行暗影', nameEn: 'Stalking Shadows', zh: '暗影步后的暗影能量击中前方扇形区域内的敌人，并将其击退。', en: 'After Shadowstep, a wave of Shadow energy hits enemies in a frontal cone and knocks them back.' },
  1295195: { name: '暗影波', nameEn: 'Shadow Wave', zh: '暗影波施法触发的后续效果。', en: 'The follow-up effect triggered by Shadow Wave.' },
  1295651: { name: '符文风暴', nameEn: 'Runic Tempest', zh: '德利纳尔为目标刻下符文，对其附近玩家造成奥术伤害。', en: 'Del’lynar marks a target with a rune that deals Arcane damage to nearby players.' },
  1295659: { name: '符文风暴', nameEn: 'Runic Tempest', zh: '对符文标记周围 5 码内的玩家造成奥术伤害。', en: 'Deals Arcane damage within 5 yards of the rune-marked target.' },
  1295704: { name: '末日印记', nameEn: 'Mark of Doom', zh: '驱散印记会对目标周围造成暗影伤害。印记自然消失时会击杀目标。', en: 'Dispelling the mark deals Shadow damage around its target. Letting the mark expire kills the target.' },
  1295713: { name: '末日印记', nameEn: 'Mark of Doom', zh: '末日印记引发的爆炸，对附近 3 码内的敌人造成暗影伤害。', en: 'The mark explodes, dealing Shadow damage within 3 yards.' },
  1295764: { name: '奥术宝珠', nameEn: 'Arcane Orb', zh: '宝珠飞向首领的目标，途中命中玩家会消耗充能。抵达目标时按剩余充能对全团造成伤害。', en: 'The orb loses charges as it hits players on the way to its target. Its remaining charges determine the raid damage on arrival.' },
  1295767: { name: '混沌标记', nameEn: 'Mark of Chaos', zh: '周期性地在受影响玩家的位置生成火焰，效果结束时召唤地狱火。', en: 'Periodically leaves fire at the affected player’s location and summons an Infernal when the mark ends.' },
  1295808: { name: '混沌标记', nameEn: 'Mark of Chaos', zh: '混沌标记触发的地面效果。', en: 'The ground effect triggered by Mark of Chaos.' },
  1295984: { name: '虚空撕裂', nameEn: 'Nether Tear', zh: '翁布里诺斯打开一扇传送门，周期性召唤邪能小鬼。', en: 'Umbrinoth opens a portal that periodically summons Fel Imps.' },
  1296016: { name: '军团印记', nameEn: 'Marks of the Legion', zh: '翁布里诺斯对两个目标施加厄运与混沌的标记。', en: 'Umbrinoth marks two targets with Doom and Chaos.' },
  1296425: { name: '相位爆炸', nameEn: 'Phase Explosion', zh: '邪能小鬼的相位闪现引发爆炸，对附近敌人造成火焰伤害。', en: 'A Fel Imp’s phase blink deals Fire damage to nearby enemies.' },
  1297871: { name: '星界显现', nameEn: 'Astral Presence', zh: '德利纳尔的镜像免疫伤害。', en: 'Del’lynar’s images are immune to damage.' },
  1297898: { name: '无情推进', nameEn: 'Inexorable Advance', zh: '德利纳尔与镜像释放奥术冲击，并在经过的位置留下溢出法力。', en: 'Del’lynar and his images release Arcane bursts and leave Overflowing Mana behind.' },
  1297904: { name: '溢出法力', nameEn: 'Overflowing Mana', zh: '奥术区域会周期性伤害站在其中的玩家。', en: 'The Arcane area periodically damages players standing inside it.' },
  1297905: { name: '溢出法力', nameEn: 'Overflowing Mana', zh: '站在溢出法力区域内时受到的奥术伤害。', en: 'Arcane damage taken while in Overflowing Mana.' },
  1297966: { name: '时间停止', nameEn: 'Time Stop', zh: '德利纳尔停止所有玩家的时间，使他们昏迷。', en: 'Del’lynar stops time for all players, stunning them.' },
  1297971: { name: '开启传送门', nameEn: 'Open Portal', zh: '德利纳尔打开通往未知领域的传送门。', en: 'Del’lynar opens a portal to an unknown realm.' },
  1298674: { name: '奥术易伤', nameEn: 'Arcane Vulnerability', zh: '提高受到奥术宝珠的伤害。', en: 'Increases damage taken from Arcane Orb.' },
  1298920: { name: '烈焰新星', nameEn: 'Flame Nova', zh: '火焰图腾灼伤全团，并为自身叠加强化效果。', en: 'The fire totem damages the whole raid and strengthens itself.' },
  1298921: { name: '引火烈焰', nameEn: 'Kindling Flame', zh: '提高图腾的烈焰新星伤害，效果可叠加。', en: 'Increases the totem’s Flame Nova damage and stacks.' },
  1299004: { name: '狂暴突袭', nameEn: 'Furious Assault', zh: '风之图腾使长者纠爪的近战攻击叠加攻速。摧毁图腾会重置效果。', en: 'The wind totem lets Elder Tangleclaw stack attack speed on melee hits. Destroying it resets the effect.' },
  1299020: { name: '大地呼唤', nameEn: 'Call of the Earth', zh: '大地图腾召唤援军，并在被摧毁前持续召唤。', en: 'The earth totem summons adds and continues to do so until destroyed.' },
  1301177: { name: '怒涛碾压', nameEn: 'Crushing Waters', zh: '水泡困住目标并持续造成自然伤害，摧毁水泡即可解救目标。', en: 'The bubble incapacitates its target and deals periodic Nature damage until destroyed.' },
  1302131: { name: '闪电链', nameEn: 'Chain Lightning', zh: '长者纠爪向目标投掷闪电，造成自然伤害并跃向附近目标。', en: 'Elder Tangleclaw hurls lightning that deals Nature damage and jumps to nearby targets.' },
  1302496: { name: '图腾复苏', nameEn: 'Totemic Resurgence', zh: '长者纠爪在生命值降至特定阈值时召唤缺失的元素图腾，并将现存图腾回满血。', en: 'At a health threshold, Elder Tangleclaw summons missing elemental totems and fully heals active ones.' },
  1304518: { name: '紫晶调和', nameEn: 'Amethyst Attunement', zh: '阿梅斯拉克斯调谐附近的紫水晶。', en: 'Amethrax attunes to nearby amethyst crystals.' },
  1304522: { name: '紫水晶强化', nameEn: 'Amethyst Empowerment', zh: '', en: '' },
  1305053: { name: '暗影弹幕', nameEn: 'Shadow Barrage', zh: '典狱官用带有暗影的飞刀伤害附近敌人，并留下暗影之池。', en: 'The warden throws Shadow-infused knives at nearby enemies and leaves a Shadow Pool.' },
  1305127: { name: '紫水晶爆发', nameEn: 'Amethyst Expulsion', zh: '阿梅斯拉克斯释放积蓄的紫水晶能量。', en: 'Amethrax releases stored amethyst energy.' },
  1305327: { name: '暗影之池', nameEn: 'Shadow Pool', zh: '典狱官创造一片周期性造成暗影伤害的区域。', en: 'The warden creates a pool that deals periodic Shadow damage.' },
  1305343: { name: '暗影之池', nameEn: 'Shadow Pool', zh: '暗影之池对区域内的玩家造成周期性暗影伤害。', en: 'The Shadow Pool deals periodic Shadow damage to players in its area.' },
  1308290: { name: '终生伴侣', nameEn: 'Life Mate', zh: '与恐网者卡利斯共享生命值。', en: 'Shares health with Khalith the Dreadspinner.' },
  1308537: { name: '烈焰残骸', nameEn: 'Fiery Remains', zh: '深渊领主死亡时引发向外扩散的裂隙，造成火焰伤害。', en: 'The pit lord’s death creates a spreading tear that deals Fire damage.' },
  1312982: { name: '烈焰残骸', nameEn: 'Fiery Remains', zh: '烈焰残骸扩散时造成的火焰伤害。', en: 'Fire damage dealt as Fiery Remains spreads.' },
  1317826: { name: '深渊领主的邪能已吸取', nameEn: 'Pit Lord Siphoned', zh: '标记翁布里诺斯的邪能已被吸取。', en: 'Marks that Umbrinoth’s Fel energy has been siphoned.' },
};

const HYJAL_SPELLS: Readonly<Record<number, RaidSpellText>> = {
  1258974: { name: '腐烂', nameEn: 'Putrefaction', zh: '腐朽古树施加给自身的增益。', en: 'A buff the Ancient of Decay applies to itself.' },
  1270260: { name: '根缚折磨', nameEn: 'Rootbound Agony', zh: '缚梦者尼苏斯对玩家造成伤害。', en: 'Damage dealt to players by Nythus the Dreambound.' },
  1271000: { name: '碾压荆棘', nameEn: 'Crushing Brambles', zh: '缚梦者尼苏斯对玩家造成的周期性伤害。', en: 'Periodic damage dealt to players by Nythus the Dreambound.' },
  1250316: { name: "自然之力", nameEn: "Force of Nature", zh: "周期性地召唤未激活的树人。", en: "Periodically summons inactive treants." },
  1250320: { name: "自然之力", nameEn: "Force of Nature", zh: "自然之力将召唤效果送至落点。", en: "Carries the Force of Nature summon effect to its destination." },
  1250350: { name: "自然之力", nameEn: "Force of Nature", zh: "自然之力在落点召唤一名未激活的树人。", en: "Summons an inactive treant at the destination." },
  1250357: { name: "自然之力", nameEn: "Force of Nature", zh: "班达拉尔施放自然之力，与树人的召唤机制关联。", en: "Bandalar casts Force of Nature as part of its treant summoning mechanic." },
  1250381: { name: "纠缠根须", nameEn: "Entangling Roots", zh: "被强大的根须缠绕，无法移动。", en: "Powerful roots prevent affected targets from moving." },
  1250387: { name: "苍穹之怒", nameEn: "Heaven's Wrath", zh: "原始魔法在目标体内蓄积，随后爆发，对目标和附近盟友造成自然伤害。", en: "Primal magic builds inside the target, then bursts and deals Nature damage to the target and nearby allies." },
  1250396: { name: "苍穹之怒", nameEn: "Heaven's Wrath", zh: "苍穹之怒爆发，对目标和周围 10 码内的盟友造成自然伤害。", en: "Heaven's Wrath bursts, dealing Nature damage to the target and allies within 10 yards." },
  1250494: { name: "狂野挥砍", nameEn: "Wild Slash", zh: "班达拉尔挥击目标，对正面 15 码、60° 扇形内的敌人造成自然伤害。", en: "Bandalar swings at its target, dealing Nature damage in a 15-yard, 60-degree frontal cone." },
  1258041: { name: '引爆标记', nameEn: 'Marked for Detonation', zh: '腐朽古树锁定一名玩家。', en: 'The Ancient of Decay focuses on a player.' },
  1258118: { name: '引爆标记', nameEn: 'Marked for Detonation', zh: '尼苏斯锁定一名玩家。', en: 'Nythus focuses on a player.' },
  1263733: { name: '腐烂喷吐', nameEn: 'Rotting Spit', zh: '向目标发射酸液，对落点附近的玩家造成暗影伤害。', en: 'Spits acid that deals Shadow damage to players near its impact.' },
  1269185: { name: '梦境陨落', nameEn: 'Dreamfall', zh: '梦境陨落触发的周期性自然伤害。', en: 'Periodic Nature damage triggered by Dreamfall.' },
  1269509: { name: '万灵之召', nameEn: 'Convoke the Spirits', zh: '万灵之召触发的荒野之灵召唤。', en: 'Summons a Wild Spirit as part of Convoke the Spirits.' },
  1270427: { name: '疾病', nameEn: 'Malady', zh: '破碎之魂抵达卡斯里斯时施加的周期性暗影伤害。', en: 'A periodic Shadow effect applied when a soul reaches Kathris.' },
  1270810: { name: '不稳定的梦境', nameEn: 'Unstable Dream', zh: '尼苏斯泄出的梦境之力提高全团的法力回复速度与急速。', en: 'Dream energy escaping Nythus increases the raid’s mana regeneration and haste.' },
  1271414: { name: '坍缩之星', nameEn: 'Collapsing Star', zh: '月光印记产生的星体会减速并持续造成奥术伤害。', en: 'The star left by Lunar Mark slows players and deals periodic Arcane damage.' },
  1288389: { name: '星月轰炸', nameEn: 'Lunar Bombardment', zh: '月神瀑流引导流星坠落时触发的轰炸效果。', en: 'The Lunar Cascade effect that brings the falling stars down.' },
  1291635: { name: '时光迷失', nameEn: 'Time-Lost', zh: '迷时军团的士兵困于过去，仍以为战争尚未结束。', en: 'The soldiers remain lost in time and believe the war is still going on.' },
  1293991: { name: '奇点', nameEn: 'Singularity', zh: '受到周期性暗影伤害，并被奇点的引力拉向中心。', en: 'Periodically deals Shadow damage while the gravity well pulls targets inward.' },
  1294122: { name: '迷时之箭', nameEn: 'Time-Lost Arrow', zh: '射出一支造成物理伤害的箭。', en: 'Fires an arrow that deals physical damage.' },
  1294721: { name: '星辰坠落', nameEn: 'Starfall', zh: '星辰坠落施法触发的流星效果。', en: 'The falling-star effect triggered by Starfall.' },
  1294728: { name: '星辰坠落', nameEn: 'Starfall', zh: '流星坠击时对落点周围 3 码内的玩家造成奥术伤害。', en: 'A falling star deals Arcane damage within 3 yards of impact.' },
  1294848: { name: '月神瀑流', nameEn: 'Lunar Cascade', zh: '星月轰炸坠击造成奥术伤害与击退。', en: 'The Lunar Bombardment impact deals Arcane damage and knocks players back.' },
  1294914: { name: '幽影坍缩', nameEn: 'Umbral Collapse', zh: '晦暗印记关联的减速和周期性伤害效果。', en: 'The slowing and periodic damage effect associated with Umbral Mark.' },
  1299303: { name: '风暴充能', nameEn: 'Stormcharged', zh: '将风暴怨灵的力量注入诺达希尔的树枝。', en: 'Imbues Nordrassil’s branches with Stormwraith’s power.' },
  1319623: { name: '翡翠静滞', nameEn: 'Emerald Stasis', zh: '翡翠静滞施法触发的后续效果。', en: 'The follow-up effect triggered by Emerald Stasis.' },
};

const ONYXIA_SPELLS: Readonly<Record<number, RaidSpellText>> = {
  17087: { name: '吐息', nameEn: 'Breath', zh: '奥妮克希亚沿吐息路径触发的火焰伤害。', en: 'Fire damage along the path of Onyxia’s breath.' },
  20203: { name: '火焰新星', nameEn: 'Fire Nova', zh: '对附近敌人造成火焰伤害。', en: 'Deals Fire damage to nearby enemies.' },
  1298427: { name: '召唤巢穴守卫', nameEn: 'Summon Lair Guard', zh: '召唤巢穴守卫参战。', en: 'Summons a Lair Guard to join the fight.' },
  1298428: { name: '冲击新星', nameEn: 'Blast Nova', zh: '巢穴守卫对附近敌人造成火焰伤害。', en: 'A Lair Guard deals Fire damage to nearby enemies.' },
  1298437: { name: '点燃武器', nameEn: 'Ignite Weapon', zh: '近战攻击会灼伤目标周围的敌人。', en: 'Melee attacks deal extra Fire damage around the target.' },
  1298438: { name: '点燃武器', nameEn: 'Ignite Weapon', zh: '近战攻击对目标周围 5 码内的敌人造成额外火焰伤害。', en: 'Melee attacks deal bonus Fire damage within 5 yards of the target.' },
};

const CLIENT_SPELLS: Record<RaidKind, Readonly<Record<number, RaidSpellText>>> = {
  barrowDeeps: BARROW_SPELLS,
  hyjalSummit: HYJAL_SPELLS,
  onyxiasLair: ONYXIA_SPELLS,
};

// The client spell data is available for observed events, but their encounter
// association is not verified. They must not populate a boss's reference list.
const LOGGED_ONLY: Readonly<Record<number, RaidClientSpell>> = {
  1279523: { raid: 'hyjalSummit', name: '驱散防护', nameEn: 'Remove Protection', zh: '移除一名黑棘契约成员身上的防护魔法。', en: 'Removes protective magic from a Blackthorne Pact member.' },
  1286050: { raid: 'hyjalSummit', name: '晶化', nameEn: 'Crystallize', zh: '冻结黑棘契约成员，使其受到更多火焰伤害。', en: 'Freezes Blackthorne Pact members and increases Fire damage taken.' },
  1288961: { raid: 'hyjalSummit', name: '多重射击', nameEn: 'Multi-Shot', zh: '向目标方向连续射出箭雨，在 4 秒内对前方扇形区域每秒造成一次物理伤害。', en: 'Fires a frontal barrage that deals physical damage every second for 4 seconds.' },
  1288972: { raid: 'hyjalSummit', name: '激怒', nameEn: 'Enrage', zh: '提高物理伤害和攻击速度。', en: 'Increases physical damage and attack speed.' },
  1289053: { raid: 'hyjalSummit', name: '多重射击', nameEn: 'Multi-Shot', zh: '多重射击每轮箭雨造成的物理伤害。', en: 'Physical damage from each volley of Multi-Shot.' },
  1289055: { raid: 'hyjalSummit', name: '多重射击', nameEn: 'Multi-Shot', zh: '多重射击一同触发的附加效果。', en: 'An additional effect triggered by Multi-Shot.' },
  1306956: { raid: 'hyjalSummit', name: '追加召唤', nameEn: 'Add Summons', zh: '周期性召唤黑棘契约成员。', en: 'Periodically summons Blackthorne Pact reinforcements.' },
};

export function foreverRaidClientSpell(id: number): RaidClientSpell | undefined {
  for (const raid of Object.keys(CLIENT_SPELLS) as RaidKind[]) {
    const text = CLIENT_SPELLS[raid][id];
    if (text) return { ...text, raid };
  }
  return LOGGED_ONLY[id];
}

export function foreverRaidClientSpellIds(raid: RaidKind): number[] {
  return Object.keys(CLIENT_SPELLS[raid]).map(Number);
}

type ReportSpell = { spellId: number; boss?: { npcId: number; zh: string; en: string } };

// Public WCL reports establish encounter membership. A boss source requires
// event-level confirmation of the source actor.
export const raidReportSpells: Readonly<Partial<Record<number, readonly ReportSpell[]>>> = {
  // Apply Buff and Remove Buff on the same boss.
  // https://forever.warcraftlogs.com/reports/jBWhHwqpXxJrgAv8?fight=41&type=auras&hostility=1&view=events&ability=1258974
  3344: [{ spellId: 1258974, boss: { npcId: 250076, zh: '腐朽古树', en: 'Ancient of Decay' } }],
  3348: [
    // Periodic damage events from the boss to players.
    // https://forever.warcraftlogs.com/reports/GxCpwQB94D8jnatZ?fight=66&type=damage-taken&ability=1271000&view=events
    { spellId: 1271000, boss: { npcId: 250078, zh: '缚梦者尼苏斯', en: 'Nythus the Dreambound' } },
    // Damage events from Nythus to players.
    // https://forever.warcraftlogs.com/reports/GxCpwQB94D8jnatZ?fight=66&type=damage-taken&ability=1270260&view=events
    { spellId: 1270260, boss: { npcId: 250078, zh: '缚梦者尼苏斯', en: 'Nythus the Dreambound' } },
  ],
  // Apply Debuff, stack and removal events identify each player as their own source.
  // https://forever.warcraftlogs.com/reports/4MnvkrafJC1qNWFy?fight=71&type=auras&spells=debuffs&ability=1293537&view=events
  3483: [{ spellId: 1293537 }],
};

// DungeonEncounter IDs from 1.60.1.71346, with verified variant spell IDs
// retained under the same boss as their primary spell.
export const raidEncounterSpells: Readonly<Partial<Record<number, readonly number[]>>> = {
  3337: [1250316, 1250320, 1250350, 1250357, 1250381, 1250387, 1250396, 1250494],
  3338: [1289927],
  3339: [1294122, 1291635],
  3340: [1272446, 1272794, 1299303],
  3341: [
    1271351, 1271352, 1271414, 1286114, 1288388, 1288389, 1293989,
    1293991, 1294721, 1294728, 1294848, 1294914,
  ],
  3342: [1293889],
  3344: [1258041],
  3345: [1263733, 1263738, 1287664],
  3346: [1270427, 1270498, 1294620],
  3348: [1258118, 1270643, 1270648, 1270810, 1299171, 1319611, 1319623],
  3349: [
    1268815, 1269045, 1269047, 1269150, 1269185, 1269509, 1269532, 1269585, 1269603,
    1269934, 1294510, 1298874,
  ],
  3484: [1304518, 1305127, 1304522],
  3485: [1292353, 1292369, 1292374, 1292375, 1292383, 1293030, 1293031],
  3486: [1298920, 1298921, 1299004, 1299020, 1301177, 1302131, 1302496],
  3487: [1295651, 1295659, 1295764, 1297871, 1297898, 1297904, 1297905, 1297966, 1297971, 1298674],
  3488: [1295704, 1295713, 1295767, 1295808, 1295984, 1296016, 1296425, 1308537, 1312982, 1317826],
  3489: [1292098, 1292099, 1292100, 1292119, 1308190, 1308194, 1308207, 1308289, 1308290],
  3490: [1292396, 1292989, 1293002, 1293181, 1293251, 1293254, 1295195, 1305053, 1305327, 1305343],
};

type CastRange = NonNullable<SpellDetails['castRange']>;

// SpellMisc.RangeIndex joined to SpellRange. These are cast distances. Area
// effect geometry is defined separately and cannot be inferred from this table.
const CAST_RANGE_GROUPS: ReadonlyArray<readonly [CastRange, readonly number[]]> = [
  [[1, 0, 0, 0, 0, 0], [
    17731, 20203, 22686, 1214028, 1258041, 1258118, 1268815, 1269045, 1269047, 1269150,
    1269509, 1269585, 1269934, 1270427, 1270498, 1270648, 1271351, 1271352, 1272794, 1286114,
    1287664, 1288388, 1288972, 1289053, 1291635, 1292396, 1292989, 1293002, 1294510, 1294721,
    1295195, 1295767, 1296425, 1297871, 1297898, 1297904, 1297966, 1298427, 1298428, 1298437,
    1298438, 1298874, 1298920, 1298921, 1299020, 1299303, 1302496, 1304518, 1304522, 1305053,
    1305127, 1305327, 1306956, 1308537, 1312982,
  ]],
  [[0, 1, 0, 5, 0, 5], [19983]],
  [[0, 0, 0, 10, 0, 10], [17646, 1269603]],
  [[0, 0, 0, 15, 0, 15], [19633]],
  [[0, 0, 0, 20, 0, 20], [18500]],
  [[0, 0, 0, 30, 0, 30], [15847, 1279523]],
  [[0, 0, 0, 30, 0, 40], [1292383]],
  [[0, 0, 0, 40, 0, 40], [1292375]],
  [[0, 0, 0, 45, 0, 45], [18435]],
  [[0, 0, 0, 50, 0, 50], [1263733, 1263738, 1269532, 1294122, 1294620]],
  [[0, 0, 0, 60, 0, 60], [1302131]],
  [[0, 0, 0, 100, 0, 100], [
    1288389, 1288961, 1293181, 1293251, 1293254, 1293989, 1293991, 1294728, 1294848, 1295651,
    1295704, 1295713, 1295808, 1295984, 1296016, 1297971, 1305343, 1319611, 1319623, 1335338,
  ]],
  [[0, 0, 0, 200, 0, 200], [1269185, 1270810, 1286050, 1292369, 1292374, 1293030, 1293031, 1293889, 1299171]],
  [[0, 0, 0, 400, 0, 400], [1270643]],
  [[0, 0, 0, null, 0, null], [
    17086, 17087, 18392, 1271414, 1272446, 1289055, 1289927, 1292353, 1294914, 1295659,
    1295764, 1297001, 1297905, 1298674, 1299004, 1301177, 1308290, 1317826, 1335330,
  ]],
];

const CAST_RANGES = new Map(CAST_RANGE_GROUPS.flatMap(([range, ids]) => ids.map((id) => [id, range] as const)));

export function foreverRaidCastRange(id: number): CastRange | undefined {
  return CAST_RANGES.get(id);
}

interface SpellArea {
  radiusYd: number;
  coneAngleDeg?: number;
}

// Forever 1.60.1.71346 local DB2: SpellEffect.EffectRadiusIndex joins
// SpellRadius.Radius, and the two cones also have SpellTargetRestrictions.
// References to a child are limited to tooltips that name that effect ID.
const SPELL_AREAS: Readonly<Partial<Record<number, SpellArea>>> = {
  20203: { radiusYd: 20 },
  1250396: { radiusYd: 10 },
  1250494: { radiusYd: 15, coneAngleDeg: 60 },
  1289053: { radiusYd: 40, coneAngleDeg: 45 },
  1293254: { radiusYd: 25, coneAngleDeg: 50 },
  1294728: { radiusYd: 3 },
  1295651: { radiusYd: 5 }, // Damage spell 1295659.
  1295659: { radiusYd: 5 },
  1295713: { radiusYd: 3 },
  1298428: { radiusYd: 12 },
  1298438: { radiusYd: 5 },
};

export function foreverRaidSpellArea(id: number): SpellArea | undefined {
  return SPELL_AREAS[id];
}
