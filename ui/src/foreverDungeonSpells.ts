const ASSETS = `${import.meta.env.BASE_URL}forever-assets/spells/`;

type DungeonSpell = {
  name: string;
  nameEn: string;
  zh: string;
  en: string;
  icon: number;
};

// 1.60.1.71346 SpellName, Spell, SpellMisc and SpellEffect. Skill IDs are observed in combat.
const SPELLS: Readonly<Record<number, DungeonSpell>> = {
  3391: { name: "痛击", nameEn: "Thrash", zh: "首领获得额外的攻击次数。", en: "Grants the boss extra attacks.", icon: 132152 },
  4962: { name: "覆体之网", nameEn: "Encasing Webs", zh: "定身目标并延长其攻击间隔。", en: "Roots the target and lengthens its attack interval.", icon: 136022 },
  5568: { name: "践踏", nameEn: "Trample", zh: "对附近的敌人造成武器伤害。", en: "Deals weapon damage to nearby enemies.", icon: 136063 },
  6016: { name: "刺穿护甲", nameEn: "Pierce Armor", zh: "降低目标护甲。", en: "Lowers the target’s armor.", icon: 136231 },
  6136: { name: "冰冻", nameEn: "Chilled", zh: "降低目标的移动速度并延长其攻击间隔。", en: "Slows movement and lengthens the target’s attack interval.", icon: 135843 },
  8245: { name: "腐蚀酸液", nameEn: "Corrosive Acid", zh: "降低附近敌人的护甲。", en: "Lowers the armor of nearby enemies.", icon: 136007 },
  8269: { name: "狂怒", nameEn: "Enrage", zh: "提高首领的攻击速度和物理伤害。", en: "Increases the boss’s attack speed and physical damage.", icon: 136224 },
  8379: { name: "缴械", nameEn: "Disarm", zh: "使目标暂时无法使用武器。", en: "Temporarily prevents the target from using its weapon.", icon: 132343 },
  8398: { name: "连发寒冰箭", nameEn: "Frostbolt Volley", zh: "对附近敌人造成冰霜伤害并减速。", en: "Deals Frost damage to nearby enemies and slows them.", icon: 135846 },
  8994: { name: "放逐术", nameEn: "Banish", zh: "暂时使一名敌人无法行动，被放逐者在期间免疫伤害。", en: "Prevents one enemy from acting and makes it immune to damage while banished.", icon: 136135 },
  10101: { name: "击退", nameEn: "Knock Away", zh: "对目标造成武器伤害并击退。", en: "Deals weapon damage and knocks the target back.", icon: 132939 },
  10887: { name: "群体打击", nameEn: "Crowd Pummel", zh: "攻击附近敌人，并有概率打断施法及暂时封锁该系法术。", en: "Strikes nearby enemies and can interrupt and briefly lock out the affected spell school.", icon: 132938 },
  12040: { name: "暗影之盾", nameEn: "Shadow Shield", zh: "首领获得吸收伤害的护盾，近战攻击者会受到反击伤害。", en: "Shields the boss and damages melee attackers.", icon: 136121 },
  12096: { name: "恐惧术", nameEn: "Fear", zh: "恐惧一名敌人，使其暂时逃跑。", en: "Fears one target, causing it to flee briefly.", icon: 136183 },
  12097: { name: "刺穿护甲", nameEn: "Pierce Armor", zh: "降低目标护甲。", en: "Lowers the target’s armor.", icon: 136231 },
  12528: { name: "沉默", nameEn: "Silence", zh: "沉默附近敌人，使其暂时无法施法。", en: "Silences nearby enemies and temporarily prevents spellcasting.", icon: 135975 },
  12542: { name: "恐惧术", nameEn: "Fear", zh: "恐惧一名敌人，使其暂时逃跑。", en: "Fears one target, causing it to flee briefly.", icon: 136183 },
  12882: { name: "拍翼", nameEn: "Wing Flap", zh: "击退首领正面锥形范围内的敌人。", en: "Knocks back enemies in a cone in front of the boss.", icon: 136022 },
  13376: { name: "火焰之盾", nameEn: "Fire Shield", zh: "首领的火焰之盾对攻击者造成火焰伤害。", en: "The boss’s Fire Shield deals Fire damage to attackers.", icon: 135817 },
  13736: { name: "旋风斩", nameEn: "Whirlwind", zh: "持续旋转攻击附近的敌人。", en: "Repeatedly strikes nearby enemies.", icon: 132369 },
  13738: { name: "撕裂", nameEn: "Rend", zh: "使目标流血，持续受到物理伤害。", en: "Causes the target to bleed for periodic Physical damage.", icon: 132155 },
  13747: { name: "减速术", nameEn: "Slow", zh: "降低目标的移动速度并延长其攻击间隔。", en: "Slows movement and lengthens the target’s attack interval.", icon: 136091 },
  14099: { name: "全力一击", nameEn: "Mighty Blow", zh: "对目标造成武器伤害并击退。", en: "Deals weapon damage and knocks the target back.", icon: 132939 },
  14100: { name: "恐惧怒吼", nameEn: "Terrifying Roar", zh: "恐惧附近敌人，使其暂时逃跑。", en: "Fears nearby enemies, causing them to flee briefly.", icon: 132111 },
  14515: { name: "统御意志", nameEn: "Dominate Mind", zh: "暂时控制一个敌对人型目标。", en: "Temporarily takes control of a hostile humanoid.", icon: 136206 },
  15550: { name: "践踏", nameEn: "Trample", zh: "对附近敌人造成物理伤害。", en: "Deals Physical damage to nearby enemies.", icon: 136063 },
  15570: { name: "献祭", nameEn: "Immolate", zh: "灼烧目标，随后持续造成火焰伤害。", en: "Burns the target and deals additional Fire damage over time.", icon: 135817 },
  15584: { name: "顺劈斩", nameEn: "Cleave", zh: "对主目标以及附近的其他目标造成武器伤害。", en: "Deals weapon damage to the primary target and nearby enemies.", icon: 132338 },
  15586: { name: "治疗术", nameEn: "Heal", zh: "治疗友方目标。", en: "Heals an ally.", icon: 135915 },
  15588: { name: "雷霆一击", nameEn: "Thunderclap", zh: "对附近敌人造成自然伤害，并降低其移动和攻击速度。", en: "Deals Nature damage to nearby enemies and slows their movement and attacks.", icon: 136105 },
  15708: { name: "致死打击", nameEn: "Mortal Strike", zh: "对目标造成武器伤害，并降低其受到的治疗。", en: "Deals weapon damage and reduces healing received by the target.", icon: 132355 },
  15754: { name: "顺劈斩", nameEn: "Cleave", zh: "对主目标以及附近的其他目标造成武器伤害。", en: "Deals weapon damage to the primary target and nearby enemies.", icon: 132338 },
  15791: { name: "奥术飞弹", nameEn: "Arcane Missiles", zh: "向目标发射飞弹，造成奥术伤害。", en: "Fires missiles that deal Arcane damage to the target.", icon: 136096 },
  16046: { name: "冲击波", nameEn: "Blast Wave", zh: "对附近敌人造成火焰伤害并减速。", en: "Deals Fire damage to nearby enemies and slows them.", icon: 135903 },
  16098: { name: "血之诅咒", nameEn: "Curse of Blood", zh: "提高附近敌人受到的物理伤害。", en: "Increases Physical damage taken by nearby enemies.", icon: 136189 },
  16103: { name: "召唤尖塔小蜘蛛", nameEn: "Summon Spire Spiderling", zh: "召唤尖塔小蜘蛛协助战斗。", en: "Summons Spire Spiderlings.", icon: 135849 },
  16104: { name: "结晶", nameEn: "Crystallize", zh: "昏迷首领正面锥形范围内的敌人。", en: "Stuns enemies in a cone in front of the boss.", icon: 136222 },
  16128: { name: "感染撕咬", nameEn: "Infected Bite", zh: "持续造成自然伤害，并提高目标受到的物理伤害。", en: "Deals Nature damage over time and increases Physical damage taken.", icon: 136127 },
  16144: { name: "火焰冲击", nameEn: "Fire Blast", zh: "对目标造成火焰伤害。", en: "Deals Fire damage to the target.", icon: 135807 },
  16419: { name: "烈焰风暴", nameEn: "Flamestrike", zh: "灼烧指定区域并留下持续伤害。", en: "Burns a selected area and leaves periodic damage.", icon: 135826 },
  16467: { name: "基尔图诺斯变形", nameEn: "Kirtonos Transform", zh: "基尔图诺斯施放变形并刷新自身效果。", en: "Kirtonos casts a transformation and refreshes its aura.", icon: 136122 },
  16468: { name: "蛛后的乳汁", nameEn: "Mother's Milk", zh: "令附近敌人中毒。中毒者及其附近盟友会周期性地被定身，清除毒素可终止此效果。", en: "Poisons nearby enemies, periodically rooting the victim and nearby allies until dispelled.", icon: 132104 },
  16509: { name: "撕裂", nameEn: "Rend", zh: "使目标流血，持续受到物理伤害。", en: "Causes the target to bleed for periodic Physical damage.", icon: 132155 },
  16536: { name: "烈焰打击", nameEn: "Flame Buffet", zh: "对目标造成火焰伤害，并提高其随后受到的火焰伤害。", en: "Deals Fire damage and increases further Fire damage taken.", icon: 135807 },
  16565: { name: "女妖哀嚎", nameEn: "Banshee Wail", zh: "以哀嚎对目标造成暗影伤害。", en: "Wails at a target, dealing Shadow damage.", icon: 136197 },
  16636: { name: "狂暴冲锋", nameEn: "Berserker Charge", zh: "冲向目标，造成武器伤害并击退。", en: "Charges, damages, and knocks back the target.", icon: 132337 },
  16727: { name: "战争践踏", nameEn: "War Stomp", zh: "对附近敌人造成武器伤害，并击退、昏迷他们。", en: "Deals weapon damage to nearby enemies, knocking them back and stunning them.", icon: 132091 },
  16785: { name: "火焰突变", nameEn: "Flamebreak", zh: "对附近敌人造成火焰伤害并击退。", en: "Deals Fire damage to nearby enemies and knocks them back.", icon: 135903 },
  16788: { name: "火球术", nameEn: "Fireball", zh: "对目标造成火焰伤害。", en: "Deals Fire damage to the target.", icon: 135812 },
  16789: { name: "怒气", nameEn: "Rage", zh: "提高首领的攻击速度和物理伤害。", en: "Increases the boss’s attack speed and physical damage.", icon: 136224 },
  16791: { name: "狂暴怒火", nameEn: "Furious Anger", zh: "首领反复施放可叠加的狂暴，提高自身物理伤害和攻击速度。", en: "Applies a stacking enrage that boosts Physical damage and attack speed.", icon: 136224 },
  16793: { name: "吸血一击", nameEn: "Draining Blow", zh: "吸取目标的生命值为首领恢复生命。", en: "Drains the target’s health to heal the boss.", icon: 136130 },
  16795: { name: "地穴甲虫", nameEn: "Crypt Scarabs", zh: "召唤地穴甲虫协助战斗。", en: "Summons Crypt Scarabs to fight for the boss.", icon: 136128 },
  16805: { name: "燃烧", nameEn: "Conflagration", zh: "使目标恐慌并持续受到火焰伤害，期间还会灼伤其附近盟友。", en: "Panics and burns the target over time, also scorching nearby allies.", icon: 135818 },
  16867: { name: "女妖诅咒", nameEn: "Banshee Curse", zh: "降低附近敌人的攻击命中率。", en: "Reduces the attack hit chance of nearby enemies.", icon: 136020 },
  16869: { name: "寒冰之墓", nameEn: "Ice Tomb", zh: "将目标困在冰墓中，使其暂时无法行动。", en: "Traps the target in ice, preventing it from acting.", icon: 135852 },
  17228: { name: "暗影箭雨", nameEn: "Shadow Bolt Volley", zh: "向附近敌人发射暗影箭，造成暗影伤害。", en: "Hurls bolts that deal Shadow damage to nearby enemies.", icon: 136197 },
  17235: { name: "复活亡灵甲虫", nameEn: "Raise Undead Scarab", zh: "复活亡灵甲虫协助战斗。", en: "Raises an Undead Scarab to fight for the boss.", icon: 136132 },
  17238: { name: "吸取生命", nameEn: "Drain Life", zh: "持续吸取目标的生命值并治疗首领。", en: "Drains health from the target over time to heal the boss.", icon: 136169 },
  17244: { name: "占据", nameEn: "Possess", zh: "控制一名敌对人型目标，并暂时提高其生命值上限。", en: "Controls a hostile humanoid and temporarily raises its maximum health.", icon: 136129 },
  17289: { name: "暗影震击", nameEn: "Shadow Shock", zh: "对目标造成暗影伤害。", en: "Deals Shadow damage to the target.", icon: 136197 },
  17307: { name: "击昏", nameEn: "Knockout", zh: "对目标造成武器伤害、击退并使其昏迷。", en: "Deals weapon damage, knocks the target back, and stuns it.", icon: 132939 },
  17393: { name: "暗影箭", nameEn: "Shadow Bolt", zh: "对目标造成暗影伤害。", en: "Deals Shadow damage to the target.", icon: 136197 },
  17434: { name: "暗影箭", nameEn: "Shadow Bolt", zh: "对目标造成暗影伤害。", en: "Deals Shadow damage to the target.", icon: 136197 },
  17435: { name: "暗影箭", nameEn: "Shadow Bolt", zh: "对目标造成暗影伤害。", en: "Deals Shadow damage to the target.", icon: 136197 },
  17466: { name: "邪恶光环", nameEn: "Unholy Aura", zh: "周期性地对附近敌人造成暗影伤害。", en: "Repeatedly deals Shadow damage to nearby enemies.", icon: 136225 },
  17475: { name: "复活死者", nameEn: "Raise Dead", zh: "召唤骷髅协助首领。每个召唤事件有独立技能 ID。", en: "Raises a skeleton to aid the boss. Each summon has a separate spell ID.", icon: 136187 },
  17476: { name: "复活死者", nameEn: "Raise Dead", zh: "召唤骷髅协助首领。每个召唤事件有独立技能 ID。", en: "Raises a skeleton to aid the boss. Each summon has a separate spell ID.", icon: 136187 },
  17477: { name: "复活死者", nameEn: "Raise Dead", zh: "召唤骷髅协助首领。每个召唤事件有独立技能 ID。", en: "Raises a skeleton to aid the boss. Each summon has a separate spell ID.", icon: 136187 },
  17478: { name: "复活死者", nameEn: "Raise Dead", zh: "召唤骷髅协助首领。每个召唤事件有独立技能 ID。", en: "Raises a skeleton to aid the boss. Each summon has a separate spell ID.", icon: 136187 },
  17479: { name: "复活死者", nameEn: "Raise Dead", zh: "召唤骷髅协助首领。每个召唤事件有独立技能 ID。", en: "Raises a skeleton to aid the boss. Each summon has a separate spell ID.", icon: 136187 },
  17480: { name: "复活死者", nameEn: "Raise Dead", zh: "召唤骷髅协助首领。每个召唤事件有独立技能 ID。", en: "Raises a skeleton to aid the boss. Each summon has a separate spell ID.", icon: 136187 },
  17503: { name: "寒冰箭", nameEn: "Frostbolt", zh: "对目标造成冰霜伤害并减速。", en: "Deals Frost damage to the target and slows it.", icon: 135846 },
  17697: { name: "污染光环", nameEn: "Defiling Aura", zh: "降低附近敌人的暗影抗性，效果在范围内刷新。", en: "Lowers the Shadow resistance of nearby enemies and refreshes while they remain in range.", icon: 136163 },
  17773: { name: "召唤幻象", nameEn: "Summon Illusions", zh: "召唤幻象协助首领并干扰敌人。", en: "Summons illusions to fight for the boss and distract enemies.", icon: 136122 },
  17820: { name: "暗影迷雾", nameEn: "Veil of Shadow", zh: "降低附近敌人受到的治疗。", en: "Reduces healing received by nearby enemies.", icon: 136160 },
  17831: { name: "火焰的召唤", nameEn: "Call of the Grave", zh: "延迟对附近敌人造成暗影伤害。", en: "Deals delayed Shadow damage to nearby enemies.", icon: 136130 },
  17843: { name: "快速治疗", nameEn: "Flash Heal", zh: "治疗友方目标。", en: "Heals an ally.", icon: 135907 },
  17950: { name: "暗影之门", nameEn: "Shadow Portal", zh: "将目标传送到通灵学院内的另一处位置。", en: "Teleports the target to another location in Scholomance.", icon: 136192 },
  17963: { name: "破甲顺劈", nameEn: "Sundering Cleave", zh: "降低主目标和附近敌人的护甲，效果可叠加。", en: "Applies a stacking armor reduction to the target and nearby enemies.", icon: 132363 },
  18099: { name: "冰冻新星", nameEn: "Chill Nova", zh: "对附近敌人造成冰霜伤害并击退、减速。", en: "Deals Frost damage, knocks back nearby enemies, and slows them.", icon: 135848 },
  18101: { name: "冰冻", nameEn: "Chilled", zh: "降低目标的移动速度并延长其攻击间隔。", en: "Slows movement and lengthens the target’s attack interval.", icon: 135843 },
  18103: { name: "反手一击", nameEn: "Backhand", zh: "反手击打目标并使其昏迷。", en: "Strikes and stuns the target.", icon: 132939 },
  18144: { name: "飞扑", nameEn: "Swoop", zh: "对正面锥形范围内的敌人造成武器伤害并使其昏迷。", en: "Deals weapon damage and stuns enemies in a frontal cone.", icon: 132338 },
  18149: { name: "快速传染", nameEn: "Volatile Infection", zh: "感染目标，使其周期性地对附近盟友造成自然伤害。", en: "Infects a target, causing it to periodically deal Nature damage to nearby allies.", icon: 135914 },
  18151: { name: "毒害之灾", nameEn: "Noxious Catalyst", zh: "降低目标的自然抗性。", en: "Reduces the target’s Nature resistance.", icon: 135914 },
  18327: { name: "沉默", nameEn: "Silence", zh: "沉默附近敌人，使其暂时无法施法。", en: "Silences nearby enemies and temporarily prevents spellcasting.", icon: 135975 },
  18368: { name: "打击", nameEn: "Strike", zh: "打击目标，造成额外的近战伤害。", en: "Strikes the target for increased melee damage.", icon: 132282 },
  18376: { name: "腐蚀术", nameEn: "Corruption", zh: "对附近敌人施加持续暗影伤害。", en: "Deals Shadow damage over time to nearby enemies.", icon: 136118 },
  18399: { name: "烈焰风暴", nameEn: "Flamestrike", zh: "灼烧指定区域并留下持续伤害。", en: "Burns a selected area and leaves periodic damage.", icon: 135826 },
  18670: { name: "击退", nameEn: "Knock Away", zh: "对目标造成武器伤害并击退。", en: "Deals weapon damage and knocks the target back.", icon: 132939 },
  18671: { name: "痛苦诅咒", nameEn: "Curse of Agony", zh: "对附近敌人施加持续暗影伤害。", en: "Deals Shadow damage over time to nearby enemies.", icon: 136139 },
  18702: { name: "黑暗主宰诅咒", nameEn: "Curse of the Darkmaster", zh: "降低目标的力量与耐力。", en: "Reduces the target’s Strength and Stamina.", icon: 136121 },
  18763: { name: "冰冻术", nameEn: "Freeze", zh: "昏迷目标并持续造成冰霜伤害。", en: "Stuns the target and deals Frost damage over time.", icon: 135852 },
  27249: { name: "召唤鬼灵刺客", nameEn: "Summon Spectral Assassin", zh: "召唤鬼灵刺客协助战斗。", en: "Summons Spectral Assassins.", icon: 136129 },
  27286: { name: "暗影之怒", nameEn: "Shadow Wrath", zh: "对目标造成暗影伤害。", en: "Deals Shadow damage to the target.", icon: 136208 },
  27289: { name: "能量虹吸", nameEn: "Energy Siphon", zh: "为首领恢复生命值。", en: "Restores the boss’s health.", icon: 136135 },
  27338: { name: "暗影法杖", nameEn: "Shadow Staff", zh: "对目标周围的敌人造成暗影伤害。", en: "Deals Shadow damage around the target.", icon: 136137 },
  27382: { name: "暗影箭雨", nameEn: "Shadow Bolt Volley", zh: "首领施加暗影箭雨效果，实际伤害记为 #27383。", en: "Applies the Shadow Bolt Volley aura. Its damage is recorded as #27383.", icon: 136197 },
  27383: { name: "暗影箭雨", nameEn: "Shadow Bolt Volley", zh: "向附近敌人发射暗影箭，造成暗影伤害。", en: "Hurls bolts that deal Shadow damage to nearby enemies.", icon: 136197 },
  27687: { name: "召唤白骨爪牙", nameEn: "Summon Bone Minions", zh: "召唤白骨爪牙协助战斗。", en: "Calls Bone Minions into the fight.", icon: 136187 },
  27688: { name: "白骨之盾", nameEn: "Bone Shield", zh: "首领获得吸收伤害并反伤的护盾。", en: "Shields the boss and deals damage back to attackers.", icon: 136127 },
  27689: { name: "嗜血", nameEn: "Bloodlust", zh: "提高友方目标的攻击速度。", en: "Increases an ally’s attack speed.", icon: 136012 },
  27695: { name: "召唤白骨法师", nameEn: "Summon Bone Mages", zh: "召唤白骨法师协助战斗。", en: "Calls Bone Mages into the fight.", icon: 136187 },
};

