import type { MapArtTable, ReplayData } from '../../api/types';
import { imageUrl } from '../../imageBase';
import { mapPath } from '../../imagePaths';
import type { Bounds } from './camera';
import { UNKNOWN_MAP, deathAt, floorAt, groupBy, isDeadAt, placementAt } from './playback';

/** Side of the square the stage opens on around a boss pin. */
export const ARENA_SIZE_YD = 110;
/** Below this share of the pull's player samples the pin's floor is not shown. */
export const PIN_SHARE_MIN = 0.5;
const TRIM_SHARE = 0.05;

export type MapBoundsYd = { minX: number; maxX: number; minY: number; maxY: number };
export type StageMapRegion = { bounds: MapBoundsYd; alternate: boolean; imageUrl?: string };
export type StageMap = {
  /** `null`: the bundle holds no floor data. */
  uiMapId: number | null;
  /** The log's bounds, else the exported ones. */
  bounds: MapBoundsYd | null;
  /** The opening view in world yards. */
  frame: Bounds | null;
  /** Only for raid maps. */
  imageUrl: string | null;
  overview?: boolean;
  /** For a floor which contains disconnected encounter regions. */
  region?: MapBoundsYd;
};

function playerActors(data: ReplayData): Set<number> {
  return new Set(data.units.filter((unit) => unit.kind === 'player').map((unit) => unit.actor));
}

function playerSamplesPerFloor(data: ReplayData): Map<number, number> {
  const players = playerActors(data);
  const counts = new Map<number, number>();
  for (const track of data.tracks) {
    if (!players.has(track.actor)) continue;
    track.t.forEach((t, i) => {
      const map = track.map[i];
      if (t >= 0 && map !== UNKNOWN_MAP) counts.set(map, (counts.get(map) ?? 0) + 1);
    });
  }
  return counts;
}

export function replayFloors(data: ReplayData): number[] {
  return [...playerSamplesPerFloor(data).keys()].sort((a, b) => a - b);
}

/** Selects current player positions, or the last known ones when the raid has no recent living sample. */
export function raidPlacementsAt(data: ReplayData) {
  const actors = playerActors(data);
  const tracks = data.tracks.filter((track) => actors.has(track.actor));
  const deaths = groupBy(data.deaths, (death) => death.actor);
  return (time: number, floor?: number) => {
    const positions = tracks.flatMap((track) => {
      const death = deathAt(deaths.get(track.actor) ?? [], time);
      const map = floorAt(track, time, death);
      if (map === UNKNOWN_MAP || (floor !== undefined && map !== floor)) return [];
      const position = placementAt(track, time, death);
      return position ? [{ ...position, map }] : [];
    });
    const current = positions.filter((position) => !position.dead && !position.stale);
    if (current.length) return current;
    const living = positions.filter((position) => !position.dead);
    return living.length ? living : positions;
  };
}

/** Follows the raid's floor in either playback direction. A tie favors the main floor. */
export function replayFloorAt(data: ReplayData) {
  const positionsAt = raidPlacementsAt(data);
  const main = shownFloor(data, null) ?? undefined;
  return (time: number) => {
    const counts = new Map<number, number>();
    for (const { map } of positionsAt(time)) counts.set(map, (counts.get(map) ?? 0) + 1);
    let floor = main;
    let most = 0;
    for (const [map, count] of counts) {
      if (count > most || (count === most && (map === main || (floor !== main && map < (floor ?? Infinity))))) {
        floor = map;
        most = count;
      }
    }
    return floor;
  };
}

/** The arena frame correction's floor, else the pin's, unless it holds less than `PIN_SHARE_MIN` of the pull's player samples; then the floor holding most of them. */
export function shownFloor(data: ReplayData, table: MapArtTable | null): number | null {
  const counts = playerSamplesPerFloor(data);
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const preferred = data.arenaFrame?.uiMapId ?? table?.pins[data.encounterId]?.uiMapId;
  if (preferred !== undefined && (counts.get(preferred) ?? 0) / total >= PIN_SHARE_MIN) return preferred;
  let majority: [number, number] | null = null;
  for (const [map, count] of counts) {
    if (!majority || count > majority[1] || (count === majority[1] && map < majority[0])) majority = [map, count];
  }
  return majority?.[0] ?? null;
}

export function pinToWorld(pin: { u: number; v: number }, b: MapBoundsYd): { x: number; y: number } {
  return { x: b.maxX - pin.v * (b.maxX - b.minX), y: b.maxY - pin.u * (b.maxY - b.minY) };
}

function trimmedSpan(values: number[]): [number, number] {
  const sorted = [...values].sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * TRIM_SHARE);
  return [sorted[cut], sorted[sorted.length - 1 - cut]];
}

type Point = { x: number; y: number };

