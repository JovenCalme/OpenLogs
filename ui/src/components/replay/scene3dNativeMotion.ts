import meshKeys from './scene3dNativeKeys.json';
import type { createScene3DRenderer } from './scene3dRenderer';

const nativeMeshes = new Set(meshKeys);
const CLIP_COUNT = 6;
const HEADER_BYTES = 12 + CLIP_COUNT * 8;

export type Scene3DNativeMotion = {
  width: number;
  height: number;
  clips: { start: number; frames: number; duration: number }[];
  weights: Uint8Array;
  palette: Uint16Array;
};

export function decodeSceneNativeMotion(buffer: ArrayBuffer, vertices: number): Scene3DNativeMotion | null {
  if (buffer.byteLength < HEADER_BYTES) return null;
  const header = new DataView(buffer);
  const width = header.getUint16(4, true);
  const height = header.getUint16(6, true);
  if (header.getUint32(0, true) !== 0x314d334f || header.getUint32(8, true) !== vertices ||
      width === 0 || width > 765 || width % 3 !== 0 || height === 0 || height > 4096 ||
      buffer.byteLength !== HEADER_BYTES + vertices * 8 + width * height * 8) return null;

  const clips = [];
  for (let i = 0; i < CLIP_COUNT; i++) {
    const offset = 12 + i * 8;
    const start = header.getUint16(offset, true);
    const frames = header.getUint16(offset + 2, true);
    const duration = header.getUint32(offset + 4, true);
    if (start + frames > height || (frames !== 0 && (!duration || frames === 1))) return null;
    clips.push({ start, frames, duration });
  }
  const weights = new Uint8Array(buffer, HEADER_BYTES, vertices * 8);
  for (let i = 0; i < weights.length; i += 8) {
    for (let slot = 0; slot < 4; slot++) {
      if (weights[i + slot + 4] && weights[i + slot] * 3 >= width) return null;
    }
  }
  const palette = new Uint16Array(buffer, HEADER_BYTES + vertices * 8);
  return { width, height, clips, weights, palette };
}

export async function loadSceneNativeMotion(renderer: NonNullable<ReturnType<typeof createScene3DRenderer>>,
  mesh: string, vertices: number, signal: AbortSignal, invalidate: () => void) {
  if (!nativeMeshes.has(mesh)) return;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}replay3d-motion/${mesh}.o3m.gz`, { signal });
    if (!response.ok || signal.aborted) return;
    let binary = await response.arrayBuffer();
    // Vite decodes gzip through the HTTP Content-Encoding header. The desktop
    // asset handler can instead return the compressed bytes directly.
    const magic = new DataView(binary);
    if (magic.byteLength >= 2 && magic.getUint16(0) === 0x1f8b) {
      if (typeof DecompressionStream !== 'function') return;
      const data = new Blob([binary]).stream().pipeThrough(new DecompressionStream('gzip'));
      binary = await new Response(data).arrayBuffer();
    }
    const motion = decodeSceneNativeMotion(binary, vertices);
    if (!signal.aborted && motion && renderer.setMotion(mesh, motion)) invalidate();
  } catch { /* An asset without a verified rig keeps its procedural pose. */ }
}
