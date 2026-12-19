// Extract native WDT/ADT/WMO data and terrain/room diffuse materials into a
// scratch directory. The companion baker produces static replay assets.
const fs = require('node:fs');
const path = require('node:path');
const { openClassicClient } = require('./classic-client-casc.cjs');

const PLANS = {
  firelands: {
    game: 'pandaria', mapId: 720, wdtId: 816444, terrain: true,
    tiles: [30, 31, 32, 33].flatMap(x => [29, 30, 31, 32, 33].map(y => [x, y])),
    roomWmos: [512029, 514013, 512391, 530283],
  },
  molten: { game: 'titan', mapId: 409, wdtId: 788659, tiles: [], roomWmos: [108286] },
  'blackwing-lair': {
    game: 'titan', mapId: 469, wdtId: 780178, roomWmos: [108348],
    tiles: [[33, 45], [33, 46], [34, 45], [34, 46]],
  },
  'aq-ruins': {
    game: 'titan', mapId: 509, wdtId: 775637, terrain: true,
    tiles: [26, 27, 28, 29, 30].flatMap(x => [47, 48, 49, 50].map(y => [x, y])),
  },
  'aq-temple': {
    game: 'titan', mapId: 531, wdtId: 775840, roomWmos: [109057],
    tiles: [[26, 47], [27, 47], [28, 46], [28, 47], [29, 47]],
  },
  naxxramas: {
    game: 'titan', mapId: 533, wdtId: 827115, roomWmos: [110251, 110048],
    tiles: [[37, 25], [37, 26], [38, 25], [38, 26], [39, 25], [41, 24], [42, 24]],
  },
  'hyjal-past': {
    game: 'titan', mapId: 534, wdtId: 831824, terrain: true,
    tiles: [34, 35, 36, 37, 38, 39].flatMap(x => [20, 21, 22, 23].map(y => [x, y])),
  },
  magtheridon: { game: 'titan', mapId: 544, wdtId: 833183, tiles: [], roomWmos: [108983] },
  serpentshrine: { game: 'titan', mapId: 548, wdtId: 829900, tiles: [], roomWmos: [112018] },
  'tempest-keep': { game: 'titan', mapId: 550, wdtId: 832484, tiles: [], roomWmos: [112167] },
  'black-temple': {
    game: 'titan', mapId: 564, wdtId: 829630, terrain: true, roomWmos: [108713],
    tiles: [[29, 30], [29, 31], [30, 30], [30, 31], [31, 30], [31, 31]],
  },
  gruul: { game: 'titan', mapId: 565, wdtId: 833180, tiles: [], roomWmos: [112034] },
  'ruby-sanctum': {
    game: 'titan', mapId: 724, wdtId: 821024, terrain: true,
    tiles: [[30, 25], [30, 26], [31, 25], [31, 26]],
  },
  karazhan: {
    game: 'titan',
    mapId: 532,
    wdtId: 834192,
    tiles: [[34, 52]],
    roomWmos: [108559],
  },
  titan: {
    mapId: 603,
    wdtId: 825015,
    // The four December Ulduar pulls cross the meridian and use these four tiles.
    tiles: [[31, 30], [31, 31], [32, 30], [32, 31]],
    terrain: true,
  },
  pandaria: {
    mapId: 1008,
    wdtId: 812395,
    tiles: [[28, 23], [28, 24], [29, 23], [29, 24]],
    roomWmos: [537206],
  },
  scholomance: {
    game: 'pandaria',
    mapId: 1007,
    wdtId: 804980,
    tiles: [[31, 31], [31, 32], [32, 31], [32, 32]],
    roomWmos: [587919],
  },
  sunwell: {
    game: 'titan',
    mapId: 580,
    wdtId: 832953,
    tiles: [[30, 28], [30, 29], [31, 29]],
    terrain: true,
    roomWmos: [112184],
  },
  zulaman: {
    game: 'titan',
    mapId: 568,
    wdtId: 815727,
    tiles: [[29, 31], [29, 32], [30, 31], [30, 32]],
    terrain: true,
    roomWmos: [114468, 114471, 114474, 114478, 114496],
  },
  trial: {
    game: 'titan',
    mapId: 649,
    wdtId: 818173,
    tiles: [[31, 30], [31, 31], [32, 30], [32, 31]],
    roomWmos: [306815, 312789],
  },
  'ulduar-rooms': {
    game: 'titan',
    mapId: 603,
    wdtId: 825015,
    tiles: [[26, 26], [26, 27], [27, 26], [27, 27], [27, 28], [28, 26], [28, 27], [28, 28],
      [30, 27], [30, 28], [31, 27], [31, 28], [31, 29], [32, 27], [32, 28], [32, 29], [33, 27], [33, 28]],
    roomWmos: [112553],
  },
  onyxia: {
    game: 'titan',
    mapId: 249,
    wdtId: 789922,
    tiles: [],
    roomWmos: [109474],
  },
  zulgurub: {
    game: 'titan',
    mapId: 309,
    wdtId: 791432,
    tiles: [[34, 53], [34, 54], [34, 55], [35, 53], [35, 54], [35, 55]],
    terrain: true,
    roomWmos: [108077, 107930, 108091],
  },
  eye: {
    game: 'titan',
    mapId: 616,
    wdtId: 822560,
    tiles: [[29, 30]],
    roomWmos: [248278],
  },
  vault: {
    game: 'titan',
    mapId: 624,
    wdtId: 826589,
    tiles: [[31, 31]],
    roomWmos: [248358],
  },
  obsidian: {
    game: 'titan',
    mapId: 615,
    wdtId: 820448,
    tiles: [[29, 25], [29, 26], [30, 25], [30, 26], [31, 25], [31, 26], [32, 25], [32, 26]],
    terrain: true,
  },
  icecrown: {
    game: 'titan',
    mapId: 631,
    wdtId: 820428,
    tiles: [[25, 23], [27, 31], [35, 30]],
    roomWmos: [306003, 308418, 352763, 352648],
  },
  terrace: {
    game: 'pandaria',
    mapId: 996,
    wdtId: 811511,
    tiles: [[36, 33], [36, 34], [37, 33], [37, 34]],
    terrain: true,
    roomWmos: [577376, 605561],
  },
  fear: {
    game: 'pandaria',
    mapId: 1009,
    wdtId: 811209,
    tiles: [[30, 35], [30, 36], [31, 35], [31, 36]],
    roomWmos: [588964],
    groups: { 588964: Array.from({ length: 30 }, (_, i) => i + 2) },
  },
  thunder: {
    game: 'pandaria',
    mapId: 1098,
    wdtId: 848548,
    tiles: [[20, 21], [21, 21], [22, 20], [22, 21], [23, 20], [23, 21]],
    roomWmos: [659858, 801502],
  },
  siege: {
    game: 'pandaria',
    mapId: 1136,
    wdtId: 847443,
    tiles: [[29, 29], [29, 30], [30, 29], [30, 30], [31, 29], [31, 30],
      [39, 28], [39, 29], [39, 30], [40, 28], [40, 29], [40, 30], [41, 28], [41, 29], [41, 30]],
    terrain: true,
    // UiMapAssignment pins placements 8828976, 8775895 and 8569704.
    roomWmos: [876215, 878976, 841418],
    groups: {
      876215: [0, 1, 2],
      878976: [0, 1, 2, 18, 19, 20],
      841418: [99, 100, 116, 118, 119, 120, 121, 122, 123, 124, 125, 126, 127, 128,
        129, 130, 131, 132, 133, 135, 136, 137, 138, 140, 141, 142],
    },
  },
  'siege-stormwind': {
    game: 'pandaria',
    mapId: 1136,
    wdtId: 847443,
    tiles: [[29, 47], [29, 48], [30, 47], [30, 48]],
    terrain: true,
    roomWmos: [902226],
    groups: { 902226: [11, 14, 26, 28, 39, 45] },
  },
  baradin: {
    game: 'pandaria',
    mapId: 757,
    wdtId: 814917,
    tiles: [[28, 31]],
    roomWmos: [413939],
    groups: { 413939: [1, 2, 3, 4, 5, 13, 15, 16] },
  },
  fourwinds: {
    game: 'pandaria',
    mapId: 754,
    wdtId: 817149,
    tiles: [[29, 31]],
    roomWmos: [418256],
    groups: { 418256: [0, 1, 2, 3, 4] },
  },
  'eternity-eye': {
    game: 'pandaria',
    mapId: 616,
    wdtId: 822560,
    tiles: [[29, 30]],
    roomWmos: [248278],
    groups: { 248278: [0] },
  },
  blackwing: {
    game: 'pandaria',
    mapId: 669,
    wdtId: 813052,
    tiles: [[31, 31]],
    roomWmos: [325135],
  },
  bastion: {
    game: 'pandaria',
    mapId: 671,
    wdtId: 814552,
    tiles: [[32, 32]],
    roomWmos: [355472],
  },
  'dragon-soul-rooms': {
    game: 'pandaria',
    mapId: 967,
    wdtId: 813251,
    tiles: [[6, 6], [35, 35], [37, 35], [36, 35], [54, 6], [57, 57]],
    roomWmos: [520957, 522661, 248278, 534129, 575934, 530248],
    groups: { 520957: [6], 522661: [8], 248278: [0], 534129: [1], 575934: [0, 1, 2, 3, 4], 530248: [0] },
  },
  'dragon-soul-terrain': {
    game: 'pandaria',
    mapId: 967,
    wdtId: 813251,
    tiles: [[36, 35], [36, 36], [8, 53], [8, 54], [9, 53], [9, 54], [10, 53], [10, 54]],
    terrain: true,
  },
};

