import { type OrbitCamera } from './scene3dCamera';
import type { Rgba, Scene3DMesh, Scene3DUnit, createScene3DRenderer } from './scene3dRenderer';
import { type MarkerSymbol, traceSymbol } from './worldMarkers';

const BEAM = 'world-marker-beam';
const EMBLEM = 'world-marker-emblem';
const HEIGHT = 6;
type Renderer = Pick<NonNullable<ReturnType<typeof createScene3DRenderer>>, 'setMesh' | 'setTexture'>;
const quad = (positions: number[], top: number, bottom: number): Scene3DMesh => ({
  positions: new Float32Array(positions),
  indices: new Uint16Array([0, 1, 2, 2, 3, 0]),
  uvs: new Float32Array([0, bottom, 1, bottom, 1, top, 0, top]),
});

// One texture holds the soft column above the emblem. Keep the shaft vertical
// when orbiting; only the emblem turns to face the camera at every pitch.
function markerTexture(symbol: MarkerSymbol, color: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const glow = ctx.createLinearGradient(0, 0, 64, 0);
  for (const [at, alpha] of [[0, '00'], [.22, '24'], [.44, '96'], [.5, 'ff'], [.56, '96'], [.78, '24'], [1, '00']] as const) {
    glow.addColorStop(at, color + alpha);
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, 1, 64, 62);
  const fade = ctx.createLinearGradient(0, 1, 0, 63);
  fade.addColorStop(0, 'transparent');
  fade.addColorStop(.22, 'rgba(255,255,255,.55)');
  fade.addColorStop(1, 'white');
  ctx.fillStyle = fade;
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillRect(0, 0, 64, 64);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = color;
  ctx.strokeStyle = '#151923';
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  traceSymbol(ctx, symbol, 32, 96, 58);
  ctx.stroke();
  ctx.fill();
  return canvas;
}

export function sceneWorldMarkerAssets(renderer: Renderer) {
  renderer.setMesh(BEAM, quad([-1.25, 0, 0, 1.25, 0, 0, .85, 0, HEIGHT, -.85, 0, HEIGHT], 0, .5));
  renderer.setMesh(EMBLEM, quad([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], .5, 1));
  const stored = new Map<MarkerSymbol, string>();
  return (symbol: MarkerSymbol, color: string) => {
    const key = 'world-marker-' + symbol;
    if (stored.get(symbol) !== color) {
      const art = markerTexture(symbol, color);
      if (!art || !renderer.setTexture(key, art)) return;
      stored.set(symbol, color);
    }
    return key;
  };
}

export function sceneWorldMarker(x: number, y: number, z: number, color: Rgba, texture: string,
  camera: OrbitCamera, matrix: Float32Array, viewportHeight: number): Scene3DUnit[] {
  const base = { x, y, z, color, texture, facing: camera.yaw };
  const top = z + HEIGHT;
  const depth = matrix[3] * x + matrix[7] * y + matrix[11] * top + matrix[15];
  const focalLength = Math.hypot(matrix[1], matrix[5], matrix[9]);
  const yardsPerPixel = 2 * Math.max(0, depth) / (focalLength * Math.max(1, viewportHeight));
  const scale = Math.max(18 * yardsPerPixel, Math.min(2.8, 48 * yardsPerPixel));
  return [
    { ...base, mesh: BEAM, scale: 1, opacity: .88, additive: true },
    { ...base, mesh: EMBLEM, scale, z: top, opacity: .99, axis: [0, -Math.cos(camera.pitch), Math.sin(camera.pitch)] },
  ];
}
