import { type RefObject, useEffect, useMemo, useRef } from 'react';
import type { EffectInstance, ReplayData } from '../../api/types';
import { classicVehicleScene } from '../../classicRaidData';
import { formatAmount } from '../../i18n/format';
import { t } from '../../i18n/i18n';
import { useApp } from '../../store';
import { pressGesture } from '../views/zoomGeometry';
import { replayWheelZoom } from './camera';
import { type EffectSide, effectAreaLabel, effectMissingDirection, effectSide, effectsAt, isPoisonPool } from './effects';
import type { HudIndex } from './hudIndex';
import { healthAt } from './playback';
import { frameWithWorldMarkers, robustBounds, shownFloor } from './mapArt';
import { replayNow } from './ReplayControls';
import type { ReplayCameraControls } from './ReplayStage';
import { type Scene3DView, aimCamera, fitOrbit, moveOrbit, orbitCamera, orbitMatrix, projectScene, zoomOrbit } from './scene3dCamera';
import { drawCombatSpellEffects, drawWeaponEffects, indexWeaponEffects } from './scene3dCombatEffects';
import { type SpellVisualAttachment, loadNativeSpellModels, showNativeSpellModels } from './bossNativeVisuals';
import { type SpellVisual, type SpellVisualPoint, appendSpellContactAreas, spellGroundPose, spellVisualsAt, indexSpellVisuals, loadVisualSpells } from './bossVisuals';
import { sceneFrameRate, scenePacing, scenePixelRatio, softwareRenderer, type SceneQuality } from './scene3dPresentation';
import { type Rgba, type Scene3DDecal, type Scene3DFrame, type Scene3DUnit, type SceneVector, TOMBSTONE_MESH, createScene3DRenderer } from './scene3dRenderer';
import { type ReplayAssetGame, type SceneAssets, inSceneBounds, loadSceneAssets, sceneAssetSpec, scenePhaseRegion } from './scene3dAssets';
import { type GripTable, heldWeapon, loadSceneGrips, representativeWeapons } from './scene3dWeapons';
import { nativeSpellInstances, showSpellModels } from './scene3dSpellModels';
import { indexScene3DCombat, scene3DPose } from './scene3dMotion';
import { type NameplateHit, type SceneCaption, drawCaptions, nameplateDetails } from './scene3dNameplates';
import { type StageUnit, effectAnchorOnStage, effectsOnStage, indexStage, onOtherFloor, placeUnit, placeUnits, worldMarkersOnStage } from './stageDraw';
import { readStageColors } from './stageColors';
import { sceneWorldMarker, sceneWorldMarkerAssets } from './scene3dWorldMarkers';
import { WORLD_MARKERS } from './worldMarkers';

const CAMERA_SETTLE_MS = 220;
const UNIT_LIMIT = 160;
const EFFECT_LIMIT = 80;
const UNIT_SIZE = { player: 1.8, boss: 3.4, add: 1.6, pet: 0.9 };
const BACKDROP: Rgba = [0.044, 0.053, 0.071, 1];
const POISON: Rgba = [0.70, 0.94, 0.27, 0.96];
const HARMFUL: Rgba = [1, 0.38, 0.25, 0.9];
const BENEFICIAL: Rgba = [0.36, 0.85, 0.76, 0.72];
const PLAYER_ATTACK: Rgba = [0.76, 0.52, 1, 0.82];
const SELECTED: Rgba = [1, 0.82, 0.39, 0.9];
const TOMBSTONE_HEIGHT = 1.45;

export interface ReplayOrbitControls extends ReplayCameraControls {
  aim(view: Scene3DView): void;
}

interface Props {
  data: ReplayData;
  hud: HudIndex;
  floor?: number;
  highlight: number[] | null;
  selectedEffect: EffectInstance | null;
  cameraControls: RefObject<ReplayCameraControls | null>;
  orbitControls: RefObject<ReplayOrbitControls | null>;
  quality: SceneQuality;
  onRenderer(name: string): void;
  onUnavailable(): void;
  onScene(active: boolean): void;
}

