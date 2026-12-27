import { locale, localizeChinese } from './i18n';

// The log service formats these labels as a specialization followed by a class.
const zhCNSpecNames: Readonly<Record<string, string>> = {
  'Arms Warrior': '武器战士',
  'Fury Warrior': '狂怒战士',
  'Protection Warrior': '防护战士',
  'Holy Paladin': '神圣圣骑士',
  'Protection Paladin': '防护圣骑士',
  'Retribution Paladin': '惩戒圣骑士',
  'Beast Mastery Hunter': '野兽控制猎人',
  'Marksmanship Hunter': '射击猎人',
  'Survival Hunter': '生存猎人',
  'Assassination Rogue': '奇袭潜行者',
  'Combat Rogue': '战斗潜行者',
  'Outlaw Rogue': '狂徒潜行者',
  'Subtlety Rogue': '敏锐潜行者',
  'Discipline Priest': '戒律牧师',
  'Holy Priest': '神圣牧师',
  'Shadow Priest': '暗影牧师',
  'Blood Death Knight': '鲜血死亡骑士',
  'Frost Death Knight': '冰霜死亡骑士',
  'Unholy Death Knight': '邪恶死亡骑士',
  'Elemental Shaman': '元素萨满祭司',
  'Enhancement Shaman': '增强萨满祭司',
  'Restoration Shaman': '恢复萨满祭司',
  'Arcane Mage': '奥术法师',
  'Fire Mage': '火焰法师',
  'Frost Mage': '冰霜法师',
  'Affliction Warlock': '痛苦术士',
  'Demonology Warlock': '恶魔学识术士',
  'Destruction Warlock': '毁灭术士',
  'Brewmaster Monk': '酒仙武僧',
  'Mistweaver Monk': '织雾武僧',
  'Windwalker Monk': '踏风武僧',
  'Balance Druid': '平衡德鲁伊',
  'Feral Druid': '野性德鲁伊',
  'Feral Combat Druid': '野性战斗德鲁伊',
  'Guardian Druid': '守护德鲁伊',
  'Restoration Druid': '恢复德鲁伊',
  'Havoc Demon Hunter': '浩劫恶魔猎手',
  'Vengeance Demon Hunter': '复仇恶魔猎手',
  'Devourer Demon Hunter': '噬灭恶魔猎手',
  'Devastation Evoker': '湮灭唤魔师',
  'Preservation Evoker': '恩护唤魔师',
  'Augmentation Evoker': '增辉唤魔师',
};

export function localizeSpecName(name: string | null | undefined): string | null | undefined {
  if (!name || locale === 'en-US' || !Object.hasOwn(zhCNSpecNames, name)) return name;
  const chinese = zhCNSpecNames[name];
  if (locale === 'zh-CN') return chinese;
  return localizeChinese(chinese).replace('潛行者', '盜賊').replace('薩滿祭司', '薩滿')
    .replace('惡魔獵手', '惡魔獵人').replace('喚魔師', '喚能師').replace('奧術法師', '秘法法師');
}
