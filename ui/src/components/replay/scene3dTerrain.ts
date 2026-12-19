import type { Scene3DMesh } from './scene3dRenderer';

const CELL_SIZE = 12;

/** Static, roof-free support surfaces in native east, north and elevation coordinates. */
export function terrainSampler({ positions, indices }: Scene3DMesh) {
  const cells = new Map<string, number[]>();
  const cell = (value: number) => Math.floor(value / CELL_SIZE);
  for (let offset = 0; offset < indices.length; offset += 3) {
    const a = indices[offset] * 3;
    const b = indices[offset + 1] * 3;
    const c = indices[offset + 2] * 3;
    const west = cell(Math.min(positions[a], positions[b], positions[c]));
    const east = cell(Math.max(positions[a], positions[b], positions[c]));
    const south = cell(Math.min(positions[a + 1], positions[b + 1], positions[c + 1]));
    const north = cell(Math.max(positions[a + 1], positions[b + 1], positions[c + 1]));
    if ((east - west + 1) * (north - south + 1) > 256) continue;
    for (let i = west; i <= east; i++) {
      for (let j = south; j <= north; j++) {
        const key = `${i},${j}`;
        const list = cells.get(key);
        if (list) list.push(offset);
        else cells.set(key, [offset]);
      }
    }
  }
  const heightAt = (x: number, y: number): number | undefined => {
    let height: number | undefined;
    for (const offset of cells.get(`${cell(x)},${cell(y)}`) ?? []) {
      const a = indices[offset] * 3;
      const b = indices[offset + 1] * 3;
      const c = indices[offset + 2] * 3;
      const dx = x - positions[a];
      const dy = y - positions[a + 1];
      const bx = positions[b] - positions[a];
      const by = positions[b + 1] - positions[a + 1];
      const cx = positions[c] - positions[a];
      const cy = positions[c + 1] - positions[a + 1];
      const det = bx * cy - by * cx;
      if (Math.abs(det) < 0.0001) continue;
      const u = (dx * cy - dy * cx) / det;
      const v = (dy * bx - dx * by) / det;
      if (u < -0.0001 || v < -0.0001 || u + v > 1.0001) continue;
      const z = (1 - u - v) * positions[a + 2] + u * positions[b + 2] + v * positions[c + 2];
      if (height === undefined || z > height) height = z;
    }
    return height;
  };
  return Object.assign(heightAt, {
    positions,
    /** Indexed floor triangles that can receive a decal in the given world rectangle. */
    trianglesIn(minX: number, minY: number, maxX: number, maxY: number, minZ: number): number[] {
      const offsets = new Set<number>();
      for (let i = cell(minX); i <= cell(maxX); i++) {
        for (let j = cell(minY); j <= cell(maxY); j++) {
          for (const offset of cells.get(`${i},${j}`) ?? []) offsets.add(offset);
        }
      }
      const result: number[] = [];
      for (const offset of offsets) {
        const a = indices[offset];
        const b = indices[offset + 1];
        const c = indices[offset + 2];
        const ai = a * 3, bi = b * 3, ci = c * 3;
        const ax = positions[ai], bx = positions[bi], cx = positions[ci];
        const ay = positions[ai + 1], by = positions[bi + 1], cy = positions[ci + 1];
        if (Math.max(ax, bx, cx) < minX || Math.min(ax, bx, cx) > maxX ||
            Math.max(ay, by, cy) < minY || Math.min(ay, by, cy) > maxY ||
            Math.max(positions[ai + 2], positions[bi + 2], positions[ci + 2]) < minZ) continue;
        result.push(a, b, c);
      }
      return result;
    },
  });
}
