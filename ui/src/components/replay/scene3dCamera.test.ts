import { describe, expect, it } from 'vitest';
import { replayWheelZoom, zoomAt } from './camera';
import { aimCamera, fitOrbit, moveOrbit, orbitCamera, orbitMatrix, projectScene, zoomOrbit } from './scene3dCamera';
import { terrainSampler } from './scene3dTerrain';
import { scenePixelRatio } from './scene3dPresentation';

describe('3D replay coordinates', () => {
  it.each([0, 1, 2])('zooms both cameras in on forward wheel and out on backward wheel (mode %i)', (deltaMode) => {
    const flat = { cx: 0, cy: 0, scale: 5 };
    const orbit = fitOrbit(100, 80, 1);
    const forward = replayWheelZoom({ deltaY: -1, deltaMode }, 800);
    const backward = replayWheelZoom({ deltaY: 1, deltaMode }, 800);
    expect(zoomAt(flat, forward, 400, 400, 800, 800).scale).toBeGreaterThan(flat.scale);
    expect(zoomAt(flat, backward, 400, 400, 800, 800).scale).toBeLessThan(flat.scale);
    expect(zoomOrbit(orbit, forward).distance).toBeLessThan(orbit.distance);
    expect(zoomOrbit(orbit, backward).distance).toBeGreaterThan(orbit.distance);
  });

  it('keeps 4K paused maps and captions sharp within separate budgets', () => {
    const width = 3840;
    const height = 1300;
    expect(scenePixelRatio(width, height, 1, 'still')).toBe(1);
    const liveRatio = scenePixelRatio(width, height, 1, 'live');
    expect(width * height * liveRatio ** 2).toBeCloseTo(2_200_000);
    expect(scenePixelRatio(390, 360, 2, 'label')).toBe(2);
  });

  it('fits a wide arena without pulling back to fit the diagonal height', () => {
    const width = 3840;
    const height = 1300;
    const camera = fitOrbit(140, 100, width / height);
    const matrix = orbitMatrix(camera, width / height);
    expect(camera.distance).toBeLessThan(150);
    for (const x of [-70, 70]) for (const y of [-50, 50]) {
      const p = projectScene(matrix, x, y, 0, width, height);
      expect(p?.x).toBeGreaterThan(0);
      expect(p?.x).toBeLessThan(width);
      expect(p?.y).toBeGreaterThan(0);
      expect(p?.y).toBeLessThan(height);
    }
  });
  it('keeps the selected camera target centred at every viewing angle', () => {
    const target = { ...fitOrbit(15, 10, 1.5), x: 2, y: 3, z: -7 };
    for (const view of ['orbit', 'top', 'low'] as const) {
      const camera = aimCamera(target, view);
      const projection = orbitMatrix(camera, 1.5);
      const point = projectScene(projection, target.x, target.y, target.z, 900, 600);
      expect(point?.x).toBeCloseTo(450);
      expect(point?.y).toBeCloseTo(300);
    }
  });

  it('orbits, pans to reveal adjacent positions and clamps the zoom distance', () => {
    const initial = fitOrbit(20, 20, 1);
    const rotated = orbitCamera(initial, 100, -1000);
    expect(rotated.pitch).toBeGreaterThan(0);
    expect(rotated.yaw).not.toBe(initial.yaw);
    const panned = moveOrbit(initial, 100, 60, 600);
    expect(panned.x).toBeLessThan(0);
    expect(panned.y).toBeGreaterThan(0);
    expect(zoomOrbit(initial, Infinity).distance).toBe(3);
    expect(zoomOrbit(initial, 0.00001).distance).toBe(1200);
  });

  it('interpolates the visible walkway and does not give out-of-bounds coordinates a height', () => {
    const terrain = terrainSampler({
      positions: new Float32Array([0, 0, 0, 8, 0, 8, 0, 8, 0, 0, 0, -10, 8, 0, -10, 0, 8, -10]),
      indices: new Uint16Array([0, 1, 2, 3, 4, 5]),
    });
    expect(terrain(2, 2)).toBeCloseTo(2);
    expect(terrain(8, 8)).toBeUndefined();
  });
});
