import { describe, expect, it } from 'vitest';
import type { ReplayCast, ReplayDeath, ReplayTrack } from '../../api/types';
import { indexScene3DCombat, scene3DPose } from './scene3dMotion';
import type { PlacedUnit } from './stageDraw';

function unit(kind: 'player' | 'boss', track: Partial<ReplayTrack> = {}, deaths: ReplayDeath[] = []): PlacedUnit {
  return {
    stage: {
      unit: { actor: 1, name: 'Unit', kind, classId: null, specId: null, specIcon: null, owner: null, addNumber: null },
      track: { actor: 1, t: [0, 1000], x: [0, 0], y: [0, 0], facing: [0, 0], map: [1, 1], ...track },
      deaths, raidMarkers: [], health: undefined, goneAfterMs: Infinity, classKey: null, label: 'Unit', icon: null, monogram: 'U',
    },
    x: 0, y: 0, sx: 0, sy: 0, facing: 0, stale: false, dead: deaths.length > 0,
  };
}

const cast = (startMs: number, endMs: number, outcome: ReplayCast['outcome'] = 'completed'): ReplayCast =>
  ({ caster: 1, spellId: 5, target: 2, startMs, endMs, outcome });

describe('3D replay motion', () => {
  it('derives stride from track movement and ignores floor changes and stale gaps', () => {
    const combat = indexScene3DCombat([]);
    const moving = unit('player', { x: [0, 6] });
    expect(Math.abs(scene3DPose(combat, moving, 125)[0])).toBeGreaterThan(.4);
    expect(scene3DPose(combat, { ...moving, stale: true }, 125)[0]).toBe(0);
    expect(scene3DPose(combat, unit('player', { x: [0, 6], map: [1, 2] }), 125)[0]).toBe(0);
    expect(scene3DPose(combat, unit('player', { x: [0, 18], t: [0, 3000] }), 125)[0]).toBe(0);
  });

  it('winds up an active cast and lunges only after a successful release', () => {
    const boss = unit('boss');
    const combat = indexScene3DCombat([cast(0, 1200), cast(2000, 2600, 'interrupted'), cast(4000, 4000)]);
    expect(scene3DPose(combat, boss, 300)[2]).toBeLessThan(-.2);
    expect(scene3DPose(combat, boss, 1264)[2]).toBeGreaterThan(.4);
    expect(scene3DPose(combat, boss, 2100)[2]).toBeLessThan(-.1);
    expect(scene3DPose(combat, boss, 2664)[2]).toBe(0);
    expect(scene3DPose(combat, boss, 4064)[2]).toBeGreaterThan(.4);
  });

  it('keeps a long cast active past an overlapping short interrupted cast', () => {
    const combat = indexScene3DCombat([cast(500, 700, 'interrupted'), cast(0, 2000)]);
    expect(scene3DPose(combat, unit('boss'), 1400)[2]).toBeLessThan(-.2);
  });

  it('uses a melee clip when an auto-attack has no cast row', () => {
    const combat = indexScene3DCombat([], [{ actor: 1, t: [300, 700] }]);
    expect(scene3DPose(combat, unit('boss'), 764).slice(6)).toEqual([4, 150]);
    expect(scene3DPose(combat, unit('player'), 1500)[6]).toBe(0);
  });

  it('restores the same pose after seeking backwards and stops moving a fallen unit', () => {
    const combat = indexScene3DCombat([cast(0, 400)]);
    const alive = unit('boss');
    const dead = unit('boss', {}, [{ actor: 1, t: 500, until: null }]);
    const before = scene3DPose(combat, alive, 464);
    expect(scene3DPose(combat, dead, 705)[4]).toBe(.5);
    expect(scene3DPose(combat, dead, 3000)).toEqual([0, 0, 0, 0, 1, 2, 5, 2500]);
    expect(scene3DPose(combat, alive, 464)).toEqual(before);
  });
});
