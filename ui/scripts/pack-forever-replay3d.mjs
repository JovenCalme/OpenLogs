import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Repack the extracted model and effect files. See replay3d-assets.json for inputs.
const [source, chrome, destination] = process.argv.slice(2);
assert(source && chrome, 'Usage: node pack-forever-replay3d.mjs <export-directory> <chrome-executable> [output-directory]');
const target = resolve(destination ?? fileURLToPath(new URL('../public/forever-assets/replay3d/', import.meta.url)));
mkdirSync(target, { recursive: true });

function obj(file) {
  const positions = [];
  const uvs = [];
  const triangles = [];
  const materials = new Map();
  let group = '';
  let material = '';
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const [name, ...args] = line.trim().split(/\s+/);
    if (name === 'mtllib') {
      for (const entry of readFileSync(join(dirname(file), args.join(' ')), 'utf8').split(/\r?\n/)) {
        if (entry.startsWith('newmtl ')) material = entry.slice(7);
        if (entry.startsWith('map_Kd ')) materials.set(material, resolve(dirname(file), entry.slice(7)));
      }
      material = '';
    }
    if (name === 'v') positions.push(args.slice(0, 3).map(Number));
    if (name === 'vt') uvs.push(args.slice(0, 2).map(Number));
    if (name === 'g') group = args.join(' ').replace(/\d+$/, '');
    if (name === 'usemtl') material = args.join(' ');
    if (name === 'f') {
      assert.equal(args.length, 3);
      triangles.push({ group, material, corners: args.map((corner) => {
        const [p, uv] = corner.split('/').map(Number);
        assert(positions[p - 1]);
        return { position: positions[p - 1], uv: uvs[uv - 1] };
      }) });
    }
  }
  assert(triangles.length > 0, `${file} has no triangles`);
  return { materials, triangles };
}

function round(value, precision) {
  return Number(value.toFixed(precision));
}

function pack(triangles, coordinate, texture, precision) {
  const mesh = { positions: [], indices: [] };
  if (texture) mesh.uvs = [];
  const unique = new Map();
  for (const triangle of triangles) {
    const face = triangle.corners.map((corner) => {
      const position = coordinate(corner.position).map((v) => round(v, precision));
      const uv = texture?.(triangle, corner).map((v) => round(v, 5));
      const key = uv ? `${position}/${uv}` : String(position);
      if (unique.has(key)) return unique.get(key);
      const index = mesh.positions.length / 3;
      unique.set(key, index);
      mesh.positions.push(...position);
      if (uv) mesh.uvs.push(...uv);
      return index;
    });
    if (new Set(face).size === 3) mesh.indices.push(...face);
  }
  return mesh;
}

function bounds(positions) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  positions.forEach((position, index) => {
    min[index % 3] = Math.min(min[index % 3], position);
    max[index % 3] = Math.max(max[index % 3], position);
  });
  return { min, max };
}

function saveMesh(name, mesh) {
  const contents = JSON.stringify(mesh);
  writeFileSync(join(target, `${name}.json`), contents);
  return { vertices: mesh.positions.length / 3, triangles: mesh.indices.length / 3, bytes: contents.length, bounds: bounds(mesh.positions) };
}

const pngData = (file) => `data:image/png;base64,${readFileSync(file).toString('base64')}`;
const textures = [];
const models = {};
for (const name of ['onyxia', 'drakkisath', 'human', 'wolf', 'skeleton']) {
  const { materials, triangles } = obj(join(source, 'textured', name, `${name}.obj`));
  const used = [...new Set(triangles.map((triangle) => triangle.material))];
  assert(used.every((material) => materials.has(material)), `${name} has a missing texture`);
  const columns = used.length === 1 ? 1 : 2;
  const rows = Math.ceil(used.length / columns);
  const { min, max } = bounds(triangles.flatMap((triangle) => triangle.corners.flatMap((corner) => corner.position)));
  const height = max[1] - min[1];
  assert(height > 0);
  const tile = 256;
  const border = 2;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  const atlasUv = (triangle, { uv: [u, v] }) => {
    const i = used.indexOf(triangle.material);
    return [
      ((i % columns) * tile + border + clamp(u) * (tile - 2 * border)) / (columns * tile),
      (Math.floor(i / columns) * tile + border + clamp(1 - v) * (tile - 2 * border)) / (rows * tile),
    ];
  };
  const mesh = pack(triangles, ([x, y, z]) => [x / height, -z / height, (y - min[1]) / height], atlasUv, 4);
  models[name] = saveMesh(name, mesh);
  textures.push({ name, width: columns * tile, height: rows * tile, columns, tile, border, images: used.map((material) => pngData(materials.get(material))) });
}