function livingPlayerPositions(data: ReplayData, uiMapId: number | null): Point[] {
  const players = playerActors(data);
  const deaths = groupBy(data.deaths, (death) => death.actor);
  const positions: Point[] = [];
  for (const track of data.tracks) {
    if (!players.has(track.actor)) continue;
    const ownDeaths = deaths.get(track.actor) ?? [];
    track.t.forEach((t, i) => {
      if (t < 0 || (uiMapId !== null && track.map[i] !== uiMapId) || isDeadAt(deathAt(ownDeaths, t), t)) return;
      positions.push({ x: track.x[i], y: track.y[i] });
    });
  }
  return positions;
}

function boundsOfTrimmed(positions: Point[]): Bounds | null {
  if (positions.length === 0) return null;
  const [minX, maxX] = trimmedSpan(positions.map((p) => p.x));
  const [minY, maxY] = trimmedSpan(positions.map((p) => p.y));
  return { minX, maxX, minY, maxY };
}

const contains = (b: Bounds, p: Point) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;

/** The extent of the living players' samples from the pull start on `uiMapId` (any floor when `null`), the outermost few cut off. */
export function robustBounds(data: ReplayData, uiMapId: number | null, within?: (position: Point) => boolean): Bounds | null {
  const positions = livingPlayerPositions(data, uiMapId);
  return boundsOfTrimmed(within ? positions.filter(within) : positions);
}

export function mapImageUrl(entry: { zone: number; floor: number | null; localImage?: string }): string {
  return entry.localImage ? `${import.meta.env.BASE_URL}${entry.localImage}` : imageUrl(mapPath(entry));
}

function squareAround(x: number, y: number, size: number): Bounds {
  return { minX: x - size / 2, maxX: x + size / 2, minY: y - size / 2, maxY: y + size / 2 };
}

function mapBounds(data: ReplayData, table: MapArtTable | null, uiMapId: number): MapBoundsYd | null {
  const source = data.maps.find((map) => map.uiMapId === uiMapId) ?? table?.maps[uiMapId];
  return source ? { minX: source.minX, maxX: source.maxX, minY: source.minY, maxY: source.maxY } : null;
}

function openingFrame(data: ReplayData, table: MapArtTable | null, uiMapId: number | null, bounds: MapBoundsYd | null, region?: MapBoundsYd): Bounds | null {
  if (region) return robustBounds(data, uiMapId, (point) => contains(region, point)) ?? region;
  const arena = data.arenaFrame;
  if (arena && uiMapId !== null && arena.uiMapId === uiMapId) return squareAround(arena.x, arena.y, arena.sizeYd);
  const positions = livingPlayerPositions(data, uiMapId);
  const fit = boundsOfTrimmed(positions);
  const pin = table?.pins[data.encounterId];
  if (pin && uiMapId !== null && pin.uiMapId === uiMapId && bounds) {
    const centre = pinToWorld(pin, bounds);
    const arenaAtPin = squareAround(centre.x, centre.y, ARENA_SIZE_YD);
    const pinMissesThePull = fit !== null && !positions.some((p) => contains(fit, p) && contains(arenaAtPin, p));
    if (!pinMissesThePull) return arenaAtPin;
  }
  return fit;
}

/** Fit nearby raid assignments alongside the raid. A marker left in another room must not pull the camera away. */
export function frameWithWorldMarkers(frame: Bounds | null, data: ReplayData, floor: number | null, region?: MapBoundsYd): Bounds | null {
  if (!frame || !data.worldMarkers.length) return frame;
  const fitted = { ...frame };
  const margin = ARENA_SIZE_YD / 2;
  for (const marker of data.worldMarkers) {
    if (floor !== null && marker.uiMapId != null && marker.uiMapId !== UNKNOWN_MAP && marker.uiMapId !== floor) continue;
    if (region && !contains(region, marker)) continue;
    const { x, y } = marker;
    if (x < frame.minX - margin || x > frame.maxX + margin || y < frame.minY - margin || y > frame.maxY + margin) continue;
    fitted.minX = Math.min(fitted.minX, x);
    fitted.maxX = Math.max(fitted.maxX, x);
    fitted.minY = Math.min(fitted.minY, y);
    fitted.maxY = Math.max(fitted.maxY, y);
  }
  return fitted;
}

export function stageMap(data: ReplayData, table: MapArtTable | null, floor?: number, region?: StageMapRegion): StageMap {
  const uiMapId = floor ?? shownFloor(data, table);
  const bounds = region?.alternate ? region.bounds : uiMapId === null ? null : mapBounds(data, table, uiMapId);
  const entry = uiMapId === null ? undefined : table?.maps[uiMapId];
  return {
    uiMapId,
    bounds,
    frame: frameWithWorldMarkers(openingFrame(data, table, uiMapId, bounds, region?.bounds), data, uiMapId, region?.bounds),
    imageUrl: region?.alternate ? region.imageUrl ?? null : entry?.raid && bounds ? mapImageUrl(entry) : null,
    region: region?.bounds,
  };
}
