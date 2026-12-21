import { useMemo } from 'react';
import type { TalentLayout } from '../../gameData';
import { createArchonHook } from './useArchonBuilds';
import { indexRetail, validateRetail } from './retailTalents';
import bundled from './retailBuilds.json';

const useSnapshot = createArchonHook('retailBuilds.json', 'openlogs.archon.retail.github.v1', bundled, validateRetail);

export function useRetailBuilds(layouts: Record<string, TalentLayout> | null | undefined) {
  const { snapshot, ...update } = useSnapshot(layouts);
  const builds = useMemo(() => indexRetail(snapshot), [snapshot]);
  return { ...update, builds };
}
