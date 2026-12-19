import { gpuFrameQueue, rendererName, sceneContext } from './scene3dContext';
import { softwareRenderer } from './scene3dPresentation';
import type { Scene3DPose } from './scene3dMotion';
import type { Scene3DNativeMotion } from './scene3dNativeMotion';
import { DECAL_INDEX_BYTES, decalIndexCache } from './decalIndexCache';

export type Rgba = readonly [number, number, number, number];
export type SceneVector = readonly [number, number, number];
export type SceneGrip = { position: SceneVector; joint: number; direction?: SceneVector };

export type Scene3DMesh = {
  positions: Float32Array;
  indices: Uint16Array | Uint32Array;
  uvs?: Float32Array;
};

export type Scene3DUnit = {
  x: number;
  y: number;
  z: number;
  facing: number;
  scale: number;
  color: Rgba;
  mesh?: string;
  texture?: string;
  pose?: Scene3DPose;
  axis?: SceneVector;
  opacity?: number;
  additive?: boolean;
  emissive?: boolean;
};

export type Scene3DDecal = {
  x: number;
  y: number;
  z: number;
  /** Outer radius, or the length measured forward from the origin for a line. */
  radius: number;
  color: Rgba;
  kind?: 'harmful' | 'beneficial' | 'poison';
  estimated?: boolean;
  shape?:
    | { kind: 'cone'; angle: number; facing: number }
    | { kind: 'line'; width: number; facing: number }
    | { kind: 'annulus'; innerRadius: number };
};

type TerrainDecals = {
  surface: ReturnType<typeof import('./scene3dTerrain').terrainSampler>;
  offset: SceneVector;
  minZ: number;
};

export type Scene3DFrame = {
  /** Column-major WebGL view-projection matrix for X east, Y north, Z up. */
  matrix: Float32Array;
  background: Rgba;
  /** The image's top left is (minX, maxY). */
  floor: { minX: number; maxX: number; minY: number; maxY: number; z?: number; texture?: string };
  grid: boolean;
  units: readonly Scene3DUnit[];
  visuals?: readonly Scene3DUnit[];
  decals: readonly Scene3DDecal[];
  environment?: Scene3DUnit;
  terrainDecals?: TerrainDecals;
};

type Renderer = {
  busy(): boolean;
  name: string;
  draw(frame: Scene3DFrame): boolean;
  setMesh(key: string, mesh: Scene3DMesh): boolean;
  setMotion(key: string, motion: Scene3DNativeMotion): boolean;
  sampleGrip(key: string, grip: SceneGrip, pose: Scene3DPose): { position: SceneVector; axis: SceneVector } | null;
  setTexture(key: string, image: HTMLImageElement | HTMLCanvasElement): boolean;
  dispose(): void;
};

type Program<U extends string> = {
  handle: WebGLProgram;
  uniforms: Record<U, WebGLUniformLocation>;
};

type Geometry = {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  count: number;
  indexType: number;
  vertexCount: number;
  rig?: { palette: WebGLTexture; motion: Scene3DNativeMotion };
};

type UnitBatch = { geometry: Geometry; texture: string | undefined; units: Scene3DUnit[] };

const MAX_UNITS = 2048;
const MAX_DECALS = 512;
const INSTANCE_FLOATS = 16;
const QUAD = new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]);

const HEADER = `#version 300 es
precision highp float;
`;

const FLOOR_VERTEX = HEADER + `
layout(location=0) in vec2 corner;
uniform mat4 viewProjection;
uniform vec4 extent;
uniform float elevation;
out vec2 world;
out vec2 uv;
void main() {
  vec2 fraction = corner * .5 + .5;
  world = mix(extent.xy, extent.zw, fraction);
  uv = vec2(fraction.x, 1. - fraction.y);
  gl_Position = viewProjection * vec4(world, elevation, 1.);
}
`;

const FLOOR_FRAGMENT = HEADER + `
uniform sampler2D art;
uniform bool textured;
uniform bool grid;
in vec2 world;
in vec2 uv;
out vec4 pixel;
float gridLines(float stepSize) {
  vec2 position = world / stepSize;
  vec2 width = max(fwidth(position), vec2(.00001));
  vec2 distance = abs(fract(position + .5) - .5) / width;
  float visibility = 1. - smoothstep(.20, .48, max(width.x, width.y));
  return (1. - smoothstep(.15, 1.1, min(distance.x, distance.y))) * visibility;
}
void main() {
  vec3 ground = vec3(.083, .099, .120);
  if (grid) {
    float checker = mod(floor(world.x / 5.) + floor(world.y / 5.), 2.);
    vec2 width = fwidth(world) / 5.;
    ground += checker * .017 * (1. - smoothstep(.12, .48, max(width.x, width.y)));
  }
  if (textured) {
    vec4 map = texture(art, uv);
    ground = mix(ground, map.rgb * .70, map.a);
  }
  if (grid) {
    float lines = max(.10 * gridLines(5.), .22 * gridLines(20.));
    ground = mix(ground, vec3(.48, .60, .73), lines);
  }
  pixel = vec4(ground, 1.);
}
`;

