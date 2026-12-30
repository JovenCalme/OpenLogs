import { describe, expect, it } from 'vitest';
import { decodeSpellIcons } from './gameData';
import { bossIcon, bossNpcIcon, classIcon, iconSrc, localPlayerIcons, namedIcon, spellIcon } from './icons';

const ICONS = 'https://render.worldofwarcraft.com/us/icons/56/';

describe('iconSrc', () => {
  it('keeps local player art in spec then class order for PNG export', () => {
    expect(localPlayerIcons('spell_holy_magicalsentry', 'MAGE')).toEqual([
      '/player-icons/spell_holy_magicalsentry.jpg', '/player-icons/classicon_mage.jpg',
    ]);
    expect(localPlayerIcons(null, 'MAGE')).toEqual(['/player-icons/classicon_mage.jpg']);
    expect(localPlayerIcons('unknown-spec', null)).toEqual([]);
  });

  const tables = {
    // Spells 5, 99 and 44425; 99 and 44425 share an icon.
    spells: decodeSpellIcons({ names: ['spell_normal', 'spell_holy_magicalsentry'], ids: [5, 94, 44326], icons: [0, 1, 1] }),
    portraits: { '3492': 'ui-ej-boss-ulatek' },
    mapArt: null,
  };

  it('finds spell icons in the exported table', () => {
    expect(iconSrc(spellIcon(5), tables)).toBe(`${ICONS}spell_normal.jpg`);
    expect(iconSrc(spellIcon(44425), tables)).toBe(`${ICONS}spell_holy_magicalsentry.jpg`);
    expect(iconSrc(spellIcon(6), tables)).toBeNull();
    expect(iconSrc(spellIcon(0), tables)).toBe(`${ICONS}ability_meleedamage.jpg`);
    expect(iconSrc(spellIcon(5), { spells: null, portraits: null, mapArt: null }), 'tables still loading').toBeNull();
  });

  it('knows class icons without game data and boss portraits with it', () => {
    const none = { spells: null, portraits: null, mapArt: null };
    expect(iconSrc(classIcon(8), none)).toBe('/player-icons/classicon_mage.jpg');
    expect(iconSrc(bossIcon(3492), tables)).toBe('https://wow.zamimg.com/images/wow/journal/ui-ej-boss-ulatek.png');
    expect(iconSrc(bossIcon(1), tables)).toBeNull();
  });

  it('uses the local client art for Forever bosses and their mechanics', () => {
    const forever = { ...tables, game: 'forever' } as const;
    const portrait = '/replay3d-forever-raid-bosses/barrow-259911-portrait.webp';
    expect(iconSrc(bossNpcIcon(259911), forever)).toBe(portrait);
    expect(iconSrc(bossIcon(3487), forever)).toBe(portrait);
    expect(iconSrc(bossNpcIcon(271308), forever)).toContain('/barrow-271308-portrait.webp');
    expect(iconSrc(bossIcon(3489), forever)).toContain('/barrow-259902-portrait.webp');
    expect(iconSrc(bossNpcIcon(254472), forever)).toBe(iconSrc(bossNpcIcon(250077), forever));
    expect(iconSrc(bossIcon(3345), forever)).toContain('/hyjal-250075-portrait.webp');
    expect(iconSrc(bossNpcIcon(259911), tables)).toBeNull();
    const offline = { ...forever, localIcons: { png: new Set(['spell_normal']) } };
    expect(iconSrc(spellIcon(5), offline)).toBe('/game-data/forever/spell-icons/spell_normal.png');
    expect(iconSrc(spellIcon(99), offline)).toBe(`${ICONS}spell_holy_magicalsentry.jpg`);
    expect(iconSrc(spellIcon(1295651), forever)).toBe('/forever-assets/spells/1295651.webp');
  });

  it('resolves gear, talents and spells locally before contacting any CDN', () => {
    const localIcons = { png: new Set(['ability_parry']), webp: new Set(['inv_sword_04', 'spell_normal']) };
    const forever = { ...tables, game: 'forever', localIcons } as const;
    expect(iconSrc(namedIcon('ability_parry'), forever)).toBe('/game-data/forever/spell-icons/ability_parry.png');
    expect(iconSrc(namedIcon('inv_sword_04'), forever)).toBe('/game-data/forever/icons/inv_sword_04.webp');
    expect(iconSrc(spellIcon(5), forever)).toBe('/game-data/forever/icons/spell_normal.webp');
    expect(iconSrc(namedIcon('inv_sword_04'), { ...tables, game: 'retail', localIcons })).toBe('/game-data/icons/inv_sword_04.webp');
    expect(iconSrc(namedIcon('inv_sword_04'), { ...forever, localIcons: null })).toBeNull();
    expect(iconSrc(namedIcon('unknown'), forever)).toBe(ICONS + 'unknown.jpg');
  });

  it('keeps the same spell ID and unknown icons isolated by Classic client', () => {
    const titan = { ...tables, game: 'titan', classicSpellIcons: { build: '3.80.2', unknown: 134400, melee: 132223, spells: { 5: 100 } } } as const;
    const pandaria = { ...tables, game: 'pandaria', classicSpellIcons: { build: '5.5.4', unknown: 134400, melee: 132223, spells: { 5: 200 } } } as const;
    expect(iconSrc(spellIcon(5), titan)).toBe('/game-data/classic-clients/titan/spell-icons/100.png');
    expect(iconSrc(spellIcon(5), pandaria)).toBe('/game-data/classic-clients/pandaria/spell-icons/200.png');
    expect(iconSrc(spellIcon(44425), titan)).toBe('/game-data/classic-clients/titan/spell-icons/134400.png');
    expect(iconSrc(spellIcon(0), pandaria)).toBe('/game-data/classic-clients/pandaria/spell-icons/132223.png');
    expect(iconSrc(spellIcon(44425), { ...tables, game: 'pandaria' })).toBeNull();
  });
});

it('uses local Forever potion bottles and the Dark Rune item icon instead of generic spell art', () => {
  const tables = { game: 'forever', spells: null, portraits: null, mapArt: null } as const;
  for (const [id, name] of [[17534, 'inv_potion_54'], [17531, 'inv_potion_76'], [27869, 'spell_shadow_sealofkings']] as const) {
    expect(iconSrc(spellIcon(id), tables)).toBe('/game-data/forever/spell-icons/' + name + '.png');
    expect(iconSrc(spellIcon(id), { ...tables, game: 'retail' })).toBeNull();
  }
});
