import { useEffect, useSyncExternalStore } from 'react';
import classesSpecs from '../../crates/openlogs-gamedata/data/classes_specs.json';
import { type IconTables, iconTables, loadIconTables, spellIconName, subscribeIconTables } from './gameData';
import { imageUrl, onlineIconUrl } from './imageBase';
import { foreverSpellIcon } from './foreverAssets';
import { foreverDungeonBossPortrait } from './foreverDungeonArt';
import { foreverBossPortrait } from './foreverRaidAssets';
import { MELEE_ICON, classIconName, portraitPath } from './imagePaths';
import sceneCatalogue from './components/replay/scene3dCatalogue.json';
import { classicRaidData, isClassicRaidGame, type ClassicBossAsset } from './classicRaidData';

/** What a game icon shows: `spell/<id>`, `class/<id>`, `icon/<name>` or `boss/<encounter id>`. */
export type IconRef = string;

export const spellIcon = (spellId: number): IconRef => `spell/${spellId}`;
export const classIcon = (classId: number): IconRef => `class/${classId}`;
/** A spec's icon, by the icon name the service sends with the player. */
export const specIcon = (icon: string): IconRef => `spec/${icon}`;
export const namedIcon = (name: string): IconRef => `icon/${name}`;
/** A boss's Encounter Journal portrait; none for encounters without one. */
export const bossIcon = (encounterId: number): IconRef => `boss/${encounterId}`;
export const bossNpcIcon = (npcId: number): IconRef => `boss-npc/${npcId}`;

const classTokens = new Map(classesSpecs.classes.map((c) => [c.id, c.token]));
export const classTokenFor = (id: number) => classTokens.get(id) ?? null;
const specIcons = new Set(classesSpecs.specs.map(spec => spec.icon));
const playerIconUrl = (name: string) => `${import.meta.env.BASE_URL}player-icons/${name}.jpg`;

/** PNG export must stay readable by canvas even when game icons resolve to a CDN. */
export function localPlayerIcons(spec: string | null, token: string | null): string[] {
  const urls: string[] = [];
  const src = spec && iconSrc(specIcon(spec), iconTables());
  if (src && new URL(src, document.baseURI).origin === location.origin) urls.push(src);
  if (token && /^[a-z]+$/i.test(token)) urls.push(playerIconUrl(classIconName(token)));
  return urls;
}

type BossPortrait = { mesh: string; directory?: string; portrait?: string; portraitFor?: number };
const foreverBosses: Readonly<Record<string, BossPortrait>> = sceneCatalogue.forever.bosses;
const nativePortrait = (boss?: BossPortrait) => boss?.directory && boss.portrait
  ? `${import.meta.env.BASE_URL}${boss.directory}/${boss.portrait}.webp` : null;
const nativeEncounterPortraits = new Map(Object.values(foreverBosses).flatMap((boss) =>
  boss.portraitFor === undefined ? [] : [[boss.portraitFor, nativePortrait(boss)] as const]));

const classicPortrait = (boss?: ClassicBossAsset) => boss?.portrait
  ? `${import.meta.env.BASE_URL}${boss.directory}/${boss.portrait}.webp` : null;

/** The image URL of `ref`; `null` when there is none, also while the tables are loading. */
export function iconSrc(ref: IconRef, tables: IconTables): string | null {
  const slash = ref.indexOf('/');
  const kind = ref.slice(0, slash);
  const value = ref.slice(slash + 1);
  const icon = (name: string | null | undefined) => {
    if (!name || tables.localIcons === null) return null;
    if (tables.game === 'forever' && tables.localIcons?.png?.has(name)) {
      return `${import.meta.env.BASE_URL}game-data/forever/spell-icons/${name}.png`;
    }
    if (tables.localIcons?.webp?.has(name)) {
      const directory = tables.game === 'forever' ? 'forever/' : '';
      return `${import.meta.env.BASE_URL}game-data/${directory}icons/${name}.webp`;
    }
    return onlineIconUrl(name);
  };
  switch (kind) {
    case 'spell': {
      const id = Number(value);
      if (isClassicRaidGame(tables.game)) {
        const catalogue = tables.classicSpellIcons;
        const file = id === 0 ? catalogue?.melee : catalogue?.spells[id] ?? catalogue?.unknown;
        return file === undefined ? null : `${import.meta.env.BASE_URL}game-data/classic-clients/${tables.game}/spell-icons/${file}.png`;
      }
      if (id === 0) return icon(MELEE_ICON);
      const local = tables.game === 'forever' ? foreverSpellIcon(id) : null;
      if (local) return local;
      return icon(tables.spells && spellIconName(tables.spells, id));
    }
    case 'class': {
      const token = classTokens.get(Number(value));
      return token ? playerIconUrl(classIconName(token)) : null;
    }
    case 'spec':
      return specIcons.has(value) ? playerIconUrl(value) : icon(value);
    case 'icon':
      return icon(value);
    case 'boss-npc': {
      const catalogue = classicRaidData(tables.game)?.bossAssets;
      if (catalogue) return classicPortrait(Object.values(catalogue.encounters).flat()
        .find((boss) => boss.npcId === Number(value) && boss.portrait));
      return tables.game === 'forever' ? nativePortrait(foreverBosses[value]) : null;
    }
    case 'boss': {
      if (tables.game === 'forever') {
        const id = Number(value);
        return nativeEncounterPortraits.get(id) ?? foreverBossPortrait(id) ?? foreverDungeonBossPortrait(undefined, id);
      }
      if (isClassicRaidGame(tables.game)) return classicPortrait(
        classicRaidData(tables.game)?.bossAssets?.encounters[Number(value)]?.find((boss) => boss.portrait));
      const portrait = tables.portraits?.[value];
      return portrait ? imageUrl(portraitPath(portrait)) : null;
    }
    default:
      return null;
  }
}

/** Resolves an icon for an `<img>`, loading the icon tables on first use. */
export function useIconSrc(ref: IconRef | null): string | null {
  const tables = useSyncExternalStore(subscribeIconTables, iconTables);
  useEffect(loadIconTables, []);
  return ref === null ? null : iconSrc(ref, tables);
}