const MESH_VERTEX = HEADER + `
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 texcoord;
layout(location=3) in vec4 originFacing;
layout(location=4) in float scale;
layout(location=5) in vec4 color;
layout(location=6) in vec4 pose;
layout(location=7) in vec2 fallAndBody;
layout(location=8) in vec4 joints;
layout(location=9) in vec4 weights;
layout(location=10) in float clipFrame;
uniform mat4 viewProjection;
uniform highp sampler2D motionAtlas;
uniform bool nativeMotion;
out vec3 surfaceNormal;
out vec3 worldPosition;
out vec2 uv;
out vec4 tint;
mat2 rotation(float angle) {
  float s = sin(angle);
  float c = cos(angle);
  return mat2(c, s, -s, c);
}
vec4 boneRow(int column, int previous, int following, float fraction) {
  vec4 a = texelFetch(motionAtlas, ivec2(column, previous), 0);
  vec4 b = texelFetch(motionAtlas, ivec2(column, following), 0);
  return mix(a, b, fraction);
}
void main() {
  vec3 model = position;
  vec3 surface = normal;
  float weightTotal = dot(weights, vec4(1.));
  if (nativeMotion && clipFrame >= 0. && weightTotal > 0.) {
    vec4 rows[3];
    rows[0] = rows[1] = rows[2] = vec4(0.);
    int previous = int(clipFrame);
    int following = min(previous + 1, textureSize(motionAtlas, 0).y - 1);
    float fraction = fract(clipFrame);
    for (int slot = 0; slot < 4; slot++) {
      if (weights[slot] <= 0.) continue;
      int column = int(joints[slot]) * 3;
      for (int row = 0; row < 3; row++) rows[row] += weights[slot] * boneRow(column + row, previous, following, fraction);
    }
    vec4 point = vec4(position, 1.);
    model = vec3(dot(rows[0], point), dot(rows[1], point), dot(rows[2], point)) / weightTotal;
    surface = vec3(dot(rows[0].xyz, normal), dot(rows[1].xyz, normal), dot(rows[2].xyz, normal));
  } else if (fallAndBody.y < -.5) {
    vec3 axis = normalize(pose.xyz);
    vec3 reference = abs(axis.z) < .92 ? vec3(0., 0., 1.) : vec3(0., 1., 0.);
    vec3 across = normalize(cross(reference, axis));
    mat3 orientation = mat3(across, cross(axis, across), axis);
    model = orientation * model;
    surface = orientation * surface;
  } else if (fallAndBody.y > .5) {
    float upper = smoothstep(.37, .79, position.z);
    float lower = 1. - smoothstep(.06, .58, position.z);
    float side = clamp(position.y * 14., -1., 1.);
    float aspect = fallAndBody.y < 1.5 ? 1. : .75;
    float limbSwing = pose.x * side;
    model.x += limbSwing * lower * .23 * aspect;
    model.z += abs(limbSwing) * lower * .074;
    model.z += pose.y * smoothstep(.08, .6, position.z);
    // Move the outer body around the core so the action is visible from above.
    float reach = smoothstep(.06, .34, abs(position.y)) * upper;
    model.x += reach * (pose.w * (.20 + side * .27) - limbSwing * .12);
    model.z += reach * (-pose.w * .14);
    float bend = -pose.z * upper - fallAndBody.x * upper * .58;
    model.xz = rotation(bend) * (model.xz - vec2(0., .38)) + vec2(0., .38);
    surface.xz = rotation(bend) * surface.xz;
    float twist = pose.w * upper * .25;
    model.xy = rotation(twist) * model.xy;
    surface.xy = rotation(twist) * surface.xy;
    model.z = max(0., model.z * (1. - .68 * fallAndBody.x));
  }
  mat2 turn = rotation(originFacing.w);
  vec3 world = originFacing.xyz + vec3(turn * model.xy, model.z) * scale;
  worldPosition = world;
  surfaceNormal = vec3(turn * surface.xy, surface.z);
  uv = texcoord;
  tint = color;
  gl_Position = viewProjection * vec4(world, 1.);
}
`;

const MESH_FRAGMENT = HEADER + `
uniform sampler2D art;
uniform bool textured;
uniform bool groundAtlas;
uniform float modelOpacity;
uniform bool emissive;
in vec3 surfaceNormal;
in vec3 worldPosition;
in vec2 uv;
in vec4 tint;
out vec4 pixel;
void main() {
  vec3 normal = normalize(surfaceNormal);
  vec3 light = normalize(vec3(-.46, -.36, .81));
  float diffuse = .52 + .48 * max(dot(normal, light), 0.);
  vec3 material = tint.rgb;
  float alpha = 1.;
  if (textured) {
    vec4 texel = texture(art, uv);
    // Additive creature glows use black as zero light. Lighting or tinting
    // those pixels would expose the entire billboard behind the creature.
    if (emissive) {
      pixel = vec4(texel.rgb, texel.a * modelOpacity);
      return;
    }
    if (texel.a < (modelOpacity < 1. ? .035 : .30)) discard;
    alpha = modelOpacity < 1. ? texel.a : 1.;
    material = mix(texel.rgb, tint.rgb, .10);
    // Baked ground UVs are planar. Shade walls from their native shape so the
    // floor pattern does not stretch vertically on the cutaway room edges.
    if (groundAtlas) {
      vec3 face = cross(dFdx(worldPosition), dFdy(worldPosition));
      float floorFacing = abs(face.z) * inversesqrt(max(dot(face, face), .00000001));
      material = mix(tint.rgb * .72, material, smoothstep(.35, .72, floorFacing));
    }
  }
  pixel = vec4(material * diffuse + vec3(.028, .032, .042), alpha * modelOpacity);
}
`;

