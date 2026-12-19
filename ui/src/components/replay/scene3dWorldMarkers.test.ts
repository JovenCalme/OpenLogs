import { describe, expect, it } from 'vitest';
import { aimCamera, fitOrbit, orbitMatrix, projectScene } from './scene3dCamera';
import { sceneWorldMarker } from './scene3dWorldMarkers';

describe('3D world markers', () => {
  it('keeps the column vertical on its terrain sample and the symbol upright through orbit and zoom', () => {
    for (const view of ['top', 'low', 'orbit'] as const) for (const distance of [9, 90, 900]) {
      const camera = { ...aimCamera(fitOrbit(20, 20, 1), view), x: 45, y: -10, z: 3, yaw: 2, distance };
      const matrix = orbitMatrix(camera, 1);
      const [beam, emblem] = sceneWorldMarker(45, -10, 3, [0, .5, 1, 1], 'square', camera, matrix, 800);
      expect(beam).toMatchObject({ x: 45, y: -10, z: 3, scale: 1, additive: true });
      expect(beam.opacity).toBeLessThan(1);
      expect(emblem.z).toBeGreaterThan(beam.z);
      const [nx, ny, nz] = emblem.axis!;
      expect(nx).toBe(0);
      expect(-ny).toBeCloseTo(Math.cos(camera.pitch));
      expect(nz).toBeCloseTo(Math.sin(camera.pitch));
      const center = projectScene(matrix, emblem.x, emblem.y, emblem.z, 800, 800)!;
      const side = projectScene(matrix, emblem.x + emblem.scale * Math.cos(camera.yaw),
        emblem.y + emblem.scale * Math.sin(camera.yaw), emblem.z, 800, 800)!;
      expect(side.y).toBeCloseTo(center.y);
      expect(side.x - center.x).toBeGreaterThan(17.99);
      expect(side.x - center.x).toBeLessThan(48.01);
    }
  });
});
