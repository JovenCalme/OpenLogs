import type { PlayerRef } from '../../api/types';
import { locale, localizeChinese, t } from '../../i18n/i18n';
import { catalogues, type PreparationRow } from './preparationModel';

// RaidPrep 1.60.1.17 groups supplies by loadout. Use Forever aura IDs for
// the guide only. Inventory quantities and recommendations cannot prove use.
type Group = {
  label: 'attributes' | 'attack' | 'defense' | 'regen' | 'spell' | 'crit' | 'agility';
  // A row is a combination. "one" accepts any complete row, "all" lists
  // independent effects that may be used together.
  mode: 'one' | 'all';
  rows: number[][];
};
const attributes: Group = { label: 'attributes', mode: 'one', rows: [[17538, 16323], [17538, 11405], [1250986, 11334]] };
const attack: Group = { label: 'attack', mode: 'one', rows: [[16329], [17038]] };
const defense: Group = { label: 'defense', mode: 'one', rows: [[1250920], [1250931]] };
const crit: Group = { label: 'crit', mode: 'one', rows: [[1250986], [17538], [1250940], [1250941], [1250981]] };
const independent = (label: Group['label'], ...ids: number[]): Group =>
  ({ label, mode: 'all', rows: ids.map(id => [id]) });
const regen = independent('regen', 3223, 1250948);
const melee = (recovery: Group, ...schools: number[]) =>
  [attributes, attack, defense, recovery, independent('spell', 17539, ...schools, 7844)];
const caster = (...schools: number[]) => [independent('spell', 17539, ...schools), crit, regen, defense];

function groups(player: PlayerRef): Group[] {
  const { role, classToken, specName } = player;
  if (role === 'healer') return [independent('spell', 1250926), crit, regen, defense];
  if (role === 'tank') {
    const tank = [attributes, attack, independent('defense', 1250920)];
    return classToken === 'PALADIN'
      ? [...tank, regen, independent('spell', 17539, 1310077)]
      : [...tank, classToken === 'WARRIOR' ? independent('regen', 3223) : regen];
  }
  if (role !== 'damage') return [];
  switch (classToken) {
    case 'WARRIOR':
    case 'ROGUE': return melee(independent('regen', 3223));
    case 'PALADIN': return melee(regen, 1310077);
    case 'HUNTER': return [independent('agility', 17538), independent('attack', 16329), defense, regen];
    case 'WARLOCK':
    case 'PRIEST': return caster(11474, 7844);
    case 'MAGE': return caster(21920, 7844);
    case 'SHAMAN':
      if (specName === 'Enhancement Shaman') return melee(regen, 1250972);
      return specName === 'Elemental Shaman' ? caster(1250972) : [];
    case 'DRUID':
      if (specName === 'Feral Combat Druid') return melee(regen);
      return specName === 'Balance Druid' ? caster(1250972) : [];
    default: return [];
  }
}

export function ForeverElixirGuide({ row }: { row: PreparationRow }) {
  const guide = groups(row.player);
  if (!guide.length || row.checks.elixir === 'unknown') return null;
  const seen = new Set(row.effects.elixir.filter(effect => effect.opening).map(effect => effect.spellId));
  const label = (id: number) => {
    const def = catalogues.forever.auras[id];
    const name = locale === 'en-US' ? def.nameEn ?? def.name : localizeChinese(def.name);
    return seen.has(id) ? '✓ ' + name : name;
  };
  return <details className="prep-guide muted">
    <summary>{t('prep.guide')}</summary>
    <p>{t('prep.guideHint')}</p>
    {guide.map(({ label: key, mode, rows }) => {
      const matched = (ids: number[]) => ids.every(id => seen.has(id));
      const complete = mode === 'one' ? rows.some(matched) : rows.every(matched);
      return <div key={key}>
        <b>{t(`prep.group.${key}`)}{complete && ' ✓'}</b>
        <div>{rows.map(ids => ids.map(label).join(' + ')).join(mode === 'one' ? t('prep.or') : ' · ')}</div>
      </div>;
    })}
  </details>;
}