const DECAL_VERTEX = HEADER + `
layout(location=0) in vec2 corner;
layout(location=1) in vec4 profile;
layout(location=2) in vec3 terrainPoint;
layout(location=3) in vec4 originRadius;
layout(location=4) in float style;
layout(location=5) in vec4 color;
uniform mat4 viewProjection;
uniform bool terrainProjected;
uniform vec3 terrainOffset;
out vec2 local;
flat out vec4 tint;
flat out vec4 geometry;
flat out float appearance;
void main() {
  float shape = profile.x;
  float radius = originRadius.w;
  float padding = max(.25, radius * .08);
  vec2 lower = vec2(-radius);
  vec2 upper = vec2(radius);
  geometry = vec4(shape, radius, profile.y, 0.);
  if (shape == 1.) {
    float halfAngle = profile.y;
    vec2 ray = vec2(cos(halfAngle), sin(halfAngle));
    geometry.zw = ray;
    upper.y = ray.x < 0. ? radius : radius * ray.y;
    lower = vec2(min(0., radius * ray.x), -upper.y);
  } else if (shape == 2.) {
    lower = vec2(0., -profile.y);
    upper = vec2(radius, profile.y);
  }
  vec2 facing = profile.zw;
  mat2 rotation = mat2(facing, vec2(-facing.y, facing.x));
  vec3 world;
  if (terrainProjected) {
    world = terrainPoint + terrainOffset;
    local = transpose(rotation) * (world.xy - originRadius.xy);
  } else {
    local = mix(lower - padding, upper + padding, corner * .5 + .5);
    world = originRadius.xyz + vec3(rotation * local, .012);
  }
  tint = color;
  appearance = style;
  gl_Position = viewProjection * vec4(world, 1.);
}
`;

const DECAL_FRAGMENT = HEADER + `
in vec2 local;
flat in vec4 tint;
flat in vec4 geometry;
flat in float appearance;
out vec4 pixel;
float boundaryDistance(float lengthFromOrigin) {
  float outer = lengthFromOrigin - geometry.y;
  if (geometry.x == 1.) {
    vec2 folded = vec2(local.x, abs(local.y));
    vec2 ray = geometry.zw;
    vec2 edge = ray * clamp(dot(folded, ray), 0., geometry.y);
    float side = length(folded - edge) * sign(ray.x * folded.y - ray.y * folded.x);
    return max(outer, side);
  }
  if (geometry.x == 2.) {
    vec2 halfSize = vec2(geometry.y * .5, geometry.z);
    vec2 distance = abs(local - vec2(halfSize.x, 0.)) - halfSize;
    return length(max(distance, 0.)) + min(max(distance.x, distance.y), 0.);
  }
  if (geometry.x == 3.) return max(outer, geometry.z - lengthFromOrigin);
  return outer;
}
float boundaryProgress(float lengthFromOrigin) {
  float radius = geometry.y;
  if (geometry.x == 2.) {
    float width = geometry.z * 2.;
    float endDistance = min(abs(local.x), abs(local.x - radius));
    if (endDistance < abs(abs(local.y) - geometry.z)) {
      float along = local.x > radius * .5 ? radius + local.y + geometry.z : radius * 2. + width + geometry.z - local.y;
      return along / (2. * (radius + width));
    }
    float along = local.y < 0. ? local.x : radius * 2. + width - local.x;
    return along / (2. * (radius + width));
  }
  float angle = atan(local.y, local.x);
  if (geometry.x == 1.) {
    vec2 ray = geometry.zw;
    vec2 folded = vec2(local.x, abs(local.y));
    float side = clamp(dot(folded, ray), 0., radius);
    float span = atan(ray.y, ray.x);
    float perimeter = radius * (2. + 2. * span);
    if (abs(angle) > span || length(folded - ray * side) < abs(lengthFromOrigin - radius)) {
      return (angle < 0. ? side : perimeter - side) / perimeter;
    }
    return radius * (1. + angle + span) / perimeter;
  }
  return angle / 6.2831853;
}
void main() {
  float lengthFromOrigin = length(local);
  float distance = boundaryDistance(lengthFromOrigin);
  float pixelWidth = max(length(vec2(dFdx(distance), dFdy(distance))), .0001);
  float distancePx = abs(distance) / pixelWidth;
  float ring = 1. - smoothstep(.55, 1.5, distancePx);
  float outline = 1. - smoothstep(1.2, 2.4, distancePx);
  bool estimated = appearance >= 4.;
  if (estimated) {
    float dash = abs(fract(boundaryProgress(lengthFromOrigin) * 20.) - .5);
    float visible = 1. - smoothstep(.27, .39, dash);
    ring *= visible;
    outline *= visible;
  }
  float inside = 1. - smoothstep(-pixelWidth, 0., distance);
  float kind = mod(appearance, 4.);
  float centerOpacity = kind < .5 ? 0. : kind < 1.5 ? .035 : .085;
  float fill = inside * centerOpacity * (estimated ? .55 : 1.);
  if (kind > 2.5) {
    float edge = smoothstep(.6, 1., lengthFromOrigin / geometry.y);
    fill = inside * (.22 + edge * .16) * (estimated ? .8 : 1.);
  }
  float light = max(fill, ring);
  float shadow = outline * (1. - ring) * .55;
  float alpha = max(light, shadow);
  if (alpha < .003) discard;
  vec3 color = mix(vec3(.035, .045, .059), tint.rgb, light / alpha);
  pixel = vec4(color, alpha * tint.a);
}
`;

