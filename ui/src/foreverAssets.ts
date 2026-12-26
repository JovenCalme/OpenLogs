import consumables from '../../crates/openlogs-gamedata/data/forever-consumables.json';
import type { RunInfo } from './api/types';
import { foreverDungeonMaps, type ForeverDungeonArtKey } from './foreverDungeonArt';
import { foreverDungeonSpell, foreverDungeonSpellImage } from './foreverDungeonSpells';
import { foreverRaidSpell, foreverSpellImage } from './foreverRaidAssets';

export function foreverSpellInfo(spellId: number) {
  return foreverDungeonSpell(spellId) ?? foreverRaidSpell(spellId);
}

// Several potion spells use the client's generic "temp" icon. Use the local
// Major Healing and Major Mana bottle art unless the item has its own icon.
const consumableIcons = new Map(consumables.consumables.map(item => [
  item.spell_id,
  item.item_icon ?? (item.kind === 'health_potion' ? 'inv_potion_54' : item.kind === 'mana_potion' ? 'inv_potion_76' : null),
]));

export function foreverSpellIcon(spellId: number): string | null {
  const icon = consumableIcons.get(spellId);
  if (icon) return `${import.meta.env.BASE_URL}game-data/forever/spell-icons/${icon}.png`;
  return foreverDungeonSpellImage(spellId) ?? foreverSpellImage(spellId);
}

export function foreverRunMaps(run: RunInfo) {
  let key: ForeverDungeonArtKey;
  switch (run.instanceId) {
    case 229:
      key = run.blackrockSpireWing ? `blackrock-${run.blackrockSpireWing}` : 'blackrock';
      break;
    case 289:
      key = 'scholomance';
      break;
    case 329:
      key = 'stratholme';
      break;
    default:
      return [];
  }
  return foreverDungeonMaps(key);
}
