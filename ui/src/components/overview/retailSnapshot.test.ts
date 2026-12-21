import { expect, it } from 'vitest';
import type { PlayerRef } from '../../api/types';
import type { TalentLayout } from '../../gameData';
import retailManifest from '../../../public/game-data/manifest.json';
import retailLayouts from '../../../public/game-data/talent-layouts.json';
import snapshot from './retailBuilds.json';
import { compareRetail, type RetailScope } from './retailTalents';
import traitDefinitions from './retailTraitDefinitions.json';

const scopes: RetailScope[] = [
  { kind: 'mythicPlus', level: 10, bracket: 'standard' },
  { kind: 'mythicPlus', level: 25, bracket: 'high' },
  { kind: 'raid', difficulty: 'normal' },
  { kind: 'raid', difficulty: 'heroic' },
  { kind: 'raid', difficulty: 'mythic' },
];

// Release builds can refresh game data before running tests. The checked-in layout
// and definition table share the pinned build used to verify the snapshot.
it.skipIf(retailManifest.build !== traitDefinitions.build)('maps all shipped Retail plans onto their specialization and one hero tree', () => {
  const layouts = retailLayouts.layouts as unknown as Record<string, TalentLayout>;
  const found = new Set<string>();
  for (const [id, layout] of Object.entries(layouts)) {
    const player: PlayerRef = {
      actorId: 1, name: 'Test', specId: Number(id), specName: null, specIcon: null, classId: null, classToken: null, role: null,
    };
    for (const scope of scopes) {
      const reference = compareRetail(player, undefined, layout, scope);
      expect(reference, JSON.stringify({ id, scope })).toBeDefined();
      const { url, picks } = reference!;
      expect(found.has(url), url).toBe(false);
      found.add(url);
      expect(picks.length, url).toBeGreaterThan(40);
      expect(new Set(picks.map(pick => pick.entry)).size, url).toBe(picks.length);
      const selectedHeroTrees = layout.hero.filter(tree => picks.some(pick => tree.nodes.some(node => node.id === pick.node)));
      expect(selectedHeroTrees, url).toHaveLength(1);
      const heroChoice = layout.heroChoices?.find(choice => choice.tree === selectedHeroTrees[0].id);
      if (heroChoice) expect(picks, url).toContainEqual({ node: heroChoice.node, entry: heroChoice.entry, rank: 1 });
    }
  }
  expect(found).toEqual(new Set(snapshot.builds.map(build => build.url)));
});
