const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const input = process.argv[2] ?? 'target/zh116-items';
const constants = process.argv[3] ?? 'target/zh117-scaling';
const core = process.argv[4] ?? 'target/zh115-items';
const output = process.argv[5] ?? 'ui/public/hover-data';
const builds = { retail: '12.1.7.71423', forever: '1.60.1.71427' };

const tables = {
  Item: ['ID', 'ClassID', 'SubclassID'],
  ItemSparse: ['ID', 'OverallQualityID', 'ItemLevel', 'InventoryType', 'Flags', 'ItemDelay', 'DmgVariance',
    'StatModifier_bonusStat', 'StatPercentEditor', 'StatPercentageOfSocket', 'SocketType'],
  RandPropPoints: ['ID', 'GoodF', 'SuperiorF', 'EpicF'],
  ItemArmorTotal: ['ID', 'Cloth', 'Leather', 'Mail', 'Plate'],
  ItemArmorQuality: ['ID', 'Qualitymod'],
  ItemArmorShield: ['ID', 'Quality'],
  ArmorLocation: ['ID', 'Clothmodifier', 'Leathermodifier', 'Chainmodifier', 'Platemodifier'],
  ItemDamageOneHand: ['ID', 'Quality'],
  ItemDamageOneHandCaster: ['ID', 'Quality'],
  ItemDamageTwoHand: ['ID', 'Quality'],
  ItemDamageTwoHandCaster: ['ID', 'Quality'],
};

function numericCsv(filename, columns, rows) {
  const csv = columns.join(',') + '\n' + rows.map(row => columns.map(col => {
    const v = row[col];
    assert((Array.isArray(v) ? v : [v]).every(Number.isFinite), col);
    return Array.isArray(v) ? v.join('|') : String(v);
  }).join(',')).join('\n') + '\n';
  fs.writeFileSync(filename, csv);
  const [header, ...body] = fs.readFileSync(filename, 'utf8').trimEnd().split('\n');
  const keys = header.split(',');
  return body.map(line => Object.fromEntries(line.split(',').map((field, i) =>
    [keys[i], field.includes('|') ? field.split('|').map(Number) : Number(field)])));
}

function db2(realm, table, audit) {
  const source = path.join(table === 'Item' ? core : input, realm + '-' + table + '.json');
  const data = JSON.parse(fs.readFileSync(source, 'utf8'));
  assert(data.ok && !data.data.coverage.truncated, source);
  audit[table] = data.data.coverage;
  const csv = path.join(constants, realm + '-' + table + '.csv');
  return numericCsv(csv, tables[table], data.data.rows);
}

function gameTable(realm, name, width) {
  const infile = path.join(constants, realm + '-' + name + '.txt');
  if (!fs.existsSync(infile)) return {};
  const header = ['ilvl', ...Array.from({length: width}, (_, i) => 'value' + i)];
  const lines = fs.readFileSync(infile, 'utf8').trimEnd().split(/\r?\n/).slice(1);
  const rows = lines.filter(l => l.trim()).map(line => {
    const cells = line.split('\t').map(Number);
    assert.equal(cells.length, width + 1);
    return Object.fromEntries(header.map((col, i) => [col, cells[i]]));
  });
  const csv = path.join(constants, realm + '-' + name + '.csv');
  return Object.fromEntries(numericCsv(csv, header, rows).map(({ilvl, ...values}) => [ilvl, Object.values(values)]));
}

function byId(rows, pick) {
  return Object.fromEntries(rows.map(row => [row.ID, pick(row)]));
}

function weaponCurve(inv, sub, caster) {
  // Wands follow the one-hand caster curve. Ranged physical weapons use the two-hand curve.
  if ([15, 25, 26].includes(inv)) {
    if (sub === 19) return 1;
    if (![2, 3, 18].includes(sub)) return -1;
    return caster ? 3 : 2;
  }
  if (inv === 17) return caster ? 3 : 2;
  return [13, 21, 22].includes(inv) ? (caster ? 1 : 0) : -1;
}

fs.mkdirSync(constants, {recursive:true});
for (const [realm, build] of Object.entries(builds)) {
  const audit = {};
  const src = Object.fromEntries(Object.keys(tables).map(table => [table, db2(realm, table, audit)]));
  const coreById = byId(src.Item, r => r);
  const itemFile = path.join('ui/public/game-data', realm === 'forever' ? 'forever/items.json' : 'items.json');
  const names = new Set(JSON.parse(fs.readFileSync(itemFile, 'utf8')).ids);
  const items = {};
  for (const row of src.ItemSparse) {
    const it = coreById[row.ID];
    if (!it || row.InventoryType <= 0 || !names.has(row.ID)) continue;
    const allocations = row.StatModifier_bonusStat.flatMap((stat, i) =>
      stat < 0 || !row.StatPercentEditor[i] ? [] : [[stat, row.StatPercentEditor[i], row.StatPercentageOfSocket[i]]]);
    const weapon = it.ClassID === 2 ? weaponCurve(row.InventoryType, it.SubclassID, Boolean(row.Flags[1] & 0x200)) : -1;
    const armor = it.ClassID === 4 && (it.SubclassID === 6 || (it.SubclassID >= 1 && it.SubclassID <= 4))
      ? it.SubclassID : 0;
    if (allocations.length || armor || row.ItemDelay > 0) {
      items[row.ID] = [row.OverallQualityID, row.ItemLevel, row.InventoryType, armor, weapon,
        it.ClassID === 2 ? row.ItemDelay : 0, row.DmgVariance, allocations, row.SocketType.filter(Boolean).length];
    }
  }
  const table = {
    build,
    items,
    budget: byId(src.RandPropPoints, r => [r.GoodF, r.SuperiorF, r.EpicF]),
    armorTotal: byId(src.ItemArmorTotal, r => [r.Cloth, r.Leather, r.Mail, r.Plate]),
    armorQuality: byId(src.ItemArmorQuality, r => r.Qualitymod),
    shield: byId(src.ItemArmorShield, r => r.Quality),
    armorLocation: byId(src.ArmorLocation, r => [r.Clothmodifier, r.Leathermodifier, r.Chainmodifier, r.Platemodifier]),
    weapon: ['ItemDamageOneHand', 'ItemDamageOneHandCaster', 'ItemDamageTwoHand', 'ItemDamageTwoHandCaster']
      .map(t => byId(src[t], r => r.Quality)),
    ratings: gameTable(realm, 'combatratingsmultbyilvl', 4),
    stamina: gameTable(realm, 'staminamultbyilvl', 4),
    socketCost: gameTable(realm, 'itemsocketcostperlevel', 1),
  };
  const result = path.join(output, 'scaling-' + realm + '.json');
  fs.writeFileSync(result, JSON.stringify(table));
  fs.writeFileSync(path.join(constants, realm + '-audit.json'), JSON.stringify({
    build, items: Object.keys(items).length, db2: audit, gameTables: {
      correctionRows: Object.keys(table.ratings).length,
      staminaRows: Object.keys(table.stamina).length,
      socketRows: Object.keys(table.socketCost).length,
    },
  }, null, 2));
  console.log(realm, Object.keys(items).length, fs.statSync(result).size);
}