const wmoFile = join(source, 'maps/789922/world/wmo/dungeon/kl_onyxiaslair/kl_onyxiaslair_b.obj');
const lair = obj(wmoFile);
// WDT 789922's MODF has zero translation/rotation and identity scale. The OBJ
// exporter maps WMO axes to Y-up. Reverse that mapping and use east/north/up.
const world = ([x, y, z]) => [-z, -x, y];
const floors = lair.triangles.filter((triangle) => /^mat_mm_dragon_floor_/.test(triangle.material));
const floorTop = new Map();
for (const triangle of floors) {
  const max = Math.max(...triangle.corners.map(({ position }) => position[1]));
  floorTop.set(triangle.group, Math.max(floorTop.get(triangle.group) ?? -Infinity, max));
}

// Keep the terrain, lava and walls near the floor. The clipped upper rock shell
// leaves the scene open for overhead replay. Walkable floor remains unmodified.
function cutWall(triangle) {
  if (!/rock|spike|smalllava/.test(triangle.material)) return [];
  const limit = (floorTop.get(triangle.group) ?? -Infinity) + 3;
  const input = triangle.corners;
  const clipped = input.flatMap((end, index) => {
    const start = input[(index + 2) % 3];
    const a = start.position[1] <= limit;
    const b = end.position[1] <= limit;
    const hits = [];
    if (a !== b) {
      const t = (limit - start.position[1]) / (end.position[1] - start.position[1]);
      const lerp = (u, v) => u.map((x, i) => x + (v[i] - x) * t);
      hits.push({ position: lerp(start.position, end.position), uv: lerp(start.uv, end.uv) });
    }
    if (b) hits.push(end);
    return hits;
  });
  return clipped.slice(2).map((corner, i) => ({ ...triangle, corners: [clipped[0], clipped[i + 1], corner] }));
}

const cave = [...floors, ...lair.triangles.flatMap(cutWall)];
const worldBounds = bounds(cave.flatMap((triangle) => triangle.corners.flatMap(({ position }) => world(position))));
const projected = (position) => {
  const [x, y] = world(position);
  return [(x - worldBounds.min[0]) / (worldBounds.max[0] - worldBounds.min[0]), (worldBounds.max[1] - y) / (worldBounds.max[1] - worldBounds.min[1])];
};
models['onyxias-lair'] = saveMesh('onyxias-lair', pack(cave, world, (_triangle, corner) => projected(corner.position), 3));
models['onyxias-lair-floor'] = saveMesh('onyxias-lair-floor', pack(floors, world, null, 3));
const caveMaterials = [...new Set(cave.map((triangle) => triangle.material))];
textures.push({
  name: 'onyxias-lair', width: 2048, height: 2048,
  images: caveMaterials.map((material) => pngData(lair.materials.get(material))),
  // Paint native material pixels into a top-down atlas. The OBJ UVs are tiled
  // in game, so Canvas uses repeating patterns instead of clamping the texture.
  triangles: cave.sort((a, b) => a.corners.reduce((sum, item) => sum + item.position[1], 0) - b.corners.reduce((sum, item) => sum + item.position[1], 0))
    .map(({ material, corners }) => [caveMaterials.indexOf(material), ...corners.map(({ position, uv }) => [...projected(position), uv[0], 1 - uv[1]])]),
});

