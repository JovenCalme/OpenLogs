import { parseArchonPage } from '../src/components/overview/archonData.ts';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';

// Input: an array of Archon page snapshots, each with url, trees and rows.
// trees: [heading, [[row, column, name, rank, maxRank], ...]] in display order.
// rows: [[label, popularity], added, removed] with [name, delta, maxRank] entries.
// Use the displayed ranks. Wowhead links have rank=1 even for unpicked nodes.
const pages = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const { layouts } = JSON.parse(readFileSync(new URL('../public/game-data/forever/talent-layouts.json', import.meta.url)));
const output = new URL('../src/components/overview/foreverBuilds.json', import.meta.url);
const catalog = JSON.parse(readFileSync(output));
const byUrl = new Map(pages.map(page => [page.url, page]));
assert.equal(byUrl.size, catalog.builds.length);
const builds = catalog.builds.map(build => parseArchonPage(byUrl.get(build.url), build, layouts[build.classId]));
const date = new Date().toISOString().slice(0, 10);
writeFileSync(output, `{\n  "schema": 1,\n  "date": "${date}",\n  "builds": [\n    ${builds.map(b => JSON.stringify(b)).join(',\n    ')}\n  ]\n}\n`);
