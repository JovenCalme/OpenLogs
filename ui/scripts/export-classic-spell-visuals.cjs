// Export selected M2 spell models and their textures from the corresponding Classic CASC.
const fs = require('node:fs');
const path = require('node:path');
const { openClassicClient } = require('./classic-client-casc.cjs');

async function main() {
  const [game, destination, ...files] = process.argv.slice(2);
  if (!destination || !files.length || files.some(id => !/^[1-9]\d*$/.test(id))) {
    throw new Error('Usage: export-classic-spell-visuals.cjs <titan|pandaria> <directory> <model FileDataID>…');
  }
  const { casc, build, tools, listfile } = await openClassicClient(game);
  const catalogue = JSON.parse(fs.readFileSync(`ui/public/game-data/classic-clients/${game}.json`, 'utf8'));
  if (catalogue.build !== build.version || catalogue.source.buildKey !== build.build_key) {
    throw new Error('Spell catalogue and visual source builds differ');
  }
  const root = path.resolve(destination, game);
  const M2Loader = require(path.join(tools, '3D/loaders/M2Loader'));
  const M2Exporter = require(path.join(tools, '3D/exporters/M2Exporter'));
  const BLP = require(path.join(tools, 'casc/blp'));
  const core = require(path.join(tools, 'core'));
  Object.assign(core.view.config, { exportDirectory: root, enableSharedTextures: false, modelsExportApplyPose: false });
  const helper = {
    isCancelled: () => false, setCurrentTaskName() {}, setCurrentTaskMax() {}, setCurrentTaskValue() {}, clearCurrentTask() {},
  };
  for (const file of new Set(files)) {
    const id = Number(file);
    const dir = path.join(root, file);
    const metadata = path.join(dir, 'visual.json');
    if (fs.existsSync(metadata) && JSON.parse(fs.readFileSync(metadata, 'utf8')).build === build.version) continue;
    fs.mkdirSync(dir, { recursive: true });
    try {
      const raw = await casc.getFile(id);
      const model = new M2Loader(raw);
      await model.load();
      fs.writeFileSync(path.join(dir, 'model.m2'), raw.raw);
      const textureIds = model.textures.map(texture => texture.fileDataID || listfile.getByFilename(texture.fileName) || null);
      const vertices = model.vertices.length / 3;
      let mesh = false;
      if (vertices > 0) {
        try {
          const exporter = new M2Exporter(await casc.getFile(id), [], id);
          await exporter.exportAsOBJ(path.join(dir, 'visual.obj'), false, helper, []);
          mesh = true;
        } catch (error) {
          console.error(id, error.message);
        }
      }
      for (const file of new Set(textureIds.filter(value => value !== null))) {
        const output = path.join(root, `texture-${file}.png`);
        if (fs.existsSync(output)) continue;
        try {
          await new BLP(await casc.getFile(file)).toPNG().writeToFile(output);
        } catch (error) {
          console.error(id, file, error.message);
        }
      }
      fs.writeFileSync(metadata, JSON.stringify({
        game, build: build.version, id, name: listfile.getByIDOrUnknown(id, '.m2'), mesh, vertices, textureIds,
        animations: model.animations.map(({ id, duration }) => ({ id, duration })),
      }));
      console.log(game, id, vertices, textureIds.join(','));
    } catch (error) {
      console.error(game, id, error.message);
      process.exitCode = 1;
    }
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
