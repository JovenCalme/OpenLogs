import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Bake verified, already roofless replay rooms from the source WMO UVs and materials.
// Geometry input uses the wow.export WMO loader's Y-up vertices and material batches.
const [geometryFile, rootFile, roomFile, sources, output, chrome] = process.argv.slice(2);
assert(geometryFile && rootFile && roomFile && sources && output && chrome,
  'Usage: node bake-replay-wmo-rooms.mjs <groups.json> <root.json> <room-catalogue.json> <textures-directory> <output-directory> <chrome>');
const SIZE = 2048;
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));
const groups = new Map(json(geometryFile).map((group) => [group.group, group]));
const { materials } = json(rootFile);
const { rooms } = json(roomFile);
const images = new Map();
const meshes = new Map();

const jobs = rooms.map((room) => {
  const group = groups.get(room.wmoGroupIndex);
  assert(group, `WMO group missing for ${room.file}`);
  const mesh = json(join(dirname(roomFile), room.file));
  const { min, max } = room.sceneBounds;
  const project = (east, north) => [(east - min[0]) / (max[0] - min[0]), (max[1] - north) / (max[1] - min[1])];
  const uvs = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    uvs.push(...project(mesh.positions[i], mesh.positions[i + 1]).map((value) => +value.toFixed(6)));
  }
  const faces = [];
  for (const { firstFace, numFaces, flags, possibleBox2, materialID } of group.batches) {
    const id = materials[flags & 2 ? possibleBox2[2] : materialID]?.texture1;
    if (!id) continue;
    const faceLimit = Math.min(group.indices.length, firstFace + numFaces);
    for (let i = firstFace; i + 2 < faceLimit; i += 3) {
      const corners = group.indices.slice(i, i + 3).map((vertex) => {
        const [x, y, z] = group.verts.slice(vertex * 3, vertex * 3 + 3);
        const [u, v] = group.uv.slice(vertex * 2, vertex * 2 + 2);
        return [...project(-z, -x), u, v, y];
      });
      const averageHeight = corners.reduce((sum, corner) => sum + corner[4], 0) / 3;
      if (averageHeight < min[2] - 0.8 || averageHeight > max[2] + 0.4 ||
          [0, 1].some((axis) => corners.every((corner) => corner[axis] < 0) || corners.every((corner) => corner[axis] > 1))) continue;
      const determinant = (corners[1][0] - corners[0][0]) * (corners[2][1] - corners[0][1]) -
        (corners[1][1] - corners[0][1]) * (corners[2][0] - corners[0][0]);
      if (Math.abs(determinant) <= 1e-8) continue;
      if (!images.has(id)) images.set(id, readFileSync(join(sources, `${id}.png`)).toString('base64'));
      faces.push([averageHeight, id, ...corners.map((corner) => corner.slice(0, 4))]);
    }
  }
  assert(faces.length >= 20, `No usable source surfaces for ${room.file}`);
  const name = basename(room.file, '.json');
  meshes.set(name, { ...mesh, uvs });
  return { name, faces: faces.sort((a, b) => a[0] - b[0]).map((face) => face.slice(1)) };
});

function bake(size, jobs) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const sources = new Map(Array.from(document.images, (image) => {
    if (!image.naturalWidth) throw Error(`Failed texture ${image.id}`);
    return [Number(image.id), { image, pattern: ctx.createPattern(image, 'repeat') }];
  }));
  return Object.fromEntries(jobs.map(({ name, faces }) => {
    ctx.fillStyle = '#4c473f';
    ctx.fillRect(0, 0, size, size);
    for (const [id, ...face] of faces) {
      const { image, pattern } = sources.get(id);
      const [[x0, y0, u0, v0], [x1, y1, u1, v1], [x2, y2, u2, v2]] = face.map(([x, y, u, v]) =>
        [x * size, y * size, u * image.naturalWidth, v * image.naturalHeight]);
      const du1 = u1 - u0, du2 = u2 - u0, dv1 = v1 - v0, dv2 = v2 - v0;
      const det = du1 * dv2 - du2 * dv1;
      if (Math.abs(det) < 1e-5) continue;
      const a = ((x1 - x0) * dv2 - (x2 - x0) * dv1) / det;
      const b = ((y1 - y0) * dv2 - (y2 - y0) * dv1) / det;
      const c = ((x2 - x0) * du1 - (x1 - x0) * du2) / det;
      const d = ((y2 - y0) * du1 - (y1 - y0) * du2) / det;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.closePath();
      ctx.clip();
      ctx.setTransform(a, b, c, d, x0 - a * u0 - c * v0, y0 - b * u0 - d * v0);
      ctx.fillStyle = pattern;
      const loU = Math.min(u0, u1, u2), loV = Math.min(v0, v1, v2);
      ctx.fillRect(loU, loV, Math.max(u0, u1, u2) - loU, Math.max(v0, v1, v2) - loV);
      ctx.restore();
    }
    return [name, canvas.toDataURL('image/webp', 0.86).split(',')[1]];
  }));
}

const temp = mkdtempSync(join(tmpdir(), 'openlogs-bake-rooms-'));
try {
  const path = join(temp, 'rooms.html');
  const tags = [...images].map(([id, png]) => `<img hidden id="${id}" src="data:image/png;base64,${png}">`).join('');
  writeFileSync(path, `<!doctype html><pre id="result"></pre>${tags}<script>addEventListener('load', () => {try {result.textContent=JSON.stringify((${bake})(${SIZE},${JSON.stringify(jobs)}))} catch(e){result.textContent=e.message}})</script>`);
  const browser = spawnSync(chrome, ['--headless', '--disable-gpu', '--virtual-time-budget=22000',
    `--user-data-dir=${join(temp, 'chrome')}`, '--dump-dom', pathToFileURL(path).href],
  { encoding: 'utf8', maxBuffer: 100 * 1024 * 1024, timeout: 100_000 });
  assert.equal(browser.status, 0, browser.error?.message ?? 'Chrome failed');
  const rendered = browser.stdout.match(/<pre id="result">(\{[^<]*\})<\/pre>/)?.[1];
  assert(rendered, 'No baked room textures returned by Chrome');
  const webps = JSON.parse(rendered);
  mkdirSync(output, { recursive: true });
  for (const [name, mesh] of meshes) {
    const image = Buffer.from(webps[name], 'base64');
    assert.equal(image.toString('ascii', 8, 12), 'WEBP');
    writeFileSync(join(output, `${name}.webp`), image);
    writeFileSync(join(output, `${name}.json`), JSON.stringify(mesh));
  }
  console.log(`${meshes.size} room meshes and ${SIZE}×${SIZE} material atlases`);
} finally {
  const path = resolve(temp);
  if (dirname(path) === resolve(tmpdir()) && basename(path).startsWith('openlogs-bake-rooms-')) {
    rmSync(path, { recursive: true, force: true });
  }
}