function buildProgram<U extends string>(
  gl: WebGL2RenderingContext,
  vertex: string,
  fragment: string,
  uniformNames: readonly U[],
): Program<U> | null {
  const handle = gl.createProgram();
  if (handle === null) return null;
  for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type);
    if (shader === null) {
      gl.deleteProgram(handle);
      return null;
    }
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    const ok = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
    if (ok) gl.attachShader(handle, shader);
    gl.deleteShader(shader);
    if (!ok) {
      gl.deleteProgram(handle);
      return null;
    }
  }
  gl.linkProgram(handle);
  if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
    gl.deleteProgram(handle);
    return null;
  }
  const uniforms = {} as Record<U, WebGLUniformLocation>;
  for (const name of uniformNames) {
    const location = gl.getUniformLocation(handle, name);
    if (location === null) {
      gl.deleteProgram(handle);
      return null;
    }
    uniforms[name] = location;
  }
  return { handle, uniforms };
}

function normalsOf(mesh: Scene3DMesh): Float32Array | null {
  const { indices, positions } = mesh;
  if (positions.length === 0 || positions.length % 3 !== 0 || positions.length > 3_000_000 ||
    indices.length === 0 || indices.length % 3 !== 0 || indices.length > 6_000_000) return null;
  if (mesh.uvs && mesh.uvs.length !== positions.length / 3 * 2) return null;
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;
    if (a >= positions.length || b >= positions.length || c >= positions.length) return null;
    const abX = positions[b] - positions[a];
    const abY = positions[b + 1] - positions[a + 1];
    const abZ = positions[b + 2] - positions[a + 2];
    const acX = positions[c] - positions[a];
    const acY = positions[c + 1] - positions[a + 1];
    const acZ = positions[c + 2] - positions[a + 2];
    const x = abY * acZ - abZ * acY;
    const y = abZ * acX - abX * acZ;
    const z = abX * acY - abY * acX;
    if (!Number.isFinite(x + y + z)) return null;
    normals[a] += x; normals[b] += x; normals[c] += x;
    normals[a + 1] += y; normals[b + 1] += y; normals[c + 1] += y;
    normals[a + 2] += z; normals[b + 2] += z; normals[c + 2] += z;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const magnitude = Math.hypot(normals[i], normals[i + 1], normals[i + 2]);
    if (magnitude > 0) {
      normals[i] /= magnitude;
      normals[i + 1] /= magnitude;
      normals[i + 2] /= magnitude;
    } else {
      normals[i + 2] = 1;
    }
  }
  return normals;
}

function markerMesh(): Scene3DMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const sides = 8;
  const rings = [
    [0, .38], [.14, .52], [.24, .50], [.31, .22], [.92, .16],
    [1.18, .38], [1.41, .32], [1.43, .15], [1.53, .19], [1.83, .18], [1.94, 0],
  ];
  for (const [height, radius] of rings) {
    for (let i = 0; i < sides; i++) {
      const angle = i * 2 * Math.PI / sides;
      positions.push(Math.cos(angle) * radius, Math.sin(angle) * radius, height);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let side = 0; side < sides; side++) {
      const a = ring * sides + side;
      const b = ring * sides + (side + 1) % sides;
      indices.push(a, b, b + sides, a, b + sides, a + sides);
    }
  }
  // A low wedge denotes forward (+X) even when looking down on the marker.
  const tip = positions.length / 3;
  positions.push(.82, 0, .08, .22, .27, .24, .22, -.27, .24, .27, 0, .04);
  indices.push(tip, tip + 1, tip + 2, tip, tip + 3, tip + 1, tip, tip + 2, tip + 3);
  // Like the exported unit meshes, the placeholder must be one unit high.
  const height = rings.at(-1)![0];
  return { positions: Float32Array.from(positions, (value) => value / height), indices: new Uint16Array(indices) };
}

export const TOMBSTONE_MESH = 'player-tombstone';

