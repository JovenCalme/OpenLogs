/** Pack audited combat-log observations without including player names, GUIDs or events. */
import { readFile, writeFile } from 'node:fs/promises';

const files = process.argv.slice(2);
if (!files.length) throw new Error('Usage: node scripts/pack-encounter-spell-reference.mjs <observations.json> [...]');

const games = { retail: { encounters: {}, spells: {} }, forever: { encounters: {}, spells: {} } };
const roles = ['boss', 'summon', 'encounterNpc', 'environment'];
const positiveId = (id) => Number.isSafeInteger(id) && id > 0;
const localized = (current, candidate) => !current || /\p{Script=Han}/u.test(candidate) ? candidate : current;

for (const file of files) {
  const observation = JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
  for (const [game, data] of Object.entries(observation)) {
    if (!Object.hasOwn(games, game)) throw new Error(`Unknown game ${game} in ${file}`);
    const reference = games[game];
    for (const [encounterId, row] of Object.entries(data.encounters)) {
      if (!positiveId(Number(encounterId))) throw new Error(`Invalid encounter ID ${encounterId} in ${file}`);
      const encounter = reference.encounters[encounterId] ??= { name: row.name, sources: [] };
      encounter.name = localized(encounter.name, row.name);
      for (const source of row.sources) {
        const validId = source.kind === 'environment' ? source.npcId === 0 : positiveId(source.npcId);
        if (!validId || !roles.includes(source.kind)) throw new Error(`Invalid source in encounter ${encounterId} of ${file}`);
        let npc = encounter.sources.find(({ npcId }) => npcId === source.npcId);
        if (!npc) {
          npc = { npcId: source.npcId, name: source.name, kind: source.kind, difficulties: {} };
          encounter.sources.push(npc);
        } else {
          npc.name = localized(npc.name, source.name);
          if (roles.indexOf(source.kind) < roles.indexOf(npc.kind)) npc.kind = source.kind;
        }
        for (const spell of source.spells) {
          if (!positiveId(spell.id) || !spell.difficulties.length) throw new Error(`Invalid spell in encounter ${encounterId} of ${file}`);
          reference.spells[spell.id] = localized(reference.spells[spell.id], spell.name);
          for (const difficulty of spell.difficulties) {
            if (!Number.isSafeInteger(difficulty) || difficulty < 0) throw new Error(`Invalid difficulty in encounter ${encounterId} of ${file}`);
            (npc.difficulties[difficulty] ??= []).push(spell.id);
          }
        }
      }
    }
  }
}

for (const [game, reference] of Object.entries(games)) {
  for (const encounter of Object.values(reference.encounters)) {
    encounter.sources.sort((a, b) => roles.indexOf(a.kind) - roles.indexOf(b.kind) || a.npcId - b.npcId);
    for (const npc of encounter.sources) {
      for (const [difficulty, spells] of Object.entries(npc.difficulties)) {
        npc.difficulties[difficulty] = [...new Set(spells)].sort((a, b) => a - b);
      }
    }
  }
  console.log(`${game}: ${Object.keys(reference.encounters).length} encounters, ${Object.keys(reference.spells).length} spells`);
}
await writeFile(new URL('../src/encounterSpellReference.json', import.meta.url), JSON.stringify(games) + '\n');
