import type { ReplayUnit } from '../../api/types';
import type { Scene3DUnit, SceneGrip, SceneVector, createScene3DRenderer } from './scene3dRenderer';

export const WEAPON_ROOT = `${import.meta.env.BASE_URL}replay3d-weapons/`;

type Weapon = 'bow' | 'gun' | 'sword' | 'dagger' | 'mace' | 'polearm' | 'staff' | 'shield';
type Equipment = { right: Weapon; left?: Weapon };
type ModelGrip = SceneGrip & { left?: SceneGrip };
export type GripTable = Record<string, ModelGrip>;

export function representativeWeapons(unit: ReplayUnit): Equipment | undefined {
  if (unit.kind !== 'player') return;
  switch (unit.classId) {
    case 1: return unit.specId === 73 ? { right: 'sword', left: 'shield' } : { right: 'sword' };
    case 2: return unit.specId === 66 ? { right: 'mace', left: 'shield' } : { right: 'sword' };
    case 3: return { right: unit.specId === 255 ? 'polearm' : unit.specId === 253 ? 'gun' : 'bow' };
    case 4: return { right: 'dagger', left: 'dagger' };
    case 6:
    case 12: return { right: 'sword' };
    case 7: return { right: 'mace', left: unit.specId === 263 ? 'mace' : 'shield' };
    case 10: return { right: 'polearm' };
    case 5:
    case 8:
    case 9:
    case 11:
    case 13: return { right: 'staff' };
  }
}

export async function loadSceneGrips(signal: AbortSignal): Promise<GripTable | undefined> {
  try {
    const response = await fetch(`${WEAPON_ROOT}grips.json`, { signal });
    if (response.ok && !signal.aborted) return (await response.json()).models;
  } catch { /* The player remains visible if its prop assets are unavailable. */ }
}

export function heldWeapon(renderer: NonNullable<ReturnType<typeof createScene3DRenderer>>,
  avatar: Scene3DUnit, grip: SceneGrip, weapon: Weapon): Scene3DUnit | undefined {
  if (!avatar.pose || !avatar.mesh || !Array.isArray(grip.position) || !Number.isInteger(grip.joint)) return;
  const sampled = renderer.sampleGrip(avatar.mesh, grip, avatar.pose);
  if (!sampled) return;
  const [px, py, pz] = sampled.position;
  const [ax, ay, az] = sampled.axis;
  const sin = Math.sin(avatar.facing);
  const cos = Math.cos(avatar.facing);
  const axis: SceneVector = [ax * cos - ay * sin, ax * sin + ay * cos, az];
  if (![...sampled.position, ...axis].every(Number.isFinite) || Math.hypot(...axis) < 0.001) return;
  const key = `weapon-${weapon}`;
  return {
    x: avatar.x + (px * cos - py * sin) * avatar.scale,
    y: avatar.y + (px * sin + py * cos) * avatar.scale,
    z: avatar.z + pz * avatar.scale,
    facing: weapon === 'shield' ? avatar.facing : 0,
    axis: weapon === 'shield' ? undefined : axis,
    scale: avatar.scale,
    color: avatar.color,
    mesh: key,
    texture: key,
  };
}