function tombstoneMesh(): Scene3DMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const slab = (profile: readonly [number, number][], halfDepth: number) => {
    const offset = positions.length / 3;
    const count = profile.length;
    for (const y of [-halfDepth, halfDepth]) {
      for (const [x, z] of profile) positions.push(x, y, z);
    }
    for (let i = 1; i < count - 1; i++) {
      indices.push(offset, offset + i, offset + i + 1);
      indices.push(offset + count, offset + count + i + 1, offset + count + i);
    }
    for (let i = 0; i < count; i++) {
      const a = offset + i;
      const b = offset + (i + 1) % count;
      indices.push(a, a + count, b + count, a, b + count, b);
    }
  };
  slab([[-.46, 0], [.46, 0], [.46, .11], [.38, .19], [-.38, .19], [-.46, .11]], .24);
  slab([[-.32, .16], [.32, .16], [.32, .74], [.26, .90], [.14, .98],
    [0, 1], [-.14, .98], [-.26, .90], [-.32, .74]], .12);
  return { positions: new Float32Array(positions), indices: new Uint16Array(indices) };
}

function clipDepth(matrix: Float32Array, decal: Scene3DDecal): number {
  const { x, y, z } = decal;
  const depth = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
  const w = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
  return w > 0 ? depth / w : 1;
}

