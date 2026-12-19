import { describe, expect, it, vi } from 'vitest';
import type { EffectInstance, ReplayAura, ReplayCast, ReplaySpellImpactTrack } from '../../api/types';
import { replayFixture } from '../../test/replayFixture';
import { loadNativeSpellModels, spellVisualPosition, showNativeSpellModels } from './bossNativeVisuals';
import { type VisualSpellTable, appendSpellContactAreas, bossGroundArea, spellGroundPose, spellVisualsAt, indexSpellVisuals } from './bossVisuals';
import type { Scene3DDecal } from './scene3dRenderer';

const spellId = 18435;
const boss = 10;
const player = 1;
const pointAt = (actor: number) => ({ x: actor, y: 1, z: 0, facing: 0, height: 2 });
const cast: ReplayCast = { caster: boss, target: player, spellId, startMs: 500, endMs: 900, outcome: 'completed', school: 4 };
const contact: ReplaySpellImpactTrack = { source: boss, spellId, school: 4, periodic: false, helpful: false, t: [1_010, 1_015], target: [player, 2] };
const aoe: VisualSpellTable = {
  [spellId]: { school: 4, coneAngleDeg: 120, effects: [{ index: 0, type: 2, radiusYd: 45, targets: [24, 0] }] },
};

describe('boss spell reconstruction from observed events', () => {
  it('anchors one DB2 cone per burst at the boss and logged facing, only after a logged hit', () => {
    const replay = { ...replayFixture, casts: [cast], spellImpacts: [contact] };
    const visual = indexSpellVisuals(replay, aoe);
    const decals: Scene3DDecal[] = [];
    appendSpellContactAreas(spellVisualsAt(visual, 999), 999, pointAt, decals, 80);
    expect(decals).toHaveLength(0);
    appendSpellContactAreas(spellVisualsAt(visual, 1_025), 1_025, pointAt, decals, 80);
    expect(decals).toHaveLength(1);
    expect(decals[0]).toMatchObject({ x: boss, radius: 45, shape: { kind: 'cone', facing: 0 } });
    expect(decals[0].shape && 'angle' in decals[0].shape && decals[0].shape.angle).toBeCloseTo(2 * Math.PI / 3);
  });

  it('does not place unanchored ground hits or cones with no heading', () => {
    const replay = { ...replayFixture, spellImpacts: [contact] };
    const unknown = { [spellId]: { effects: [{ index: 0, type: 2, radiusYd: 5, targets: [87, 16] }] } };
    const decals: Scene3DDecal[] = [];
    appendSpellContactAreas(spellVisualsAt(indexSpellVisuals(replay, unknown), 1_025), 1_025, pointAt, decals, 80);
    appendSpellContactAreas(spellVisualsAt(indexSpellVisuals(replay, aoe), 1_025), 1_025,
      actor => ({ ...pointAt(actor), facing: undefined }), decals, 80);
    expect(decals).toHaveLength(0);
  });

  it('uses observed launch and contact for the missile and never launches an interrupted cast', () => {
    const missile = { [spellId]: { effects: [], hasMissile: true } };
    const completed = { ...cast, launchMs: 900, endMs: 1_800 };
    const replay = { ...replayFixture, spellImpacts: [contact], casts: [completed] };
    const visual = indexSpellVisuals(replay, missile);
    expect(spellVisualsAt(visual, 910).map(event => event.stage)).toEqual(['travel', 'launch']);
    expect(spellVisualsAt(visual, 1_010).map(event => event.stage)).toEqual(['impact', 'launch']);
    const failed = indexSpellVisuals({ ...replay, casts: [{ ...completed, endMs: 900, outcome: 'interrupted' }] }, missile);
    expect(spellVisualsAt(failed, 910)).toHaveLength(0);
  });

  it('follows the aura target and stops at the logged removal even when the client duration differs', () => {
    const aura: ReplayAura = { spellId, source: boss, target: player, buff: false, startMs: 100, endMs: 510,
      stacks: [], raidFrame: null, category: 'encounter', sourcePlayer: null };
    const visual = indexSpellVisuals({ ...replayFixture, auras: [aura] });
    const [event] = spellVisualsAt(visual, 509);
    const locate = (actor: number, now: number) => ({ ...pointAt(actor), y: now });
    expect(spellVisualPosition(event, 509, locate)).toMatchObject({ x: player, y: 509 });
    expect(spellVisualsAt(visual, 510)).toHaveLength(0);
  });

  it('anchors a linked impact immediately after removal to the confirmed parent area', () => {
    const area: EffectInstance = { name: 'Miasma', spellId: 1288260, caster: boss, target: player,
      anchor: { type: 'unit', actor: player }, radiusYd: 7.5, hitSpellIds: [1288282], startMs: 18_356,
      endMs: 26_350, estimated: false, kind: 'harmful', category: 'boss_mechanic', tickWindowMs: 0, affected: [] };
    const impact = { spellId: 1288282, source: boss, target: 2, start: 26_371, end: 26_900, stage: 'impact', school: 8 } as const;
    expect(bossGroundArea(impact, [area])).toBe(area);
    expect(bossGroundArea({ ...impact, source: boss + 1 }, [area])).toBeUndefined();
    expect(bossGroundArea({ ...impact, start: 26_451 }, [area])).toBeUndefined();
    expect(bossGroundArea(impact, [area, { ...area, target: 3 }])).toBeUndefined();
    expect(bossGroundArea({ ...impact, target: player }, [area, { ...area, target: 3 }])).toBeUndefined();
  });

  it('shares a confirmed ground impact across views at the logged release and on the correct floor', () => {
    const area: EffectInstance = { name: 'Impact', spellId, caster: boss, shape: { type: 'circle' },
      anchor: { type: 'ground', x: 4, y: 5, uiMapId: 147 }, radiusYd: 9, startMs: 600, endMs: 1500,
      estimated: false, endsWithImpact: true, kind: 'harmful', category: 'boss_mechanic', tickWindowMs: 0, affected: [] };
    const replay = { ...replayFixture, effects: [area], auras: [], casts: [] };
    const index = indexSpellVisuals(replay);
    expect(spellVisualsAt(index, 1499)).toEqual([]);
    const [impact] = spellVisualsAt(index, 1500);
    expect(impact.stage).toBe('groundImpact');
    expect(spellGroundPose(replay, impact, 1540, [area], (anchor, time) => anchor === area.anchor && time === 1500))
      .toMatchObject({ x: 4, y: 5, stale: false });
    expect(spellGroundPose(replay, impact, 1540, [area], () => false)).toBeNull();
    expect(spellVisualsAt(index, 2020)).toEqual([]);
    expect(spellVisualsAt(indexSpellVisuals({ ...replay, effects: [{ ...area, endsWithImpact: false }] }), 1500)).toEqual([]);
    expect(spellVisualsAt(indexSpellVisuals({ ...replay, effects: [{ ...area, estimated: true }] }), 1500)).toEqual([]);
  });

  it('assigns a debuff explosion emitted by its holder to the boss and follows the verified area window', () => {
    const spell = 142913;
    const hit = 142928;
    const area: EffectInstance = { name: 'Displaced Energy', spellId: spell, caster: boss, target: player,
      anchor: { type: 'unit', actor: player }, radiusYd: 8, hitSpellIds: [hit], startMs: 500,
      endMs: 1_300, estimated: false, kind: 'harmful', category: 'boss_mechanic', tickWindowMs: 0, affected: [] };
    const replay = { ...replayFixture, casts: [], auras: [], effects: [area], spellImpacts: [
      { ...contact, spellId: hit, source: player, t: [1_310, 1_500], target: [2, 2] },
    ] };
    const lifetimes = new Map([[`${spell}:area`, 0]]);
    const enemies = indexSpellVisuals(replay, {}, lifetimes);
    const players = indexSpellVisuals(replay, {}, lifetimes, 'player');
    expect(spellVisualsAt(enemies, 1299)).toContainEqual(expect.objectContaining({ stage: 'area', area }));
    expect(spellVisualsAt(enemies, 1300)).toHaveLength(0);
    const [blast] = spellVisualsAt(enemies, 1310);
    expect(bossGroundArea(blast, [area])).toBe(area);
    expect(spellVisualsAt(players, 1310)).toHaveLength(0);
    expect(spellVisualsAt(players, 1500)).toContainEqual(expect.objectContaining({ stage: 'impact', spellId: hit }));
  });

  it('loads only the requested Classic client manifest and uses its own texture namespace', async () => {
    const data = { ...replayFixture, encounterId: 1623, difficulty: 5, casts: [cast] };
    const manifest = [{ game: 'pandaria', encounterId: 1623, difficultyId: 5, spellId,
      stage: 'cast', mesh: 'native-quad', texture: 'pandaria-fire' }];
    const fetch = vi.fn(async (_path: string) => new Response(JSON.stringify(manifest),
      { headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetch);
    try {
      const signal = new AbortController().signal;
      const mop = await loadNativeSpellModels(data, 'pandaria', signal);
      const titan = await loadNativeSpellModels(data, 'titan', signal);
      expect(fetch.mock.calls.map(([path]) => path)).toEqual([
        '/replay3d-boss-vfx/pandaria/manifest.json', '/replay3d-boss-vfx/titan/manifest.json',
      ]);
      expect(Object.keys(mop.textures)).toEqual(['boss-vfx-pandaria-pandaria-fire']);
      expect(titan.models.size).toBe(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('chooses the correct difficulty layers for the actual caster only', () => {
    const generic = { game: 'retail', spellId, stage: 'cast', anchor: 'caster', mesh: 'common', texture: 'common' } as const;
    const heroic = { ...generic, mesh: 'heroic', difficultyId: 15, casterNpcId: 1234 };
    const table: Parameters<typeof showNativeSpellModels>[1] = new Map([[`${spellId}:cast`, [generic, heroic]]]);
    const replay = { ...replayFixture, units: replayFixture.units.map(unit =>
      unit.actor === boss ? { ...unit, npcId: 1234 } : unit), casts: [cast] };
    const [event] = spellVisualsAt(indexSpellVisuals(replay), 750);
    expect(event.sourceNpcId).toBe(1234);
    const frames = (sourceNpcId: number | undefined) => showNativeSpellModels([{ ...event, sourceNpcId }],
      table, 750, [0, 0, 1], pointAt, () => null, () => true).models.map(model => model.mesh);
    expect(frames(event.sourceNpcId)).toEqual(['boss-vfx-retail-heroic']);
    expect(frames(undefined)).toEqual(['boss-vfx-retail-common']);
  });

  it('samples the full travel of native particles within a bounded draw budget', () => {
    const table: Parameters<typeof showNativeSpellModels>[1] = new Map([[`${spellId}:launch`, [{
      game: 'forever', spellId, stage: 'launch', anchor: 'caster', motion: 'forward', mesh: 'particle', texture: 'fire',
      durationMs: 2_333, emitter: { position: [0, 0, 0], speed: 28, speedVariation: 0, polar: 0, azimuth: 0,
        lifespanMs: 3_000, rate: 100, width: 0, length: 0, gravity: 0, particleSize: 1, blend: 4 },
    }]]]);
    const launch = { stage: 'launch', source: boss, target: player, spellId, start: 0, end: 2_333, school: 4 } as const;
    const result = showNativeSpellModels([launch], table, 1_500, [0, 0, 1], pointAt, () => null, () => true);
    expect(result.models.length).toBeLessThanOrEqual(20);
    expect(Math.max(...result.models.map(particle => particle.x))).toBeGreaterThan(boss + 35);
    expect(result.models.every(particle => particle.additive)).toBe(true);
    expect(showNativeSpellModels([launch], table, 2_333, [0, 0, 1], pointAt, () => null, () => true).models).toEqual([]);
  });
});

describe('player spell reconstruction', () => {
  const fireball = 133;
  const heal = 2061;
  const hot = 139;
  const friendlyCast: ReplayCast = { ...cast, spellId: fireball, caster: player, target: boss };
  const fireHit = { ...contact, spellId: fireball, source: player, target: [boss], t: [1_125] };
  const friendlyHeal = { spellId: heal, source: 2, school: 2, periodic: false, helpful: true, t: [1_110], target: [1] };
  const aura = { spellId: hot, source: 2, target: 1, sourcePlayer: 2, buff: true, category: 'other',
    startMs: 580, endMs: 1_165, stacks: [], raidFrame: null } as const;
  const spells = { [fireball]: { effects: [], hasMissile: true } };
  const timeWindows = new Map([[`${hot}:aura`, 0]]);

  it('separates actual player and enemy contacts and ends friendly auras on the recorded removal', () => {
    const replay = { ...replayFixture, casts: [cast, friendlyCast], auras: [{ ...aura, stacks: [] }],
      spellImpacts: [fireHit, friendlyHeal, contact] };
    const players = indexSpellVisuals(replay, spells, timeWindows, 'player');
    const enemies = indexSpellVisuals(replay);
    expect(spellVisualsAt(players, 1_045).map(v => v.stage)).toEqual(['travel', 'launch', 'aura']);
    expect(spellVisualsAt(players, 1_124).some(v => v.stage === 'impact' && v.spellId === fireball)).toBe(false);
    expect(spellVisualsAt(players, 1_125)).toContainEqual(expect.objectContaining({ spellId: fireball, target: boss, stage: 'impact' }));
    expect(spellVisualsAt(players, 1_125)).toContainEqual(expect.objectContaining({ spellId: heal, target: player, helpful: true }));
    expect(spellVisualsAt(players, 1_165).some(v => v.stage === 'aura')).toBe(false);
    expect(spellVisualsAt(enemies, 1_125).every(v => v.source === boss)).toBe(true);
  });

  it('requires a matching hit for travel and excludes unbound periodic procs from the visible timeline', () => {
    const replay = { ...replayFixture, casts: [friendlyCast],
      spellImpacts: [{ ...fireHit, periodic: true }, { ...fireHit, target: [11] }] };
    const players = indexSpellVisuals(replay, spells, new Map(), 'player');
    const actions = spellVisualsAt(players, 1_125);
    expect(actions.some(v => v.stage === 'travel' || v.periodic)).toBe(false);
    expect(actions).toContainEqual(expect.objectContaining({ stage: 'impact', target: 11 }));
  });

  it('draws the original friendly projectile in its own asset set until contact', () => {
    const replay = { ...replayFixture, casts: [friendlyCast], spellImpacts: [fireHit] };
    const players = indexSpellVisuals(replay, spells, new Map(), 'player');
    const mesh = 'fire-model';
    const table: Parameters<typeof showNativeSpellModels>[1] = new Map([[`${fireball}:travel`, [{
      game: 'retail', spellId: fireball, stage: 'travel', mesh, texture: mesh, anchor: 'caster',
    }]]]);
    const frames = (at: number) => showNativeSpellModels(spellVisualsAt(players, at), table, at, [0, 0, 1], pointAt,
      () => null, () => true, 'player').models;
    expect(frames(899)).toHaveLength(0);
    expect(frames(1_000)[0]).toMatchObject({ mesh: 'player-vfx-retail-fire-model' });
    expect(frames(1_000)[0].x).toBe(5);
    expect(frames(1_125)).toHaveLength(0);
  });
});
