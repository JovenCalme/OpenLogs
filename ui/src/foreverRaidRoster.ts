import type { ForeverRaidInfo } from './api/types';

interface RaidBoss {
  id: number;
  zh: string;
  en: string;
  extra?: boolean;
}

// Forever 1.60.1.71346 DungeonEncounter and the localized completion criteria.
// The order matches the criteria list, except for the additional encounter at the end.
export const FOREVER_RAID_ROSTERS: Record<ForeverRaidInfo['kind'], readonly RaidBoss[]> = {
  barrowDeeps: [
    { id: 3491, zh: '寒嚎', en: 'Chillhowl' },
    { id: 3486, zh: '长者纠爪', en: 'Elder Tangleclaw' },
    { id: 3489, zh: '恐网者卡利斯', en: 'Khalith the Dreadspinner' },
    { id: 3483, zh: '悲伤之井', en: 'Well of Sorrow' },
    { id: 3484, zh: '阿梅斯拉克斯', en: 'Amethrax' },
    { id: 3487, zh: '德利纳尔·歌木', en: "Del'lynar Songwood" },
    { id: 3485, zh: '拉弗斯与达莉莎', en: 'Ravus and Darlissa' },
    { id: 3490, zh: '索尼娅·暗影之谷', en: 'Sonya Darkhallow' },
    { id: 3488, zh: '翁布里诺斯', en: 'Umbrinoth', extra: true },
  ],
  hyjalSummit: [
    { id: 3337, zh: '班达拉尔', en: 'Bandalar' },
    { id: 3344, zh: '腐朽古树', en: 'Ancient of Decay' },
    { id: 3339, zh: '迷时军团', en: 'Time-Lost Battalion' },
    { id: 3340, zh: '希尔维斯翠丝·暮歌', en: 'Sylvestris Dusksong' },
    { id: 3338, zh: '老暮暗潜伏者', en: 'Old Gloomlurker' },
    { id: 3345, zh: '深渊者加拉里斯', en: 'Gharalis the Abyssal' },
    { id: 3346, zh: '鬼影缠身的卡斯里斯', en: 'Kathris the Haunted' },
    { id: 3341, zh: '阿娜拉·寒风', en: 'Anara Chillwind' },
    { id: 3342, zh: '长者敏德雷尔', en: 'Elder Minderel' },
    { id: 3343, zh: '追踪者静风', en: 'Tracker Stillwind' },
    { id: 3347, zh: '荆棘议会', en: 'Council of Thorns' },
    { id: 3348, zh: '缚梦者尼苏斯', en: 'Nythus the Dreambound' },
    { id: 3349, zh: '荒野之王', en: 'The Wild King' },
  ],
  onyxiasLair: [
    { id: 1084, zh: '奥妮克希亚', en: 'Onyxia' },
  ],
};
