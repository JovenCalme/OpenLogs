const fs = require('node:fs');
const path = require('node:path');
const { openClassicClient } = require('./classic-client-casc.cjs');

// Verified ExtendedDisplayInfo → BakeMaterialResourcesID → TextureFileData
// links in the corresponding CASC builds. These models omit variant BLPs.
const bakedBody = {
  '3.80.2.71312': { 20662: 443654 },
  '5.5.4.71317': { 41256: 591251, 48917: 874653, 48918: 874654 },
};

async function main() {
  const [game, buildOverride, ...only] = process.argv.slice(2);
  const { casc, build, tools } = await openClassicClient(game);
  if (buildOverride && buildOverride !== build.version) throw new Error('Unexpected CASC build');
  const data = JSON.parse(fs.readFileSync(`ui/public/game-data/classic-clients/${game}.json`, 'utf8'));
  if (data.build !== build.version) throw new Error('Boss catalogue and CASC builds differ');
  const vehicleFile = 'ui/public/game-data/classic-clients/titan-ulduar-vehicles.json';
  const vehicles = game === 'titan' && fs.existsSync(vehicleFile) ? JSON.parse(fs.readFileSync(vehicleFile, 'utf8')) : null;
  if (vehicles && vehicles.build !== build.version) throw new Error('Vehicle catalogue and CASC builds differ');
  const output = path.resolve('target/classic-raid-models', game, build.version);
  const M2Exporter = require(path.join(tools, '3D/exporters/M2Exporter'));
  const BLP = require(path.join(tools, 'casc/blp'));
  const core = require(path.join(tools, 'core'));
  Object.assign(core.view.config, { exportDirectory: output, enableSharedTextures: false, modelsExportApplyPose: false });
  const helper = {
    isCancelled: () => false, setCurrentTaskName() {}, setCurrentTaskMax() {}, setCurrentTaskValue() {}, clearCurrentTask() {},
  };
  const done = new Set();
  const failures = [];
  const encounters = Object.entries(data.encounters);
  const models = encounters.map(([id, encounter]) => [id, encounter.npcs.filter((npc) => npc.role === 'boss')]);
  if (vehicles) models.push([String(vehicles.encounterId), vehicles.vehicles]);
  for (const [id, npcs] of models) {
    if (only.length && !only.includes(id)) continue;
    for (const boss of npcs) {
      const { modelFileId, displayId, textureFileIds, portraitFileId } = boss;
      if (!modelFileId || !displayId || done.has(displayId)) continue;
      done.add(displayId);
      const dir = path.join(output, String(displayId));
      fs.mkdirSync(dir, { recursive: true });
      const obj = path.join(dir, 'boss.obj');
      const body = bakedBody[build.version]?.[displayId];
      if (!fs.existsSync(obj) || (body && !fs.existsSync(path.join(dir, 'data-1.png')))) {
        try {
          const model = new M2Exporter(await casc.getFile(modelFileId), [...(textureFileIds ?? [])], modelFileId);
          if (body) {
            const bodyPng = new BLP(await casc.getFile(body)).toPNG();
            await model.addURITexture(1, 'data:image/png;base64,' + bodyPng.toBase64());
            fs.writeFileSync(path.join(dir, 'baked-body-id.txt'), String(body));
          }
          await model.exportAsOBJ(obj, false, helper, []);
        } catch (err) {
          failures.push({ id, displayId, modelFileId, error: err.message });
        }
      }
      const portrait = path.join(dir, 'portrait.png');
      if (portraitFileId && !fs.existsSync(portrait)) {
        try {
          const image = new BLP(await casc.getFile(portraitFileId));
          await image.toPNG().writeToFile(portrait);
        } catch (err) {
          failures.push({ id, displayId, portraitFileId, error: err.message });
        }
      }
    }
  }
  fs.writeFileSync(path.join(output, 'extraction-failures.json'), JSON.stringify(failures));
  console.log(`${game} ${build.version}: attempted ${done.size} displays, ${failures.length} extraction errors`);
}
main().catch((err) => { console.error(err); process.exitCode = 1; });