/** Mesh copies sharing a material are instanced. Decals retain back-to-front alpha order. */
export function createScene3DRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const context = sceneContext(canvas);
  if (!context) return null;
  const gl = context;
  const name = rendererName(gl);
  const queue = gpuFrameQueue(gl);
  const anisotropy = !softwareRenderer(name) && gl.getExtension('EXT_texture_filter_anisotropic');
  const anisotropyLevel = anisotropy ? Math.min(8, gl.getParameter(anisotropy.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 1;

  const programs: WebGLProgram[] = [];
  const meshes = new Map<string, Geometry>();
  const textures = new Map<string, WebGLTexture>();
  const buffers: WebGLBuffer[] = [];
  const arrays: WebGLVertexArrayObject[] = [];
  let disposed = false;
  function deleteGeometry(geometry: Geometry) {
    gl.deleteVertexArray(geometry.vao);
    for (const buffer of geometry.buffers) gl.deleteBuffer(buffer);
    if (geometry.rig) gl.deleteTexture(geometry.rig.palette);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    queue.dispose();
    for (const geometry of meshes.values()) deleteGeometry(geometry);
    for (const texture of textures.values()) gl.deleteTexture(texture);
    for (const program of programs) gl.deleteProgram(program);
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    for (const array of arrays) gl.deleteVertexArray(array);
    textures.clear();
    meshes.clear();
  }

  function program<U extends string>(vertex: string, fragment: string, names: readonly U[]) {
    const value = buildProgram(gl, vertex, fragment, names);
    if (value) programs.push(value.handle);
    return value;
  }

  const matrixAndArt = ['viewProjection', 'art', 'textured'] as const;
  const floorProgram = program(FLOOR_VERTEX, FLOOR_FRAGMENT, [...matrixAndArt, 'extent', 'elevation', 'grid']);
  const unitProgram = program(MESH_VERTEX, MESH_FRAGMENT, [...matrixAndArt, 'groundAtlas', 'motionAtlas', 'nativeMotion', 'modelOpacity', 'emissive']);
  const decalProgram = program(DECAL_VERTEX, DECAL_FRAGMENT, ['viewProjection', 'terrainProjected', 'terrainOffset']);
  const instanceBuffer = gl.createBuffer();
  const quadBuffer = gl.createBuffer();
  const quadVao = gl.createVertexArray();
  if (instanceBuffer) buffers.push(instanceBuffer);
  if (quadBuffer) buffers.push(quadBuffer);
  if (quadVao) arrays.push(quadVao);
  if (!floorProgram || !unitProgram || !decalProgram || !instanceBuffer || !quadBuffer || !quadVao) {
    dispose();
    return null;
  }

  const instances = new Float32Array(Math.max(MAX_UNITS, MAX_DECALS) * INSTANCE_FLOATS);
  const maximalTextureSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  let decalTerrain: {
    positions: Float32Array;
    vao: WebGLVertexArrayObject;
  } | undefined;
  const decalIndices = decalIndexCache();

  function loadDecalTerrain(positions: Float32Array) {
    if (decalTerrain?.positions === positions) return decalTerrain;
    const vao = gl.createVertexArray();
    const vertices = gl.createBuffer();
    const indices = gl.createBuffer();
    if (vao) arrays.push(vao);
    if (vertices) buffers.push(vertices);
    if (indices) buffers.push(indices);
    if (!vao || !vertices || !indices) return;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, positions, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, DECAL_INDEX_BYTES, gl.DYNAMIC_DRAW);
    decalIndices.clear();
    return decalTerrain = { positions, vao };
  }

  function instanceAttributes(animated = false) {
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    const attributes = [[3, 4, 0], [4, 1, 4], [5, 4, 5]];
    if (animated) attributes.push([6, 4, 9], [7, 2, 13], [10, 1, 15]);
    for (const [index, components, offset] of attributes) {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, components, gl.FLOAT, false, INSTANCE_FLOATS * 4, offset * 4);
      gl.vertexAttribDivisor(index, 1);
    }
  }

  gl.bindVertexArray(quadVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, QUAD, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  instanceAttributes();
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, INSTANCE_FLOATS * 4, 9 * 4);
  gl.vertexAttribDivisor(1, 1);
  gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, instances.byteLength, gl.DYNAMIC_DRAW);
  gl.bindVertexArray(null);

  function setMesh(key: string, mesh: Scene3DMesh) {
    if (disposed || gl.isContextLost()) return false;
    const normals = normalsOf(mesh);
    const vao = normals && gl.createVertexArray();
    if (!normals || !vao) return false;
    const geometry: Geometry = {
      vao, buffers: [],
      count: mesh.indices.length,
      indexType: mesh.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      vertexCount: mesh.positions.length / 3,
    };
    gl.bindVertexArray(vao);
    const attrs = [mesh.positions, normals, mesh.uvs];
    for (let index = 0; index < attrs.length; index++) {
      const attribute = attrs[index];
      if (!attribute) continue;
      const buffer = gl.createBuffer();
      if (!buffer) {
        deleteGeometry(geometry);
        return false;
      }
      geometry.buffers.push(buffer);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, attribute, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, index === 2 ? 2 : 3, gl.FLOAT, false, 0, 0);
    }
    const elements = gl.createBuffer();
    if (!elements) {
      deleteGeometry(geometry);
      return false;
    }
    geometry.buffers.push(elements);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, elements);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
    instanceAttributes(true);
    gl.bindVertexArray(null);
    const previous = meshes.get(key);
    if (previous) deleteGeometry(previous);
    meshes.set(key, geometry);
    return true;
  }

  setMesh('', markerMesh());
  setMesh(TOMBSTONE_MESH, tombstoneMesh());
  const marker = meshes.get('');
  if (!marker) {
    dispose();
    return null;
  }

  function setMotion(key: string, motion: Scene3DNativeMotion) {
    const model = meshes.get(key);
    if (disposed || !model || model.rig || gl.isContextLost() ||
        motion.weights.length !== model.vertexCount * 8 ||
        Math.max(motion.width, motion.height) > maximalTextureSize) return false;
    const buffer = gl.createBuffer();
    const palette = gl.createTexture();
    if (!buffer || !palette) {
      if (buffer) gl.deleteBuffer(buffer);
      if (palette) gl.deleteTexture(palette);
      return false;
    }
    gl.bindTexture(gl.TEXTURE_2D, palette);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, motion.width, motion.height, 0, gl.RGBA, gl.HALF_FLOAT, motion.palette);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindVertexArray(model.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, motion.weights, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(8);
    gl.vertexAttribPointer(8, 4, gl.UNSIGNED_BYTE, false, 8, 0);
    gl.enableVertexAttribArray(9);
    gl.vertexAttribPointer(9, 4, gl.UNSIGNED_BYTE, true, 8, 4);
    gl.bindVertexArray(null);
    model.buffers.push(buffer);
    model.rig = { palette, motion };
    return true;
  }

  function sampleGrip(key: string, grip: SceneGrip, pose: Scene3DPose) {
    const motion = meshes.get(key)?.rig?.motion;
    if (!motion || grip.joint < 0 || grip.joint * 3 >= motion.width) return null;
    const frame = nativeFrame(motion, pose);
    if (frame < 0) return null;
    const from = Math.floor(frame);
    const to = Math.min(motion.height - 1, from + 1);
    const f = frame - from;
    const offset = grip.joint * 12;
    const direction = grip.direction ?? [0, 0, 1];
    const position: [number, number, number] = [0, 0, 0];
    const axis: [number, number, number] = [0, 0, 0];
    for (let row = 0; row < 3; row++) {
      for (let column = 0; column < 4; column++) {
        const slot = offset + row * 4 + column;
        const a = fromHalf(motion.palette[from * motion.width * 4 + slot]);
        const b = fromHalf(motion.palette[to * motion.width * 4 + slot]);
        const value = a + (b - a) * f;
        position[row] += value * (column === 3 ? 1 : grip.position[column]);
        if (column !== 3) axis[row] += value * direction[column];
      }
    }
    return { position, axis };
  }

  function setTexture(key: string, image: HTMLImageElement | HTMLCanvasElement) {
    const width = 'naturalWidth' in image ? image.naturalWidth : image.width;
    const height = 'naturalHeight' in image ? image.naturalHeight : image.height;
    if (disposed || gl.isContextLost() || !width || !height ||
      width > maximalTextureSize || height > maximalTextureSize) return false;
    const texture = gl.createTexture();
    if (!texture) return false;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    try {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (anisotropy && Math.max(width, height) >= 1024) {
        gl.texParameterf(gl.TEXTURE_2D, anisotropy.TEXTURE_MAX_ANISOTROPY_EXT, anisotropyLevel);
      }
      gl.generateMipmap(gl.TEXTURE_2D);
    } catch {
      gl.deleteTexture(texture);
      return false;
    }
    const previous = textures.get(key);
    if (previous) gl.deleteTexture(previous);
    textures.set(key, texture);
    return true;
  }

  function textureFor(uniform: WebGLUniformLocation, key?: string) {
    const texture = key === undefined ? null : textures.get(key) ?? null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.uniform1i(uniform, texture !== null ? 1 : 0);
  }

  function bindProgram(p: Program<typeof matrixAndArt[number]>, matrix: Float32Array) {
    gl.useProgram(p.handle);
    gl.uniformMatrix4fv(p.uniforms.viewProjection, false, matrix);
    gl.uniform1i(p.uniforms.art, 0);
  }

  function drawUnits(p: NonNullable<typeof unitProgram>, batch: UnitBatch, groundAtlas = false) {
    const rig = batch.geometry.rig;
    for (let i = 0; i < batch.units.length; i++) {
      const { x, y, z, facing, scale, color, pose, axis } = batch.units[i];
      const offset = i * INSTANCE_FLOATS;
      instances[offset] = x;
      instances[offset + 1] = y;
      instances[offset + 2] = z;
      instances[offset + 3] = facing;
      instances[offset + 4] = scale;
      instances.set(color, offset + 5);
      if (axis) instances.set([...axis, 0, 0, -1], offset + 9);
      else if (pose) for (let j = 0; j < 6; j++) instances[offset + 9 + j] = pose[j];
      else instances.fill(0, offset + 9, offset + 15);
      instances[offset + 15] = pose && rig ? nativeFrame(rig.motion, pose) : -1;
    }
    gl.bindVertexArray(batch.geometry.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, instances, 0, batch.units.length * INSTANCE_FLOATS);
    gl.uniform1i(p.uniforms.motionAtlas, 1);
    gl.uniform1i(p.uniforms.nativeMotion, rig ? 1 : 0);
    if (rig) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, rig.palette);
      gl.activeTexture(gl.TEXTURE0);
    }
    textureFor(p.uniforms.textured, batch.texture);
    gl.uniform1i(p.uniforms.groundAtlas, groundAtlas ? 1 : 0);
    gl.uniform1i(p.uniforms.emissive, batch.units[0]?.emissive ? 1 : 0);
    gl.uniform1f(p.uniforms.modelOpacity, batch.units[0]?.opacity ?? 1);
    gl.drawElementsInstanced(gl.TRIANGLES, batch.geometry.count, batch.geometry.indexType, 0, batch.units.length);
  }

  function draw(frame: Scene3DFrame) {
    if (disposed || gl.isContextLost() || canvas.width === 0 || canvas.height === 0) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...frame.background);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    gl.activeTexture(gl.TEXTURE0);

    const floor = frame.floor;
    bindProgram(floorProgram!, frame.matrix);
    gl.uniform4f(floorProgram!.uniforms.extent, floor.minX, floor.minY, floor.maxX, floor.maxY);
    gl.uniform1f(floorProgram!.uniforms.elevation, floor.z ?? 0);
    gl.uniform1i(floorProgram!.uniforms.grid, frame.grid ? 1 : 0);
    textureFor(floorProgram!.uniforms.textured, floor.texture);
    gl.bindVertexArray(quadVao);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    const environment = frame.environment;
    const environmentGeometry = environment?.mesh && meshes.get(environment.mesh);
    if (environment && environmentGeometry) {
      bindProgram(unitProgram!, frame.matrix);
      drawUnits(unitProgram!, { geometry: environmentGeometry, texture: environment.texture, units: [environment] }, true);
    }

    if (frame.decals.length > 0) {
      const decals = frame.decals.slice(0, MAX_DECALS)
        .sort((a, b) => clipDepth(frame.matrix, b) - clipDepth(frame.matrix, a));
      const terrain = frame.terrainDecals;
      const receiver = terrain && loadDecalTerrain(terrain.surface.positions);
      gl.useProgram(decalProgram!.handle);
      gl.uniformMatrix4fv(decalProgram!.uniforms.viewProjection, false, frame.matrix);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      if (terrain && receiver) {
        const [east, north, up] = terrain.offset;
        gl.uniform1i(decalProgram!.uniforms.terrainProjected, 1);
        gl.uniform3f(decalProgram!.uniforms.terrainOffset, east, north, up + .04);
        gl.bindVertexArray(receiver.vao);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-1, -1);
      }
      let packed = 0;
      for (const { x, y, z, radius, estimated, kind, color, shape } of decals) {
        if (!Number.isFinite(radius) || radius <= 0) continue;
        let footprint = 0;
        let dimension = 0;
        let facing = 0;
        if (shape?.kind === 'cone') {
          if (!Number.isFinite(shape.angle) || shape.angle <= 0 || shape.angle > Math.PI * 2 || !Number.isFinite(shape.facing)) continue;
          if (shape.angle < Math.PI * 2) {
            footprint = 1;
            dimension = shape.angle * .5;
            facing = shape.facing;
          }
        } else if (shape?.kind === 'line') {
          if (!Number.isFinite(shape.width) || shape.width <= 0 || !Number.isFinite(shape.facing)) continue;
          footprint = 2;
          dimension = shape.width * .5;
          facing = shape.facing;
        } else if (shape?.kind === 'annulus') {
          if (!Number.isFinite(shape.innerRadius) || shape.innerRadius < 0 || shape.innerRadius >= radius) continue;
          if (shape.innerRadius > 0) {
            footprint = 3;
            dimension = shape.innerRadius;
          }
        }
        const style = (kind === 'poison' ? 3 : kind === 'harmful' ? 2 : kind === 'beneficial' ? 1 : 0) + (estimated ? 4 : 0);
        const cos = Math.cos(facing);
        const sin = Math.sin(facing);
        if (terrain && receiver) {
          const [east, north] = terrain.offset;
          const extent = (footprint === 2 ? Math.hypot(radius, dimension) : radius) + Math.max(.25, radius * .08);
          const bounds = [x - east - extent, y - north - extent, x - east + extent, y - north + extent, terrain.minZ];
          const entry = decalIndices.get(terrain.surface, bounds,
            () => terrain.surface.trianglesIn(bounds[0], bounds[1], bounds[2], bounds[3], bounds[4]),
            (offset, indices) => gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, offset, indices));
          // Large footprints bypass the bounded cache without changing their geometry.
          const overflow = entry.overflow;
          if (entry.count) {
            if (overflow) {
              decalIndices.clear();
              gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, overflow, gl.STREAM_DRAW);
            }
            gl.vertexAttrib4f(1, footprint, dimension, cos, sin);
            gl.vertexAttrib4f(3, x, y, z, radius);
            gl.vertexAttrib1f(4, style);
            gl.vertexAttrib4f(5, ...color);
            gl.drawElements(gl.TRIANGLES, entry.count, gl.UNSIGNED_INT, entry.offset);
            if (overflow) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, DECAL_INDEX_BYTES, gl.DYNAMIC_DRAW);
            continue;
          }
        }
        instances.set([x, y, z, radius, style, ...color, footprint, dimension, cos, sin], packed * INSTANCE_FLOATS);
        packed++;
      }
      if (receiver) gl.disable(gl.POLYGON_OFFSET_FILL);
      if (packed > 0) {
        gl.uniform1i(decalProgram!.uniforms.terrainProjected, 0);
        gl.bindVertexArray(quadVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, instanceBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, instances, 0, packed * INSTANCE_FLOATS);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, packed);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    const batches = new Map<Geometry, Map<string | undefined, UnitBatch>>();
    for (const unit of frame.units.slice(0, MAX_UNITS)) {
      const geometry = meshes.get(unit.mesh ?? '') ?? marker!;
      const texture = geometry === marker ? undefined : unit.texture;
      let materials = batches.get(geometry);
      if (!materials) batches.set(geometry, materials = new Map());
      let batch = materials.get(texture);
      if (!batch) materials.set(texture, batch = { geometry, texture, units: [] });
      batch.units.push(unit);
    }
    bindProgram(unitProgram!, frame.matrix);
    for (const materials of batches.values()) {
      for (const batch of materials.values()) drawUnits(unitProgram!, batch);
    }
    if (frame.visuals?.length) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      // Transparent draws are order dependent. Only combine adjacent instances
      // with identical uniforms and blend state, never sort them by material.
      let blend: boolean | undefined;
      let batch: UnitBatch | undefined;
      for (const unit of frame.visuals) {
        const geometry = unit.mesh && meshes.get(unit.mesh);
        if (!geometry) continue;
        const additive = Boolean(unit.additive);
        if (!batch || batch.geometry !== geometry || batch.texture !== unit.texture ||
            blend !== additive || batch.units[0].emissive !== unit.emissive || batch.units[0].opacity !== unit.opacity || batch.units.length === MAX_UNITS) {
          if (batch) drawUnits(unitProgram!, batch);
          if (blend !== additive) {
            blend = additive;
            gl.blendFunc(gl.SRC_ALPHA, blend ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
          }
          batch = { geometry, texture: unit.texture, units: [] };
        }
        batch.units.push(unit);
      }
      if (batch) drawUnits(unitProgram!, batch);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    queue.submitted();
    return true;
  }

  return { name, busy: queue.busy, draw, setMesh, setMotion, sampleGrip, setTexture, dispose };
}

function nativeFrame(motion: Scene3DNativeMotion, pose: Scene3DPose): number {
  const clip = motion.clips[pose[6]];
  if (!clip?.frames) return -1;
  const elapsed = pose[6] <= 2 ? pose[7] % clip.duration : Math.min(pose[7], clip.duration);
  return clip.start + (clip.frames - 1) * elapsed / clip.duration;
}

function fromHalf(bits: number): number {
  const exponent = (bits >>> 10) & 31;
  const fraction = bits & 1023;
  const absolute = exponent === 0 ? fraction * 2 ** -24 : (1 + fraction / 1024) * 2 ** (exponent - 15);
  return bits & 0x8000 ? -absolute : absolute;
}