// Encounter ID → observed skills cast by the named boss NPC. Overlapping encounters are attributed by NPC.
const ENCOUNTER_SPELLS: Readonly<Record<number, readonly number[]>> = {
  270: [16103, 16104, 16468], // 烟网蛛后
  273: [8269, 16128], // 奴役者基兹鲁尔
  274: [3391, 13738], // 哈雷肯
  3062: [13376, 16536], // 烈焰卫士艾博希尔
  3063: [13736, 15708], // 大酋长雷德·黑手
  3068: [14100, 15570, 16144, 16636, 16785, 16788], // 比斯巨兽
  3069: [12097, 15588, 15754, 16419, 16789, 16805], // 达基萨斯将军
  3070: [27249, 27286, 27289, 27338, 27382, 27383], // 瓦塔拉克公爵
  2801: [12040, 15791, 17950, 18702], // 黑暗院长加丁
  2802: [8269, 16509, 18103], // 瑟尔林·卡斯迪诺夫教授
  2803: [13747, 15586, 17831, 17843, 18376], // 讲师玛丽希亚
  2804: [8994, 16098, 17773], // 詹迪斯·巴罗夫
  2805: [6016, 8379, 12882, 16467, 18144], // 基尔图诺斯
  2806: [12528, 12542, 14515, 17289, 18671], // 伊露希亚·巴罗夫
  2807: [15570, 17466, 17820], // 阿雷克斯·巴罗夫
  2808: [8245, 18149, 18151], // 博学者普克尔特
  2809: [12040, 15754, 17228, 17697], // 马杜克·布莱克波尔
  2810: [8398, 12096, 18099, 18101, 18763], // 莱斯·霜语
  2811: [10101, 16727, 18368], // 血骨傀儡
  2812: [15550, 15584, 17963, 18670], // 拉文尼亚
  2813: [13376, 16046, 18399], // 维克图斯
  3055: [8269, 17228, 27687, 27688, 27689, 27695], // 库尔莫克
  479: [16565, 16867, 17244, 18327], // 安娜丝塔丽男爵夫人
  480: [4962, 6016, 16795, 17235], // 奈鲁布恩坎
  481: [6136, 16869, 17238, 17503], // 苍白的玛勒基
  482: [10887, 14099, 16791, 16793], // 巴瑟拉斯镇长
  483: [5568, 17307], // 吞咽者拉姆斯登
  484: [15708, 15754, 17393, 17434, 17435, 17466, 17475, 17476, 17477, 17478, 17479, 17480], // 瑞文戴尔男爵
};

export function foreverDungeonSpell(spellId: number): DungeonSpell | undefined {
  return SPELLS[spellId];
}

export function foreverDungeonSpells(encounterId: number): readonly number[] {
  return ENCOUNTER_SPELLS[encounterId] ?? [];
}

export function foreverDungeonSpellImage(spellId: number): string | null {
  const icon = foreverDungeonSpell(spellId)?.icon;
  return icon === undefined ? null : `${ASSETS}dungeon-${icon}.webp`;
}