// Chrome's built-in decoder and encoder avoid adding image pipeline dependencies.
const canvasJobs = `(jobs, sourceImages) => {
  const results = {};
  let offset = 0;
  for (const job of jobs) {
    const { width, height } = job;
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d');
    const images = sourceImages.slice(offset, offset + job.imageCount);
    offset += job.imageCount;
    if (images.some((img) => !img.naturalWidth)) throw new Error('Image loading failed');
    if (job.triangles) {
      ctx.fillStyle = '#412d27'; ctx.fillRect(0, 0, width, height);
      const patterns = images.map((img) => ctx.createPattern(img, 'repeat'));
      for (const [id, v0, v1, v2] of job.triangles) {
        const img = images[id];
        const [[x0,y0,u0,vv0],[x1,y1,u1,vv1],[x2,y2,u2,vv2]] = [v0,v1,v2].map(([x,y,u,v]) => [x*width,y*height,u*img.width,v*img.height]);
        const u10=u1-u0, u20=u2-u0, v10=vv1-vv0, v20=vv2-vv0;
        const det=u10*v20-u20*v10;
        if (Math.abs(det)<1e-5) continue;
        const a=((x1-x0)*v20-(x2-x0)*v10)/det, c=((x2-x0)*u10-(x1-x0)*u20)/det;
        const b=((y1-y0)*v20-(y2-y0)*v10)/det, d=((y2-y0)*u10-(y1-y0)*u20)/det;
        ctx.save(); ctx.beginPath(); ctx.moveTo(x0,y0); ctx.lineTo(x1,y1); ctx.lineTo(x2,y2); ctx.closePath(); ctx.clip();
        ctx.setTransform(a,b,c,d,x0-a*u0-c*vv0,y0-b*u0-d*vv0); ctx.fillStyle=patterns[id];
        const loU=Math.min(u0,u1,u2), loV=Math.min(vv0,vv1,vv2);
        ctx.fillRect(loU,loV,Math.max(u0,u1,u2)-loU,Math.max(vv0,vv1,vv2)-loV); ctx.restore();
      }
    } else {
      const { columns, tile, border } = job;
      images.forEach((img, i) => ctx.drawImage(img, (i % columns) * tile + border,
        Math.floor(i / columns) * tile + border, tile - 2 * border, tile - 2 * border));
    }
    results[job.name] = c.toDataURL('image/webp', 0.88).split(',')[1];
  }
  return results;
}`;

const temporary = mkdtempSync(join(tmpdir(), 'openlogs-replay3d-'));
const html = join(temporary, 'pack.html');
try {
  const tags = textures.flatMap(({ images }) => images.map((src) => `<img hidden src="${src}" />`)).join('');
  const jobs = textures.map(({ images, ...job }) => ({ ...job, imageCount: images.length }));
  writeFileSync(html, `<!doctype html><meta charset="utf-8"><pre id="packed"></pre>${tags}<script>window.addEventListener('load', () => {try {document.querySelector('#packed').textContent=JSON.stringify((${canvasJobs})(${JSON.stringify(jobs)},Array.from(document.images)))}catch(e){document.querySelector('#packed').textContent=e.message}})</script>`);
  const browser = spawnSync(chrome, [
    '--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--hide-scrollbars',
    `--user-data-dir=${join(temporary, 'chrome')}`, '--virtual-time-budget=16000', '--dump-dom', pathToFileURL(html).href,
  ], { encoding: 'utf8', maxBuffer: 96 * 1024 * 1024, timeout: 90_000 });
  assert.equal(browser.status, 0, browser.error?.message ?? 'Chrome texture encoding failed');
  const json = browser.stdout.match(/<pre id="packed">(\{[^<]+\})<\/pre>/)?.[1];
  assert(json, `Chrome did not finish encoding textures (${browser.stdout.match(/<pre id="packed">([^<]*)<\/pre>/)?.[1] ?? 'no result'})`);
  for (const { name, width, height } of textures) {
    const bytes = Buffer.from(JSON.parse(json)[name], 'base64');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    writeFileSync(join(target, `${name}.webp`), bytes);
    models[name].texture = { width, height, bytes: bytes.length };
  }
} finally {
  const tmp = resolve(tmpdir());
  const candidate = resolve(temporary);
  if (dirname(candidate) === tmp && basename(candidate).startsWith('openlogs-replay3d-')) rmSync(candidate, { force: true, recursive: true });
}

for (const effect of ['effect-fire', 'effect-holy']) copyFileSync(join(source, `${effect}.webp`), join(target, `${effect}.webp`));
console.log(JSON.stringify(models, null, 2));
