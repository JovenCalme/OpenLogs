import assert from 'node:assert/strict';
import fs from 'node:fs';

const [directory = 'ui/public/hover-data', setupFile] = process.argv.slice(2);
const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const retail = read(`${directory}/bonus-retail.json`);
const forever = read(`${directory}/bonus-forever.json`);

assert.equal(retail.build, '12.1.7.71423');
assert.equal(forever.build, '1.60.1.71427');
assert.deepEqual(retail.bonus[8790].statChoices, [32, 36]);
assert.deepEqual(retail.bonus[40].extraStats, [[63, 3000]]);
assert.deepEqual(retail.bonus[42].extraStats, [[61, 3000]]);
assert.deepEqual(retail.bonus[12854].track, { id: 618, level: 6, max: 6 });
assert.equal(retail.bonus[13440].source, '史诗钥石');
assert.equal(retail.bonus[13751].source, '潮汐制造');
assert.equal(retail.items[271474].requiredLevel, 90);
assert.equal(retail.items[271474].sellPrice, 441289);
assert.equal(retail.items[268249].unique, true);
assert.equal(retail.items[251073].limitCategory, 512);
assert.equal(retail.bonus[8960].limitName, '美化');
assert.equal(retail.bonus[8960].limitCount, 2);
assert.equal(forever.items[25].sellPrice, 7);
assert.ok(Object.values(forever.bonus).some(bonus => bonus.extraStats?.length > 0));

if (setupFile) {
  const setup = read(setupFile);
  const data = setup.game === 'retail' ? retail : forever;
  const missingItems = setup.gear.filter(item => !data.items[item.itemId]).map(item => item.itemId);
  assert.deepEqual(missingItems, []);
  console.log(`${setup.gear.length}/${setup.gear.length} equipped item IDs resolved.`);
}
console.log('Both tooltip datasets passed their DB2 regression checks.');
