const FOV = Math.PI / 4;
const MIN_PITCH = Math.PI / 15;
const MAX_PITCH = Math.PI / 2 - 0.005;
const MAX_DISTANCE = 1200;
const ORBIT_PITCH = Math.PI / 3;

export type Scene3DView = 'orbit' | 'top' | 'low';
export type OrbitCamera = { x: number; y: number; z: number; yaw: number; pitch: number; distance: number };

export function aimCamera(camera: OrbitCamera, view: Scene3DView): OrbitCamera {
  const pitch = view === 'top' ? MAX_PITCH : view === 'low' ? Math.PI / 7 : ORBIT_PITCH;
  return { ...camera, pitch };
}

export function fitOrbit(spanX: number, spanY: number, aspect: number): OrbitCamera {
  const halfWidth = Math.max(10, spanX / 2);
  const halfDepth = Math.max(10, spanY / 2);
  const projected = Math.max(halfWidth / Math.max(0.4, aspect), halfDepth * Math.sin(ORBIT_PITCH));
  const distance = 1.08 * projected / Math.tan(FOV / 2) + halfDepth * Math.cos(ORBIT_PITCH);
  return aimCamera({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, distance: Math.min(MAX_DISTANCE, distance) }, 'orbit');
}

export function orbitCamera(camera: OrbitCamera, dx: number, dy: number): OrbitCamera {
  return { ...camera, yaw: (camera.yaw - dx * 0.008) % (Math.PI * 2), pitch: Math.min(MAX_PITCH, Math.max(MIN_PITCH, camera.pitch + dy * 0.007)) };
}

export function moveOrbit(camera: OrbitCamera, dx: number, dy: number, height: number): OrbitCamera {
  const step = 2 * camera.distance * Math.tan(FOV / 2) / Math.max(1, height);
  const side = dx * step;
  const forward = dy * step / Math.sin(camera.pitch);
  return {
    ...camera,
    x: camera.x - side * Math.cos(camera.yaw) - forward * Math.sin(camera.yaw),
    y: camera.y - side * Math.sin(camera.yaw) + forward * Math.cos(camera.yaw),
  };
}

export function zoomOrbit(camera: OrbitCamera, factor: number): OrbitCamera {
  return { ...camera, distance: Math.min(MAX_DISTANCE, Math.max(3, camera.distance / factor)) };
}

/** Perspective projection in scene yards, column-major for WebGL. */
export function orbitMatrix(camera: OrbitCamera, aspect: number): Float32Array {
  const { yaw, pitch, distance } = camera;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const rise = Math.sin(pitch);
  const run = Math.cos(pitch);
  const right = [cos, sin, 0];
  const up = [-sin * rise, cos * rise, run];
  const back = [sin * run, -cos * run, rise];
  const eye = [camera.x + distance * back[0], camera.y + distance * back[1], camera.z + distance * back[2]];
  const dotEye = (axis: number[]) => -axis.reduce((sum, component, index) => sum + component * eye[index], 0);
  const view = [right[0], up[0], back[0], 0, right[1], up[1], back[1], 0, right[2], up[2], back[2], 0, dotEye(right), dotEye(up), dotEye(back), 1];
  const f = 1 / Math.tan(FOV / 2);
  const near = Math.max(0.1, distance / 1500);
  const far = distance * 4 + 1000;
  const depth = (near + far) / (near - far);
  const shift = 2 * near * far / (near - far);
  const result = new Float32Array(16);
  for (let col = 0; col < 16; col += 4) {
    result[col] = f * view[col] / Math.max(0.1, aspect);
    result[col + 1] = f * view[col + 1];
    result[col + 2] = depth * view[col + 2] + shift * view[col + 3];
    result[col + 3] = -view[col + 2];
  }
  return result;
}

export function projectScene(matrix: Float32Array, x: number, y: number, z: number, w: number, h: number) {
  const depth = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  if (depth <= 0) return null;
  const nx = (matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12]) / depth;
  const ny = (matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13]) / depth;
  return { x: (nx + 1) * w / 2, y: (1 - ny) * h / 2 };
}