export default function ReplayScene3D({ data, hud, floor, highlight, selectedEffect, cameraControls, orbitControls, onUnavailable, onScene, quality, onRenderer }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const screen = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLCanvasElement>(null);
  const fps = useRef<HTMLSpanElement>(null);
  const picks = useRef<{ highlight: Set<number> | null; selectedEffect: EffectInstance | null }>({ highlight: null, selectedEffect: null });
  const invalidate = useRef<() => void>(() => {});
  const qualityRef = useRef(quality);
  useEffect(() => {
    qualityRef.current = quality;
    invalidate.current();
  }, [quality]);
  const game = useApp((state) => state.log?.game?.kind ?? state.log?.dataGame ?? 'retail');
  const phaseAt = useMemo(() => scenePhaseRegion(data, game, floor ?? shownFloor(data, null)), [data, game, floor]);
  const region = useApp((state) => phaseAt?.(state.replay.time));

  useEffect(() => {
    picks.current = { highlight: highlight && new Set(highlight), selectedEffect };
    invalidate.current();
  }, [highlight, selectedEffect]);

  useEffect(() => {
    if (!host.current || !screen.current || !labels.current || !fps.current) return;
    onScene(false);
    const stage = mountScene(host.current, screen.current, labels.current, fps.current, data, hud, game, floor, picks, qualityRef, onRenderer, onUnavailable, onScene, region, Boolean(phaseAt));
    if (!stage) {
      onUnavailable();
      return;
    }
    cameraControls.current = orbitControls.current = stage.controls;
    invalidate.current = stage.invalidate;
    return () => {
      orbitControls.current = cameraControls.current = null;
      invalidate.current = () => {};
      stage.dispose();
    };
  }, [data, hud, game, floor, cameraControls, orbitControls, onRenderer, onUnavailable, onScene, region, phaseAt]);

  return (
    <div ref={host} className="replay-stage replay-stage-3d" role="application" aria-label={t('replay.scene3d')}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown W A S D + - 0" tabIndex={0}>
      <canvas ref={screen} aria-hidden="true" />
      <canvas ref={labels} className="scene3d-labels" aria-hidden="true" />
      <span ref={fps} className="scene3d-fps" aria-live="off" />
    </div>
  );
}