function geometry(chunk) {
  return {
    position: chunk.position,
    vertices: chunk.vertices,
    flags: chunk.flags,
    holesLowRes: chunk.holesLowRes,
    holesHighRes: chunk.holesHighRes,
  };
}

async function extract(area, directory, client, context) {
  const plan = PLANS[area];
  if (!plan) throw new Error(`Unknown scene plan ${area}`);
  const game = client ?? plan.game ?? area;
  const { casc, tools, listfile, build } = context ?? await openClassicClient(game);
  const WDT = require(path.join(tools, '3D/loaders/WDTLoader'));
  const ADT = require(path.join(tools, '3D/loaders/ADTLoader'));
  const WMO = require(path.join(tools, '3D/loaders/WMOLoader'));
  const BLP = require(path.join(tools, 'casc/blp'));
  const wdt = new WDT(await casc.getFile(plan.wdtId));
  wdt.load();
  const mat = path.join(directory, 'mat');
  fs.mkdirSync(mat, { recursive: true });
  const textureIds = new Set();
  const entries = [];
  const placements = new Map();
  const worldPlacement = wdt.worldModelPlacement;
  if (worldPlacement) {
    const id = worldPlacement.flags & 8 ? worldPlacement.id : listfile.getByFilename(wdt.worldModel);
    if (!id) throw new Error(`Unresolved global WMO for map ${plan.mapId}`);
    placements.set(worldPlacement.uid, {
      ...worldPlacement, id, uniqueId: worldPlacement.uid, wdtOrigin: true,
    });
  }
  for (const [x, y] of plan.tiles) {
    const entry = wdt.entries[x * 64 + y];
    if (!entry?.rootADT) throw new Error(`Missing map tile ${x},${y}`);
    const object = new ADT(await casc.getFile(entry.obj0ADT));
    object.loadObj();
    for (const placement of object.worldModels ?? []) {
      const id = placement.flags & 8 ? placement.mwidEntry : undefined;
      if (id) placements.set(placement.uniqueId, { ...placement, id });
    }
    if (!plan.terrain) continue;
    const root = new ADT(await casc.getFile(entry.rootADT));
    root.loadRoot();
    const texture = new ADT(await casc.getFile(entry.tex0ADT));
    texture.loadTex(wdt);
    const diffuse = texture.diffuseTextureFileDataIDs ?? Object.values(texture.textures).map(name => listfile.getByFilename(name));
    const chunks = root.chunks.map((chunk, i) => {
      if (!chunk?.vertices?.length) return null;
      const info = texture.texChunks[i];
      const layers = (info?.layers ?? []).map((layer, j) => {
        const id = diffuse[layer.textureId];
        if (!id) throw new Error(`Unresolved terrain texture ${layer.textureId} on tile ${x},${y}`);
        textureIds.add(id);
        const alpha = j > 0 ? Buffer.from(info.alphaLayers[j]).toString('base64') : undefined;
        return { id, alpha };
      });
      return { ...geometry(chunk), layers };
    });
    entries.push({ x, y, rootId: entry.rootADT, textureId: entry.tex0ADT, chunks });
    console.log(`${game} tile ${x},${y} ${entry.rootADT}`);
  }
  const meshModels = [];
  for (const id of plan.roomWmos ?? []) {
    const objects = [...placements.values()].filter(placement => placement.id === id);
    if (!objects.length) throw new Error(`Native WMO placement ${id} missing`);
    const model = new WMO(await casc.getFile(id), id, true);
    await model.load();
    const groups = [];
    const needed = plan.groups?.[id] ?? Array.from({ length: model.groupCount }, (_, index) => index);
    for (const index of needed) {
      const g = await model.getGroup(index);
      if (!g.vertices?.length || !g.indices?.length || !g.uvs?.[0]?.length) continue;
      const name = model.groupNames?.[g.nameOfs] ?? model.groupNames?.[model.groupInfo[index]?.nameIndex];
      groups.push({
        index, name, id: model.groupIDs?.[index], groupId: g.groupID, flags: g.flags,
        bbox: [g.boundingBox1, g.boundingBox2],
        v: g.vertices, uv: g.uvs[0], t: g.indices, b: g.renderBatches,
      });
    }
    const usedMaterials = new Set(groups.flatMap(group => group.b.map(
      batch => batch.flags & 2 ? batch.possibleBox2[2] : batch.materialID)));
    for (const index of usedMaterials) {
      const material = model.materials[index];
      if (!material) continue;
      const id = material.shader === 23 ? material.texture2 : material.texture1 || material.texture2;
      if (id && [0, 1, 2].includes(material.blendMode)) textureIds.add(id);
    }
    meshModels.push({ id, placements: objects, m: model.materials, groups });
    console.log(`${area} WMO ${id}: ${groups.length} render groups`);
  }
  const source = {
    version: build.version, product: build.product, buildKey: build.build_key, mapId: plan.mapId, wdtId: plan.wdtId,
    entries, placements: [...placements.values()], models: meshModels,
  };
  fs.writeFileSync(path.join(directory, 'native.json'), JSON.stringify(source));
  const missing = [];
  for (const id of [...textureIds].sort((a, b) => a - b)) {
    const output = path.join(mat, `${id}.png`);
    if (fs.existsSync(output)) continue;
    try {
      const blp = new BLP(await casc.getFile(id));
      await blp.saveToPNG(output);
    } catch (error) {
      missing.push({ id, error: error.message });
    }
  }
  fs.writeFileSync(path.join(directory, 'texture-status.json'), JSON.stringify({ count: textureIds.size, missing }, null, 2));
  if (missing.length) console.warn(`${game} unavailable diffuse textures: ${missing.map(issue => issue.id).join(', ')}`);
}

if (require.main === module) {
  const [area, directory, client] = process.argv.slice(2);
  if (!directory) throw new Error(`Usage: node extract-classic-native-scenes.cjs ${Object.keys(PLANS).join('|')} <scratch directory> [titan|pandaria]`);
  extract(area, directory, client).catch(error => { console.error(error); process.exitCode = 1; });
}

module.exports = { extract };
