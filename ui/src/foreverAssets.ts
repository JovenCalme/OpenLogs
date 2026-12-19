import type { RunInfo } from './api/types';
import { foreverDungeonMaps, type ForeverDungeonArtKey } from './foreverDungeonArt';
import { foreverDungeonSpell, foreverDungeonSpellImage } from './foreverDungeonSpells';
import { foreverRaidSpell, foreverSpellImage } from './foreverRaidAssets';

export function foreverSpellInfo(spellId: number) {
  return foreverDungeonSpell(spellId) ?? foreverRaidSpell(spellId);
}

export function foreverSpellIcon(spellId: number): string | null {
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