function mountScene(
  host: HTMLElement,
  canvas: HTMLCanvasElement,
  labels: HTMLCanvasElement,
  fps: HTMLSpanElement,
  data: ReplayData,
  hud: HudIndex,
  game: ReplayAssetGame,
  floor: number | undefined,
  picks: RefObject<{ highlight: Set<number> | null; selectedEffect: EffectInstance | null }>,
  qualityRef: RefObject<SceneQuality>,
  onRenderer: (name: string) => void,
  onUnavailable: () => void,
  onScene: (active: boolean) => void,
  region: string | undefined,
  phaseAware: boolean,
) {
  let renderer: ReturnType<typeof createScene3DRenderer>;
  try {
    renderer = createScene3DRenderer(canvas);
  } catch {
    return null;
  }
  if (!renderer) return null;
  onRenderer(renderer.name);
  const frameRate = sceneFrameRate(text => { fps.textContent = text; });
  frameRate.reset();
  const pacing = scenePacing(softwareRenderer(renderer.name));
  const ctx = labels.getContext('2d');
  const assets: SceneAssets = { meshes: new Set(), textures: new Set(), motions: new Set() };
  const controller = new AbortController();
  const root = document.documentElement;
  const index = indexStage(data, null, classicVehicleScene(game, data.encounterId, data.instanceId), true, floor);
  const combat = indexScene3DCombat(data.casts, data.swings);
  const weaponEffects = indexWeaponEffects(data);
  const nativeSpells = nativeSpellInstances(data);
  const spellLayers = new Map<EffectSide, {
    index: ReturnType<typeof indexSpellVisuals>;
    models: Awaited<ReturnType<typeof loadNativeSpellModels>>['models'];
  }>();
  const loggedGround = data.effects.filter(effect => effect.anchor && !effect.estimated);
  const spec = sceneAssetSpec(data, game, index.stageMap.uiMapId, region);
  const map = spec.environment;
  const regionBounds = phaseAware ? map?.bounds : undefined;
  const onRegion = ({ x, y }: { x: number; y: number }) => !regionBounds || inSceneBounds(regionBounds, -y, x);
  const groundAt = (east: number, north: number) => {
    const z = assets.groundAt?.(east, north);
    return z !== undefined && z >= (map?.minGroundZ ?? -Infinity) ? z : undefined;
  };
  const regionFrame = regionBounds ? frameWithWorldMarkers(robustBounds(data, index.stageMap.uiMapId, onRegion),
    data, index.stageMap.uiMapId, { minX: regionBounds[1], maxX: regionBounds[3], minY: -regionBounds[2], maxY: -regionBounds[0] }) : null;
  const opening = regionFrame ?? index.stageMap.frame ?? index.bounds ?? { minX: -12, maxX: 12, minY: -12, maxY: 12 };
  const north = (opening.minX + opening.maxX) / 2;
  const west = (opening.minY + opening.maxY) / 2;
  const toX = (y: number) => west - y;
  const toY = (x: number) => x - north;
  let maximumBossHeight = 0;
  for (const { unit } of index.units) {
    if (unit.kind === 'boss') maximumBossHeight = Math.max(maximumBossHeight, spec.unit(unit)?.size ?? 0);
  }
  const minimumView = Math.max(map?.bounds ? 30 : 15, maximumBossHeight * 3);
  const openingWidth = Math.max(minimumView, opening.maxY - opening.minY);
  const openingHeight = Math.max(minimumView, opening.maxX - opening.minX);
  const floorExtent = Math.max(80, Math.max(openingWidth, openingHeight) * 3);
  const emptyFloor = { minX: -floorExtent, maxX: floorExtent, minY: -floorExtent, maxY: floorExtent };
  let width = 0;
  let height = 0;
  let dragging = false;
  let frame = 0;
  let settling: number | undefined;
  let cameraActive = false;
  let dirty = true;
  let colors = readStageColors(root, true);
  let hits: { actor: number; x: number; y: number; footX: number; footY: number }[] = [];
  let nameplateHits: NameplateHit[] = [];
  let camera = fitOrbit(openingWidth, openingHeight, 1);
  let cameraMoved = false;
  let checkedTerrain = false;
  let nativeFloor: number | undefined;
  let sceneActive = false;
  let grips: GripTable | undefined;
  const textWidths = new Map<string, number>();
  const markerTexture = data.worldMarkers.length ? sceneWorldMarkerAssets(renderer) : undefined;

  const invalidate = () => {
    dirty = true;
    if (!frame && !controller.signal.aborted && !document.hidden) frame = requestAnimationFrame(draw);
  };

  // A short burst of wheel, pinch, keyboard or scrub events uses one
  // interactive resolution. Redraw the full still only once after it stops.
  function interactive() {
    cameraActive = true;
    window.clearTimeout(settling);
    settling = window.setTimeout(() => {
      cameraActive = false;
      if (!controller.signal.aborted && !useApp.getState().replay.playing) invalidate();
    }, CAMERA_SETTLE_MS);
    invalidate();
  }

  loadSceneAssets(renderer, assets, spec, controller.signal, invalidate);
  for (const side of ['boss', 'player'] as const) {
    void Promise.all([loadVisualSpells(game, controller.signal, side), loadNativeSpellModels(data, game, controller.signal, side)])
      .then(([spells, bindings]) => {
        if (controller.signal.aborted) return;
        spellLayers.set(side, { index: indexSpellVisuals(data, spells, bindings.lifetimes, side), models: bindings.models });
        loadSceneAssets(renderer, assets, bindings, controller.signal, invalidate);
        invalidate();
      });
  }
  if (index.units.some(({ unit }) => representativeWeapons(unit))) {
    void loadSceneGrips(controller.signal).then(result => { grips = result; invalidate(); });
  }
  const unsubscribe = useApp.subscribe((state, previous) => {
    if (state.replay === previous.replay) return;
    if (state.replay.playing !== previous.replay.playing) frameRate.reset();
    if (!state.replay.playing && !previous.replay.playing && state.replay.time !== previous.replay.time) interactive();
    else invalidate();
  });
  const themeObserver = new MutationObserver(() => { colors = readStageColors(root, true); invalidate(); });
  themeObserver.observe(root, { attributes: true, attributeFilter: ['data-theme', 'data-mode'] });

  const resize = () => {
    const rect = host.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    if (!cameraMoved) camera = fitOrbit(openingWidth, openingHeight, width / Math.max(1, height));
    invalidate();
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  function draw(at: number) {
    frame = 0;
    const { replay } = useApp.getState();
    if (document.hidden || width < 1 || height < 1 || !renderer) return;
    if (!dirty && !replay.playing) return;
    const quality = qualityRef.current;
    if (!pacing.ready(at, quality, renderer.busy)) {
      frame = requestAnimationFrame(draw);
      return;
    }
    dirty = false;
    const started = performance.now();
    const dpr = window.devicePixelRatio || 1;
    const tier = pacing.tier(quality);
    const detail = cameraActive || dragging ? 'camera' : replay.playing ? 'live' : 'still';
    const labelRatio = scenePixelRatio(width, height, dpr, detail === 'still' ? 'label' : 'liveLabel', tier);
    resizeBuffer(canvas, width, height, scenePixelRatio(width, height, dpr, detail, tier));
    resizeBuffer(labels, width, height, labelRatio);
    const now = replayNow();
    if (!checkedTerrain && map && assets.groundAt && assets.meshes.has(map.mesh)) {
      checkedTerrain = true;
      const players = index.units.filter(({ unit, vehicle }) => unit.kind === 'player'
        || (vehicle?.kind === 'body' && !vehicle.hostile));
      const samples = players.length ? players.map(({ track }) => track) : data.tracks;
      const heights = samples.flatMap((track) => {
        const indices = map.uiMapId || regionBounds ? track.t.flatMap((_, i) =>
          onRegion({ x: track.x[i], y: track.y[i] }) && (!map.uiMapId || track.map[i] === map.uiMapId) ? [i] : []) : null;
        return [0.25, 0.5, 0.75].flatMap((fraction) => {
          const i = indices ? indices[Math.floor(indices.length * fraction)] : Math.floor(track.t.length * fraction);
          if (i === undefined || i >= track.t.length) return [];
          return [groundAt(-track.y[i], track.x[i])];
        });
      });
      const hits = heights.filter((height): height is number => height !== undefined);
      if (hits.length && hits.length * 2 >= heights.length) {
        hits.sort((a, b) => a - b);
        nativeFloor = groundAt(-west, north) ?? hits[Math.floor(hits.length / 2)];
      }
    }
    const terrain = nativeFloor !== undefined && replay.layers.map && map && assets.textures.has(map.texture) ? map : undefined;
    if (Boolean(terrain) !== sceneActive) { sceneActive = Boolean(terrain); onScene(sceneActive); }
    const heightAt = (x: number, y: number) => terrain
      ? (groundAt(x - west, y + north) ?? nativeFloor ?? 0) + terrain.elevationOffset
      : 0;
    const followed = replay.follow && replay.selected !== null ? index.byActor.get(replay.selected) : undefined;
    const follow = followed && !onOtherFloor(index, followed, now) && placeUnit(followed, now);
    if (follow && onRegion(follow)) camera = { ...camera, x: toX(follow.y), y: toY(follow.x) };
    const matrix = orbitMatrix({ ...camera, z: heightAt(camera.x, camera.y) }, width / height);
    const positions = placeUnits(index, now, replay.filters, { cx: north, cy: west, scale: 1 }, 0, 0).placed;
    const placed = regionBounds ? positions.filter(onRegion) : positions;
    const visibleActors = new Set(placed.map(entry => entry.stage.unit.actor));
    function vehicleAttachment(stage: StageUnit, time: number) {
      const offset = stage.vehicle?.attachmentOffset;
      const parentId = stage.unit.vehicleParent;
      const parent = parentId === undefined || !visibleActors.has(parentId) ? undefined : index.byActor.get(parentId);
      const chassis = parent && !onOtherFloor(index, parent, time) && placeUnit(parent, time);
      if (!offset || !chassis || chassis.dead) return null;
      const x = toX(chassis.y);
      const y = toY(chassis.x);
      const facing = chassis.facing + Math.PI / 2;
      const sin = Math.sin(facing);
      const cos = Math.cos(facing);
      return {
        x: x + offset[0] * cos - offset[1] * sin,
        y: y + offset[0] * sin + offset[1] * cos,
        z: heightAt(x, y) + offset[2],
      };
    }
    function combatPointAt(actor: number, time: number, attachment?: SpellVisualAttachment): SpellVisualPoint | null {
      const stage = index.byActor.get(actor);
      if (!stage || !visibleActors.has(actor) || onOtherFloor(index, stage, time)) return null;
      const at = placeUnit(stage, time);
      if (!at || at.stale || (at.dead && stage.unit.kind === 'player')) return null;
      const groundX = toX(at.y);
      const groundY = toY(at.x);
      const mounted = stage.vehicle?.kind === 'attachment' ? vehicleAttachment(stage, time) : null;
      if (stage.vehicle?.kind === 'attachment' && !mounted) return null;
      const { x, y, z } = mounted ?? { x: groundX, y: groundY, z: heightAt(groundX, groundY) };
      const asset = spec.unit(stage.unit, time);
      const point = { x, y, z, facing: at.facing + Math.PI / 2,
        height: asset?.size ?? UNIT_SIZE[stage.unit.kind] };
      if (!attachment || asset?.mesh !== attachment.model) return point;
      const sampled = renderer?.sampleGrip(asset.mesh, attachment, scene3DPose(combat, { ...at, stage }, time));
      const [localX, localY, localZ] = sampled?.position ?? attachment.position;
      const sin = Math.sin(point.facing);
      const cos = Math.cos(point.facing);
      const aim = sampled?.axis;
      return {
        x: x + (localX * cos - localY * sin) * point.height,
        y: y + (localX * sin + localY * cos) * point.height,
        z: point.z + localZ * point.height,
        facing: point.facing + (aim && Math.hypot(aim[0], aim[1]) > .001 ? Math.atan2(aim[1], aim[0]) : 0),
        height: point.height,
      };
    }
    const showEffects = (side: EffectSide) => side === 'boss' ? replay.layers.bossEffects : replay.layers.playerEffects;
    const units: Scene3DUnit[] = [];
    const luminous: Scene3DUnit[] = [];
    const props: Scene3DUnit[] = [];
    const decals: Scene3DDecal[] = [];
    const captions: SceneCaption[] = [];
    hits = [];
    ctx?.setTransform(labelRatio, 0, 0, labelRatio, 0, 0);
    ctx?.clearRect(0, 0, width, height);

    for (const entry of placed) {
      if (units.length + luminous.length === UNIT_LIMIT) break;
      const { unit, label, classKey, vehicle } = entry.stage;
      const model = spec.unit(unit, now);
      if (vehicle?.kind === 'attachment') {
        const position = vehicleAttachment(entry.stage, now);
        if (position && model && assets.meshes.has(model.mesh)) {
          props.push({
            ...position, facing: entry.facing + Math.PI / 2, scale: model.size, color: rgba(colors.accent, 1),
            mesh: model.mesh, texture: assets.textures.has(model.texture) ? model.texture : undefined,
          });
        }
        continue;
      }
      const x = toX(entry.y);
      const y = toY(entry.x);
      const z = heightAt(x, y);
      const depth = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
      if (depth <= 0) continue;
      const tombstone = entry.dead && unit.kind === 'player';
      const hasMesh = model && !tombstone && assets.meshes.has(model.mesh);
      const pose = tombstone ? undefined : scene3DPose(combat, entry, now);
      const size = tombstone ? TOMBSTONE_HEIGHT : model?.size ?? UNIT_SIZE[unit.kind];
      const heightRatio = hasMesh && assets.motions?.has(model.mesh) ? model.nameplateHeight ?? 1 : 1;
      const captionHeight = size * heightRatio * (1 - 0.64 * (pose?.[4] ?? 0));
      const screen = projectScene(matrix, x, y, z + captionHeight + 0.25, width, height);
      const foot = projectScene(matrix, x, y, z, width, height);
      if (!foot) continue;
      // A tall unit's nameplate can be outside the frame while its mesh is still in view.
      const margin = 60 + size * height / depth;
      if (screen && (Math.max(foot.x, screen.x) < -margin || Math.min(foot.x, screen.x) > width + margin ||
          Math.max(foot.y, screen.y) < -margin || Math.min(foot.y, screen.y) > height + margin)) continue;
      const selected = unit.actor === replay.selected;
      const dimmed = picks.current.highlight && !picks.current.highlight.has(unit.actor);
      const classTint = classKey ? colors.classes[classKey] : undefined;
      const tint = unit.kind === 'boss' ? colors.boss : unit.kind === 'add' ? colors.add : classTint ?? colors.accent;
      const color: Rgba = tombstone ? [0.6, 0.64, 0.68, dimmed ? 0.68 : 1]
        : rgba(tint, entry.dead || dimmed ? 0.68 : entry.stale ? 0.8 : 1);
      const facing = hasMesh || replay.layers.facing ? entry.facing : 0;
      const avatar: Scene3DUnit = { x, y, z, facing: facing + Math.PI / 2, pose,
        scale: size, color, mesh: tombstone ? TOMBSTONE_MESH : hasMesh ? model.mesh : undefined,
        texture: hasMesh && assets.textures.has(model.texture) ? model.texture : undefined };
      if (model?.additive && avatar.mesh && avatar.texture) luminous.push({ ...avatar, additive: true, emissive: true, opacity: model.opacity });
      else units.push(avatar);
      const equip = tombstone || model?.shapeshift ? undefined : representativeWeapons(unit);
      const grip = avatar.mesh && grips?.[avatar.mesh];
      if (equip && grip) {
        const right = heldWeapon(renderer, avatar, grip, equip.right);
        const left = equip.left && grip.left && heldWeapon(renderer, avatar, grip.left, equip.left);
        if (right?.mesh && assets.meshes.has(right.mesh)) props.push(right);
        if (left && left.mesh && assets.meshes.has(left.mesh)) props.push(left);
      }
      hits.push({ actor: unit.actor, ...(screen ?? foot), footX: foot.x, footY: foot.y });
      if (ctx && unit.kind === 'player' && !entry.dead) drawPlayerAnchor(ctx, foot, classTint || '#f0f4fb', selected, Boolean(dimmed));
      if (selected) decals.push({ x, y, z: z + 0.045, radius: Math.min(4, Math.max(1.5, size * 0.35)), color: SELECTED });
      const enemy = vehicle ? vehicle.hostile : unit.kind === 'boss' || unit.kind === 'add';
      if (screen && replay.layers[enemy ? 'enemyNameplates' : 'playerNameplates']) {
        const health = entry.stage.health && healthAt(entry.stage.health, now);
        const percent = entry.dead ? 0 : health && health.max > 0 ? Math.min(100, Math.max(0, (health.current / health.max) * 100)) : null;
        captions.push({ actor: unit.actor, text: label, ...screen, selected, dimmed: Boolean(dimmed), tint,
          priority: selected ? 5 : unit.kind === 'boss' ? 4 : unit.kind === 'player' && !dimmed ? 1 : 0,
          bar: { percent, value: enemy && health && !entry.dead ? formatAmount(health.current) : null, enemy,
            ...nameplateDetails(hud, unit, now, entry.dead) } });
      }
    }

    if (replay.layers.effects) for (const { effect, center, facing } of effectsOnStage(index, effectsAt(data, now), now)) {
      if (!center || !onRegion(center) || decals.length >= EFFECT_LIMIT || effect.radiusYd <= 0 || effectMissingDirection(effect, facing)) continue;
      const selected = picks.current.selectedEffect === effect;
      const caster = index.byActor.get(effect.caster)?.unit.kind;
      const poison = isPoisonPool(effect);
      const damageColor = poison ? POISON : effectSide(effect, caster) === 'player' ? PLAYER_ATTACK : HARMFUL;
      const color = selected ? SELECTED : effect.kind === 'harmful' ? damageColor : BENEFICIAL;
      const x = toX(center.y);
      const y = toY(center.x);
      const z = heightAt(x, y);
      const shape = sceneEffectShape(effect, facing);
      decals.push({ x, y, z: z + 0.12, radius: effect.radiusYd, kind: poison ? 'poison' : effect.kind,
        color: [color[0], color[1], color[2], color[3] * (center.stale ? 0.55 : 1)],
        estimated: effect.estimated, shape });
      if (selected) {
        const point = projectScene(matrix, x, y, z + 0.2, width, height);
        if (point) captions.push({ text: effectAreaLabel(effect), ...point, selected: true, dimmed: false, priority: 3 });
      }
    }

    const markerModels: Scene3DUnit[] = [];
    if (replay.layers.worldMarkers && markerTexture) for (const mark of worldMarkersOnStage(index, now)) {
      if (!onRegion(mark)) continue;
      const look = WORLD_MARKERS[mark.marker];
      if (!look) continue;
      const color = colors.markers[look.symbol];
      const tint = rgba(color, 1);
      const x = toX(mark.y);
      const y = toY(mark.x);
      const z = heightAt(x, y);
      decals.push({ x, y, z: z + .06, radius: 1.05, color: tint });
      const texture = markerTexture(look.symbol, color);
      if (texture) markerModels.push(...sceneWorldMarker(x, y, z, tint, texture, camera, matrix, height));
    }
    const axis: SceneVector = [
      Math.sin(camera.yaw) * Math.cos(camera.pitch), -Math.cos(camera.yaw) * Math.cos(camera.pitch), Math.sin(camera.pitch),
    ];
    const groundPoint = (visual: SpellVisual) => {
      const point = spellGroundPose(data, visual, now, loggedGround, (anchor, time) => effectAnchorOnStage(index, anchor, time));
      if (!point || !onRegion(point)) return null;
      const x = toX(point.y);
      const y = toY(point.x);
      const facing = point.facing == null ? undefined : point.facing + Math.PI / 2;
      return { x, y, z: heightAt(x, y) + .1, height: 0, facing };
    };
    const nativeModels: Scene3DUnit[] = [];
    for (const side of ['boss', 'player'] as const) {
      const layer = spellLayers.get(side);
      if (!layer || !showEffects(side)) continue;
      const active = spellVisualsAt(layer.index, now);
      if (replay.layers.effects) appendSpellContactAreas(active, now, combatPointAt, decals, EFFECT_LIMIT);
      const native = showNativeSpellModels(active, layer.models, now, axis, combatPointAt, groundPoint,
        (mesh, texture) => assets.meshes.has(mesh) && assets.textures.has(texture), side);
      nativeModels.push(...native.models);
      if (ctx) drawCombatSpellEffects(ctx, active, now, combatPointAt,
        point => projectScene(matrix, point.x, point.y, point.z, width, height), native.shown, groundPoint);
    }
    if (ctx && replay.layers.playerEffects) drawWeaponEffects(ctx, weaponEffects, now, (actor, t, source) => {
      const stage = index.byActor.get(actor);
      if (!stage || !visibleActors.has(actor) || onOtherFloor(index, stage, t)) return null;
      const at = placeUnit(stage, t);
      if (!at || at.stale || at.dead && source) return null;
      const x = toX(at.y);
      const y = toY(at.x);
      const model = spec.unit(stage.unit, t);
      if (model?.shapeshift) return null;
      const heightRatio = model && assets.motions?.has(model.mesh) ? model.nameplateHeight ?? 1 : 1;
      const level = (model?.size ?? UNIT_SIZE[stage.unit.kind]) * heightRatio * .56;
      return projectScene(matrix, x, y, heightAt(x, y) + level, width, height);
    });
    nameplateHits = ctx ? drawCaptions(ctx, captions, textWidths, width, height) : [];

    const environment = terrain ? {
      x: toX(0), y: toY(0), z: terrain.elevationOffset, facing: 0, scale: 1,
      color: terrain.color, mesh: terrain.mesh, texture: terrain.texture && assets.textures.has(terrain.texture) ? terrain.texture : undefined,
    } : undefined;
    const floor: Scene3DFrame['floor'] = terrain
      ? { ...emptyFloor, z: (nativeFloor ?? 0) + terrain.elevationOffset - 24 }
      : emptyFloor;
    const terrainDecals: Scene3DFrame['terrainDecals'] = terrain && assets.groundAt ? {
      surface: assets.groundAt,
      offset: [toX(0), toY(0), terrain.elevationOffset],
      minZ: terrain.minGroundZ ?? -Infinity,
    } : undefined;
    const visuals = replay.layers.bossEffects ? showSpellModels(nativeSpells, now, (actor, t) => {
      const stage = index.byActor.get(actor);
      if (!stage || onOtherFloor(index, stage, t)) return null;
      const at = placeUnit(stage, t);
      if (!at || at.stale) return null;
      const x = toX(at.y);
      const y = toY(at.x);
      return { x, y, z: heightAt(x, y) };
    }, key => assets.meshes.has(key) && assets.textures.has(key)) : undefined;
    const drawn = renderer.draw({ matrix, background: BACKDROP, floor, grid: replay.layers.grid, units: [...units, ...props], decals, environment, terrainDecals,
      visuals: [...luminous, ...(visuals ?? []), ...nativeModels, ...markerModels] });
    if (detail === 'still') frameRate.reset();
    else if (drawn) frameRate.drawn(at);
    if (detail !== 'still') pacing.sample(at, performance.now() - started, replay.playing, quality);
    if (replay.playing && !frame) frame = requestAnimationFrame(draw);
  }

  type Touch = { x: number; y: number };
  const touches = new Map<number, Touch>();
  let gesture: { id: number; x: number; y: number; panning: boolean; moved: boolean } | null = null;
  const midpoint = () => {
    const [a, b] = touches.values();
    return b && { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const pan = (dx: number, dy: number) => {
    const app = useApp.getState();
    if (app.replay.follow) app.setReplayFollow(false);
    camera = moveOrbit(camera, dx, dy, height);
  };
  const changed = () => { cameraMoved = true; interactive(); };
  const down = (event: PointerEvent) => {
    if (event.button > 2) return;
    host.focus({ preventScroll: true });
    host.setPointerCapture?.(event.pointerId);
    if (event.pointerType === 'touch') touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    gesture = touches.size > 1 ? null : { id: event.pointerId, x: event.clientX, y: event.clientY, panning: event.shiftKey || event.button !== 0, moved: false };
  };
  const move = (event: PointerEvent) => {
    const before = midpoint();
    if (touches.has(event.pointerId)) touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const after = midpoint();
    if (before && after) {
      dragging = true;
      pan(after.x - before.x, after.y - before.y);
      if (before.distance > 0 && after.distance > 0) camera = zoomOrbit(camera, after.distance / before.distance);
      changed();
      return;
    }
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.x;
    const dy = event.clientY - gesture.y;
    if (!gesture.moved && pressGesture(dx, dy, false) === 'click') return;
    gesture = { ...gesture, x: event.clientX, y: event.clientY, moved: true };
    dragging = true;
    host.dataset.dragging = 'true';
    if (gesture.panning) pan(dx, dy);
    else camera = orbitCamera(camera, dx, dy);
    changed();
  };
  const end = (event: PointerEvent) => {
    touches.delete(event.pointerId);
    if (dragging) { dragging = false; interactive(); }
    delete host.dataset.dragging;
    if (gesture?.id !== event.pointerId) return;
    if (!gesture.moved && event.type === 'pointerup' && event.button === 0) {
      const box = host.getBoundingClientRect();
      const x = event.clientX - box.left;
      const y = event.clientY - box.top;
      let distance = 19;
      let actor = nameplateHits.find(({ left, right, top, bottom }) => x >= left && x <= right && y >= top && y <= bottom)?.actor ?? null;
      if (actor === null) {
        for (const hit of hits) {
          const next = Math.min(Math.hypot(hit.x - x, hit.y - y), Math.hypot(hit.footX - x, hit.footY - y));
          if (next < distance) { distance = next; actor = hit.actor; }
        }
      }
      useApp.getState().selectReplayUnit(actor);
    }
    gesture = null;
  };
  const zoom = (factor: number) => { camera = zoomOrbit(camera, factor); changed(); };
  const controls: ReplayOrbitControls = {
    zoomIn: () => zoom(1.25),
    zoomOut: () => zoom(0.8),
    fit: () => {
      const app = useApp.getState();
      if (app.replay.follow) app.setReplayFollow(false);
      camera = fitOrbit(openingWidth, openingHeight, width / Math.max(1, height));
      changed();
    },
    aim: (view) => { camera = aimCamera(camera, view); changed(); },
  };
  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    zoom(replayWheelZoom(event, height));
  };
  const key = (event: KeyboardEvent) => {
    if (event.altKey || event.metaKey || event.ctrlKey) return;
    switch (event.key.toLowerCase()) {
      case 'w': pan(0, 28); break;
      case 's': pan(0, -28); break;
      case 'a': pan(28, 0); break;
      case 'd': pan(-28, 0); break;
      case 'arrowleft': camera = orbitCamera(camera, -20, 0); break;
      case 'arrowright': camera = orbitCamera(camera, 20, 0); break;
      case 'arrowup': camera = orbitCamera(camera, 0, 16); break;
      case 'arrowdown': camera = orbitCamera(camera, 0, -16); break;
      case '+': case '=': controls.zoomIn(); break;
      case '-': controls.zoomOut(); break;
      case '0': controls.fit(); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    changed();
  };
  const contextMenu = (event: Event) => event.preventDefault();
  const lost = (event: Event) => { event.preventDefault(); onUnavailable(); };
  const visibility = () => {
    frameRate.reset();
    if (!document.hidden) invalidate();
    else { cancelAnimationFrame(frame); frame = 0; }
  };
  host.addEventListener('pointerdown', down);
  host.addEventListener('pointermove', move);
  host.addEventListener('pointerup', end);
  host.addEventListener('pointercancel', end);
  host.addEventListener('lostpointercapture', end);
  host.addEventListener('wheel', wheel, { passive: false });
  host.addEventListener('keydown', key);
  host.addEventListener('dblclick', controls.fit);
  host.addEventListener('contextmenu', contextMenu);
  canvas.addEventListener('webglcontextlost', lost);
  document.addEventListener('visibilitychange', visibility);

  return { controls, invalidate, dispose: () => {
    controller.abort();
    window.clearTimeout(settling);
    resizeObserver.disconnect();
    themeObserver.disconnect();
    unsubscribe();
    document.removeEventListener('visibilitychange', visibility);
    canvas.removeEventListener('webglcontextlost', lost);
    host.removeEventListener('pointerdown', down);
    host.removeEventListener('pointermove', move);
    host.removeEventListener('pointerup', end);
    host.removeEventListener('pointercancel', end);
    host.removeEventListener('lostpointercapture', end);
    host.removeEventListener('wheel', wheel);
    host.removeEventListener('keydown', key);
    host.removeEventListener('dblclick', controls.fit);
    host.removeEventListener('contextmenu', contextMenu);
    cancelAnimationFrame(frame);
    renderer.dispose();
  } };
}

function sceneEffectShape(effect: EffectInstance, direction: number | null | undefined): Scene3DDecal['shape'] {
  const { shape } = effect;
  if (shape?.type === 'annulus') return { kind: 'annulus', innerRadius: shape.innerRadiusYd };
  // Log north/west maps to scene east/north as (-west, north).
  const facing = (direction ?? 0) + Math.PI / 2;
  if (shape?.type === 'cone') return { kind: 'cone', angle: shape.angleDeg * Math.PI / 180, facing };
  if (shape?.type === 'line') return { kind: 'line', width: shape.widthYd, facing };
  return undefined;
}

function rgba(hex: string, brightness: number): Rgba {
  const channels = hex.match(/^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i)?.slice(1);
  const rgb = channels?.map((value) => parseInt(value, 16) / 255) ?? [0.59, 0.73, 0.86];
  return [rgb[0] * brightness, rgb[1] * brightness, rgb[2] * brightness, 1];
}

function resizeBuffer(canvas: HTMLCanvasElement, width: number, height: number, ratio: number) {
  const pixelsW = Math.max(1, Math.floor(width * ratio));
  const pixelsH = Math.max(1, Math.floor(height * ratio));
  if (canvas.width !== pixelsW) canvas.width = pixelsW;
  if (canvas.height !== pixelsH) canvas.height = pixelsH;
}

function drawPlayerAnchor(ctx: CanvasRenderingContext2D, foot: { x: number; y: number }, tint: string, selected: boolean, dimmed: boolean) {
  ctx.globalAlpha = dimmed ? 0.4 : 0.9;
  ctx.beginPath();
  ctx.arc(foot.x, foot.y, selected ? 4 : 2.7, 0, Math.PI * 2);
  ctx.strokeStyle = '#10141a';
  ctx.lineWidth = 2;
  ctx.fillStyle = tint;
  ctx.stroke();
  ctx.fill();
  ctx.globalAlpha = 1;
}
