import { describe, expect, it, vi } from 'vitest';
import type { ReplayCast } from '../../api/types';
import { loadClassicRaidData } from '../../classicRaidData';
import { replayFixture } from '../../test/replayFixture';
import { foreverBackdrop, sceneAssetSpec, scenePhaseRegion } from './scene3dAssets';

describe('client assets for 3D replay', () => {
  it('uses distinct class shapes and requests only the models with position tracks', () => {
    const spec = sceneAssetSpec(replayFixture, 'retail');
    const [tank, healer, hunter] = replayFixture.units;
    expect([tank, healer, hunter].map((actor) => spec.unit(actor)?.mesh)).toEqual(['defender', 'healer', 'scout']);
    expect(Object.keys(spec.meshes ?? {})).toEqual(['defender', 'weapon-mace', 'weapon-shield']);
  });

  const racialCast = (caster: number, spellId: number, outcome: ReplayCast['outcome'] = 'completed'): ReplayCast =>
    ({ caster, spellId, outcome, startMs: 200, endMs: 200, target: null });

  it('selects Forever demons and player summons by template, independent of their names', () => {
    for (const [npcId, displayId] of [[416, 148118], [417, 850], [1860, 1132], [1863, 4162],
      [185317, 105317], [213450, 119909], [6111, 4683], [264850, 145187], [7402, 4589], [2630, 4588], [12426, 1555]]) {
      const pet = { ...replayFixture.units[0], kind: 'pet' as const, name: 'Custom', npcId };
      const data = { ...replayFixture, units: [pet] };
      const spec = sceneAssetSpec(data, 'forever');
      expect(spec.unit(pet)?.mesh).toBe('pet-' + displayId);
      expect(spec.textures?.['pet-' + displayId]).toContain('/pet-' + displayId + '.webp');
      expect(sceneAssetSpec(data, 'retail').unit(pet)?.mesh).toBe('wolf');
    }
  });

  it('uses each Soul Tether owner only when the replay identifies that player', () => {
    const owner = replayFixture.units[0];
    const soul = { ...owner, actor: 900, kind: 'pet' as const, npcId: 256819, owner: owner.actor };
    const data = { ...replayFixture, encounterId: 3346, units: [owner, soul] };
    const scene = sceneAssetSpec(data, 'forever');
    expect(scene.unit(soul)).toMatchObject({ ...scene.unit(owner), additive: true, opacity: 0.35 });
    expect(scene.unit({ ...soul, owner: null })).toBeUndefined();
    expect(sceneAssetSpec({ ...data, encounterId: 3341 }, 'forever').unit(soul)).toBeUndefined();
  });

  it('keeps hunter families separate for pets sharing a generic template', () => {
    const pets = ['断牙', 'Custom', 'Custom', 'Custom', 'Custom', '狼', 'Custom'].map((name, i) =>
      ({ ...replayFixture.units[0], actor: i + 10, kind: 'pet' as const, name, npcId: 165189 }));
    const data = { ...replayFixture, units: pets, casts: [
      racialCast(10, 24453), racialCast(11, 25009), racialCast(12, 26201), racialCast(13, 3009),
      racialCast(14, 17261), racialCast(15, 24453), racialCast(16, 24597),
    ] };
    const scene = sceneAssetSpec(data, 'forever');
    expect(pets.map(pet => scene.unit(pet)?.mesh)).toEqual([
      'pet-6082', 'pet-1974', 'pet-138616', 'pet-6805', 'pet-9567', 'pet-6805', 'pet-447',
    ]);
  });

  it('resolves the additional Forever bosses in their own encounters', () => {
    for (const [encounterId, npcId] of [[3339, 250080], [3339, 250081], [3339, 261790],
      [3485, 259906], [3488, 259913], [3760, 16101], [3341, 250084], [3341, 253861]]) {
      const scene = sceneAssetSpec({ ...replayFixture, encounterId }, 'forever');
      expect(scene.unit({ ...replayFixture.units[4], npcId })?.size).toBeGreaterThan(0);
    }
  });

  it('seeks through Forever druid forms, including a switch without a humanoid frame', () => {
    const druid = { ...replayFixture.units[0], classId: 11, actor: 1 };
    const form = (spellId: number, startMs: number, endMs: number) => ({
      target: 1, source: 1, buff: true, spellId, startMs, endMs, category: 'other' as const,
      sourcePlayer: 1, raidFrame: null, stacks: [],
    });
    const data = { ...replayFixture, units: [druid], casts: [], auras: [
      form(9634, 32699, 65077), form(768, 0, 32699), form(783, 70000, 74500),
      form(1066, 80000, 90000), form(24858, 91000, 98000), form(5487, 100000, 110000),
      { ...form(768, 120000, 125000), source: 2 },
    ] };
    const spec = sceneAssetSpec(data, 'forever');
    expect([0, 32699, 65077, 32698, 70000, 80000, 91000, 100000, 120000].map(t => spec.unit(druid, t)?.mesh))
      .toEqual(['druid-892', 'druid-2281', 'tauren', 'druid-892', 'druid-918', 'druid-2428', 'druid-15374', 'druid-2281', 'tauren']);
    expect(spec.unit(druid, 0)?.shapeshift).toBe(true);
    expect(spec.meshes?.['druid-2281']).toContain('druid-2281.json');
    expect(spec.textures?.['druid-892']).toContain('druid-892.webp');
    const tauren = sceneAssetSpec({ ...data, casts: [racialCast(1, 20549)] }, 'forever');
    expect([0, 32699, 91000].map(t => tauren.unit(druid, t)?.mesh)).toEqual(['druid-8571', 'druid-2289', 'druid-15375']);
    expect(tauren.meshes).not.toHaveProperty('druid-892');
    expect(sceneAssetSpec(data, 'retail').unit(druid, 0)?.shapeshift).toBeUndefined();
  });

  it('uses self-applied Forever forms when the log omits the player class', () => {
    const player = { ...replayFixture.units[0], actor: 1, classId: null, specId: 1484 };
    const aura = (spellId: number, startMs: number, endMs: number) => ({
      target: player.actor, source: player.actor, buff: true, spellId, startMs, endMs,
      category: 'other' as const, sourcePlayer: player.actor, raidFrame: null, stacks: [],
    });
    const data = { ...replayFixture, units: [player], auras: [
      aura(768, 0, 32699), aura(768, 65077, 118792), aura(9634, 32699, 65077),
      // A missing removal can leave an obsolete form interval open.
      aura(783, 7000, 160000),
    ] };
    const spec = sceneAssetSpec(data, 'forever');
    expect(spec.meshes).toHaveProperty('druid-892');
    expect(spec.meshes).toHaveProperty('druid-2281');
    expect(spec.unit(player, 0)?.mesh).toBe('druid-892');
    expect(spec.unit(player, 32699)?.mesh).toBe('druid-2281');
    expect(spec.unit(player, 65077)?.mesh).toBe('druid-892');
    expect(spec.unit(player, 64999)?.mesh).toBe('druid-2281');
    expect(spec.unit(player, 118792)?.shapeshift).toBeUndefined();
    const warrior = { ...player, classId: 1 };
    expect(sceneAssetSpec({ ...data, units: [warrior] }, 'forever').unit(warrior, 0)?.shapeshift).toBeUndefined();
  });

  it('chooses the racial paladin and rogue representatives using the same confirmed blood elf spell', () => {
    const player = replayFixture.units[0];
    const rogue = { ...player, classId: 4, actor: 21 };
    const data = { ...replayFixture, units: [player, rogue], casts: [racialCast(player.actor, 28730), racialCast(rogue.actor, 28730)] };
    const retail = sceneAssetSpec(data, 'retail');
    expect(retail.unit(player)?.mesh).toBe('blood-elf-fighter');
    expect(retail.unit(rogue)?.mesh).toBe('blood-elf-rogue');
    expect(Object.keys(retail.meshes ?? {})).toEqual(['blood-elf-fighter', 'weapon-mace', 'weapon-shield']);
    expect(sceneAssetSpec(data, 'forever').unit(player)?.mesh).toBe('defender');
  });

  it('uses client-specific casts and falls back when the player has conflicting evidence', () => {
    const caster = { ...replayFixture.units[0], classId: 8 };
    const withCasts = (casts: ReplayCast[]) => sceneAssetSpec({ ...replayFixture, units: [caster], casts }, 'forever').unit(caster)?.mesh;
    expect(withCasts([racialCast(caster.actor, 20554)])).toBe('troll-caster');
    expect(withCasts([racialCast(caster.actor, 20554, 'failed')])).toBe('human-caster');
    expect(withCasts([racialCast(caster.actor, 20554), racialCast(caster.actor, 20580)])).toBe('human-caster');
  });

  it('shares the Sentinels geometry but preserves each NPC skin, independent of the logged name', () => {
    const sentinels = [258557, 258558].map((npcId, i) => ({ ...replayFixture.units[4], actor: 10 + i, npcId }));
    const data = {
      ...replayFixture, encounterId: 3445, units: sentinels,
      tracks: sentinels.map(({ actor }) => ({ ...replayFixture.tracks[1], actor, map: [2608, 2608] })),
    };
    const spec = sceneAssetSpec(data, 'retail');
    expect(Object.keys(spec.meshes ?? {})).toEqual(['entombed-sentinel', 'entombed-sentinels']);
    expect(sentinels.map((actor) => spec.unit(actor)?.texture)).toEqual(['entombed-breath', 'entombed-blood']);
    expect(spec.environment?.uiMapId).toBe(2608);
    expect(sceneAssetSpec(data, 'forever').unit(sentinels[0])).toBeUndefined();
    expect(sceneAssetSpec({ ...data, encounterId: 3446 }, 'retail').unit(sentinels[0])).toBeUndefined();
    expect(sceneAssetSpec({ ...data, instanceId: 229 }, 'retail').environment).toBeUndefined();
    expect(sceneAssetSpec(data, 'retail', 2609).environment).toBeUndefined();
  });

  it('selects the shared Scholomance room for both encounters and preserves the instance guard', () => {
    const first = sceneAssetSpec({ ...replayFixture, encounterId: 2809, instanceId: 289 }, 'forever');
    const second = sceneAssetSpec({ ...replayFixture, encounterId: 2813, instanceId: 289 }, 'forever');
    expect(first.environment?.mesh).toBeDefined();
    expect(first.environment?.mesh).toBe(second.environment?.mesh);
    expect(sceneAssetSpec({ ...replayFixture, encounterId: 2809, instanceId: 329 }, 'forever').environment).toBeUndefined();
  });

  it('routes different arena meshes on the same Retail UI floor by encounter', () => {
    const room = (encounterId: number) => sceneAssetSpec({ ...replayFixture, encounterId, instanceId: 3004 }, 'retail', 2609).environment?.mesh;
    expect(room(3497)).toBe('abyss-room-explorers');
    expect(room(3420)).toBe('abyss-room-sszorak');
    expect(room(3492)).toBeUndefined();
  });

  it('selects a disconnected Pandaria phase sharing the main arena floor only during its logged positions', async () => {
    const build = '5.5.4.71317';
      const zone = { uiMapId: 567, instanceId: 1136 };
    vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(url.endsWith('/maps/catalogue.json')
      ? { build, maps: [
        { ...zone, mesh: 'main', texture: 'main', bounds: [-100, -100, 100, 100] },
        { ...zone, mesh: 'phase', texture: 'phase', bounds: [-200, -800, 200, -600], encounters: [1623], phaseRegion: true },
        { ...zone, uiMapId: 569, mesh: 'vision', texture: 'vision', bounds: [-200, -800, 200, -600] },
      ] }
      : { build, encounters: {}, spells: {} }), { headers: { 'content-type': 'application/json' } }));
    try {
      await loadClassicRaidData('pandaria');
      const [player] = replayFixture.units;
      const track = { actor: player.actor, t: [0, 5000, 10000], x: [0, -700, 0], y: [0, 0, 0], facing: [0, 0, 0], map: [567, 567, 567] };
      const replay = { ...replayFixture, instanceId: 1136, encounterId: 1623, units: [player], tracks: [track], deaths: [] };
      const region = scenePhaseRegion(replay, 'pandaria', 567)!;
      expect([region(0), region(5000), region(10000)]).toEqual([undefined, 'phase', undefined]);
      expect(sceneAssetSpec(replay, 'pandaria', 567).environment?.mesh).toBe('main');
      expect(sceneAssetSpec(replay, 'pandaria', 567, region(5000)).environment?.mesh).toBe('phase');
      expect(scenePhaseRegion({ ...replay, encounterId: 1604 }, 'pandaria', 567)).toBeUndefined();
      expect(scenePhaseRegion(replay, 'pandaria', 568)).toBeUndefined();
      const visionTrack = {
        actor: player.actor,
        t: Array.from({ length: 10 }, (_, i) => i * 1000),
        x: [0, 0, 0, -700, 0, 0, 0, 0, 0, 0],
        y: Array(10).fill(0),
        facing: Array(10).fill(0),
        map: [567, 567, 567, 569, 567, 567, 567, 567, 567, 567],
      };
      expect(sceneAssetSpec({ ...replay, tracks: [visionTrack] }, 'pandaria', 569).environment?.mesh).toBe('vision');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('uses native dungeon projections for boss fights and runs, without inventing floors or 3D models', () => {
    const dataAt = (instanceId: number, encounterId: number, x: number, y: number) => ({
      ...replayFixture, instanceId, encounterId,
      tracks: [{ ...replayFixture.tracks[0], t: [0, 1000], x: [x, x], y: [y, y], map: [0, 0] }],
    });
    // Observed public pulls from LogsForever (70–75) and ForeverDB (p3Sc3WUh3R).
    for (const [id, boss, x, y] of [[3065, 3493, 44.55, 9.43], [2998, 3481, -4005.7, -1856.28], [3039, 3450, -7563.41, -3816.02]]) {
      const data = dataAt(id, boss, x, y);
      expect(foreverBackdrop(data, null)?.imageUrl).toContain('forever-' + id + '-terrain.webp');
      expect(foreverBackdrop({ ...data, encounterId: 0 }, null)).toEqual(foreverBackdrop(data, null));
      expect(foreverBackdrop({ ...data, instanceId: 0 }, null)).toEqual(foreverBackdrop(data, null));
      expect(foreverBackdrop({ ...data, instanceId: 249 }, null)).toBeUndefined();
      expect(sceneAssetSpec(data, 'forever').environment).toBeUndefined();
    }
    expect(foreverBackdrop(dataAt(3065, 3493, 750, 200), null)).toBeUndefined(); // unpainted ADT
    expect(foreverBackdrop(dataAt(230, 0, 900, -205), null)?.overview).toBe(true);
    expect(foreverBackdrop(dataAt(0, 0, 900, -205), null)).toBeUndefined();
    // The Drakkisath pull extends through the doorway and across the bridge.
    for (const [boss, x, y] of [[3062, 145, -260], [3063, 180, -418], [3068, 27, -538],
      [3069, 35, -325], [3069, 29.92, -343.78], [3069, 35, -447.89]]) {
      const data = dataAt(229, boss, x, y);
      expect(foreverBackdrop(data, null)?.imageUrl).toContain('blackrock-' + boss + '.webp');
      expect(sceneAssetSpec(data, 'forever').environment?.mesh).toBe('blackrock-' + boss);
    }
    expect(foreverBackdrop(dataAt(229, 0, 35, -325), null)?.imageUrl).toContain('forever-229-runs');
    expect(foreverBackdrop(dataAt(329, 482, 4040, -3550), null)?.imageUrl).toContain('forever-329-runs');
  });

  it('matches Forever rooms by north and west even when the log omits floor IDs', () => {
    for (const [encounterId, x, y, room] of [
      [3483, 1015, 610, 'barrow-deeps-moonwell-arena'],
      [3484, 768, 22, 'barrow-deeps-amethrax'],
      [3486, 406, -26, 'barrow-deeps-shaman-top-down'],
      [3489, 1180, 288, 'barrow-deeps-spider-cave'],
      [3491, 774, 262, 'barrow-deeps-ice-cave'],
    ] as const) {
      const first = replayFixture.tracks[0];
      const tracks = [{ ...first, t: [0, 1000], x: [x, x], y: [y, y], map: [0, 0] }];
      const data = { ...replayFixture, instanceId: 3052, encounterId, tracks };
      expect(foreverBackdrop(data, null)?.imageUrl).toContain('/' + room + '.webp');
      const outlier = { ...first, t: [0, 1, 2], x: [0, x, 0], y: [0, y, 0], map: [0, 0, 0] };
      expect(foreverBackdrop({ ...data, tracks: [outlier] }, null)).toBeUndefined();
    }
  });

  it('chooses a Forever raid scene from logged north and west and guards other instances', () => {
    const maps = [
      { instanceId: 3052, encounterId: 3486, north: 406.5, west: -25.8, mesh: 'barrow-deeps' },
      { instanceId: 2981, encounterId: 3337, north: -5650, west: 5150, mesh: 'hyjal-summit' },
    ];
    for (const { instanceId, encounterId, north, west, mesh } of maps) {
      const [first] = replayFixture.tracks;
      const tracks = [{ ...first, x: [north, north], y: [west, west], map: [instanceId, instanceId] }];
      const data = { ...replayFixture, instanceId, encounterId, tracks };
      expect(sceneAssetSpec(data, 'forever').environment?.mesh).toBe(mesh);
      expect(sceneAssetSpec({ ...data, instanceId: 0 }, 'forever').environment?.mesh).toBe(mesh);
      expect(sceneAssetSpec({ ...data, instanceId: 249 }, 'forever').environment).toBeUndefined();
      expect(sceneAssetSpec({ ...data, tracks: replayFixture.tracks }, 'forever').environment).toBeUndefined();
    }
  });

  it.each([
    { encounterId: 3337, north: -5051.59, west: 4859, mesh: 'hyjal-bandalar' },
    { encounterId: 3345, north: -4901.09, west: 4419.35, mesh: 'hyjal-gharalis' },
    { encounterId: 3346, north: -5344, west: 3700.56, mesh: 'hyjal-kathris' },
  ])('uses the same Hyjal interior for both projections of $encounterId despite an outside sample', ({ encounterId, north, west, mesh }) => {
    const track = {
      ...replayFixture.tracks[0], t: [0, 1, 2, 3, 4], map: [0, 0, 0, 0, 0],
      x: [-5001.25, north, north, north, north], y: [5027.34, west, west, west, west],
    };
    const data = { ...replayFixture, instanceId: 2981, encounterId, tracks: [track] };
    for (const instanceId of [2981, 0]) {
      const fight = { ...data, instanceId };
      const scene = sceneAssetSpec(fight, 'forever', 0).environment;
      expect(scene?.mesh).toBe(mesh);
      const backdrop = foreverBackdrop(fight, null);
      expect(backdrop?.imageUrl).toContain('/' + mesh + '.webp');
      const b = backdrop!.bounds;
      expect([-b.maxY, b.minX, -b.minY, b.maxX]).toEqual(scene?.bounds);
    }
    const other = { ...data, encounterId: 3338 };
    expect(sceneAssetSpec(other, 'forever').environment?.mesh).not.toBe(mesh);
    expect(foreverBackdrop(other, null)?.imageUrl ?? '').not.toContain(mesh);
    expect(sceneAssetSpec({ ...data, instanceId: 249 }, 'forever').environment).toBeUndefined();
    expect(foreverBackdrop({ ...data, instanceId: 249 }, null)).toBeUndefined();
  });

  it('keeps the outdoor Hyjal encounters on the terrain in both views', () => {
    // Local and public pulls with no logged floor ID.
    for (const [encounterId, north, west] of [
      [3338, -4717.82, 4704.64], [3339, -5049.49, 4170.74], [3340, -5057.67, 3852.46],
      [3341, -5316.82, 5007.43], [3342, -5642.17, 5149.37], [3344, -5052.51, 4459.58],
    ]) {
      const tracks = [{ ...replayFixture.tracks[0], t: [0], x: [north], y: [west], map: [0] }];
      const data = { ...replayFixture, instanceId: 2981, encounterId, tracks };
      expect(sceneAssetSpec(data, 'forever').environment?.mesh).toBe('hyjal-summit');
      expect(foreverBackdrop(data, null)?.imageUrl).toContain('/hyjal-summit-top-down.webp');
    }
  });

  it('keeps unconfirmed Hyjal encounters position-driven across disconnected areas', () => {
    // Client floor probes only. Do not assign these positions to a particular boss.
    for (const [north, west, mesh, topDown] of [
      [-4716, 4710.5, 'hyjal-summit', 'hyjal-summit-top-down'],
      [-4759.925, 14290.483, 'hyjal-summit-crown', 'hyjal-summit-crown'],
      [-15738.195, 16539.583, 'hyjal-summit-verdant', 'hyjal-summit-verdant-top-down'],
    ] as const) {
      const tracks = [{ ...replayFixture.tracks[0], t: [0], x: [north], y: [west], map: [0] }];
      for (const encounterId of [3343, 3347, 3348, 3349]) {
        const data = { ...replayFixture, instanceId: 2981, encounterId, tracks };
        expect(sceneAssetSpec(data, 'forever').environment?.mesh).toBe(mesh);
        expect(foreverBackdrop(data, null)?.imageUrl).toContain('/' + topDown + '.webp');
      }
    }
  });

  it('shares the spider geometry without sharing skins, sizes or encounter portraits', () => {
    const units = [259902, 271308].map((npcId, i) => ({ ...replayFixture.units[4], npcId, actor: 10 + i }));
    const tracks = units.map(({ actor }) => ({
      ...replayFixture.tracks[0], actor, t: [0, 1000], x: [1200.53, 1183], y: [290.75, 289], map: [0, 0],
    }));
    const fight = { ...replayFixture, instanceId: 3052, encounterId: 3489, units, tracks };
    const assets = sceneAssetSpec(fight, 'forever');
    expect(assets.unit(units[0])).toMatchObject({ mesh: 'barrow-259902', texture: 'barrow-259902', size: 7.611 });
    expect(assets.unit(units[1])).toMatchObject({ mesh: 'barrow-259902', texture: 'barrow-271308', size: 13.32 });
    expect(assets.textures).toHaveProperty('barrow-271308');
    expect(assets.environment?.mesh).toBe('barrow-deeps-spider-cave');
    expect(assets.environment?.bounds).toEqual([-378, 1103, -200, 1281]);
    expect(foreverBackdrop(fight, null)?.imageUrl).toBe(assets.textures?.['barrow-deeps-spider-cave']);
    expect(sceneAssetSpec({ ...fight, encounterId: 3486 }, 'forever').unit(units[1])).toBeUndefined();
    expect(sceneAssetSpec(fight, 'retail').unit(units[1])).toBeUndefined();
  });

  it('resolves Forever adds and guest bosses in their observed encounters', () => {
    const observed = [
      [3063, 10162], [3069, 10814, 2110], [3338, 257495, 13321], [3341, 250083], [3347, 250083],
      [3349, 256654, 256746], [3483, 260433, 265713, 264891], [3484, 266345],
      [3486, 271412, 267484, 267487, 267488, 267489, 267629], [3489, 260433, 265713], [3491, 260433],
    ];
    for (const [encounterId, ...ids] of observed) {
      const scene = sceneAssetSpec({ ...replayFixture, encounterId }, 'forever');
      for (const npcId of ids) {
        const asset = scene.unit({ ...replayFixture.units[4], kind: 'add', npcId });
        expect(asset?.size, `encounter ${encounterId}, NPC ${npcId}`).toBeGreaterThan(0);
        expect(asset?.mesh).not.toBe('skeleton');
      }
    }
  });

  it('uses the client wisp for Wild Spirits and keeps unknown Forever adds as markers', () => {
    const spirit = { ...replayFixture.units[4], kind: 'add' as const, npcId: 256654 };
    const data = { ...replayFixture, instanceId: 2981, encounterId: 3349, units: [spirit],
      tracks: [{ ...replayFixture.tracks[0], actor: spirit.actor }] };
    const scene = sceneAssetSpec(data, 'forever');
    expect(scene.unit(spirit)).toMatchObject({ mesh: 'summon-125159', texture: 'summon-125159', additive: true });
    expect(scene.meshes?.['summon-125159']).toContain('/replay3d-forever-bosses/summon-125159.json');
    expect(scene.unit({ ...spirit, npcId: 99999999 })).toBeUndefined();
    expect(sceneAssetSpec(data, 'retail').unit(spirit)?.mesh).toBe('skeleton');
  });

  it('uses the encounter-specific display scale for both Kathris IDs', () => {
    const guest = { ...replayFixture.units[4], npcId: 254472 };
    const boss = { ...guest, npcId: 250077 };
    const scene = (encounterId: number) => sceneAssetSpec({ ...replayFixture, instanceId: 2981, encounterId }, 'forever');
    expect(scene(3345).unit(guest)).toMatchObject({ mesh: 'hyjal-250077', texture: 'hyjal-250077', size: 11.094 });
    expect(scene(3346).unit(boss)).toMatchObject({ mesh: 'hyjal-250077', size: 7.396 });
    expect(scene(3346).unit(guest)).toBeUndefined();
    expect(scene(3345).unit(boss)).toBeUndefined();
  });

  it('uses NPC IDs for native raid meshes and keeps the verified scale in scene yards', () => {
    const unit = { ...replayFixture.units[4], npcId: 249790 };
    const replay = { ...replayFixture, encounterId: 3337, instanceId: 2981 };
    const asset = sceneAssetSpec(replay, 'forever').unit(unit);
    expect(asset?.mesh).toBe('hyjal-249790');
    expect(asset?.size).toBeCloseTo(12.656, 2);
    expect(sceneAssetSpec({ ...replay, encounterId: 3343 }, 'forever').unit(unit)?.mesh).not.toBe(asset?.mesh);
    expect(sceneAssetSpec(replay, 'retail').unit(unit)?.mesh).not.toBe(asset?.mesh);
  });
});
