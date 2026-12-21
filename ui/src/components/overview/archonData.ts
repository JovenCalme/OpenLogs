import type { LayoutNode, TalentLayout } from '../../gameData';

export interface ReferenceBuild {
  size: number;
  classId: number;
  treeId: number;
  role: string;
  url: string;
  plans: { popularity: string; ranks: Record<string, number | undefined> }[];
}

type Change = [name: string, delta: number, maximum: number];
interface Page {
  url: string;
  trees: [string, [row: number, column: number, name: string, rank: number, maximum: number][]][];
  rows: [[string, string], Change[], Change[]][];
}

function assert(condition: unknown, message = 'Invalid Archon data'): asserts condition {
  if (!condition) throw new Error(message);
}

// Only trusted catalog fields identify the game, content and specialization.
// Page data (including disk cache) is untrusted. Reject the entire page on any mismatch.
export function parseArchonPage(page: unknown, build: ReferenceBuild, layout: TalentLayout): ReferenceBuild {
  const { url, trees, rows } = page as Page;
  assert(url === build.url && Array.isArray(trees) && trees.length === 3);
  assert(Array.isArray(rows) && rows.length >= 1 && rows.length <= 4);
  const spec = new URL(url).pathname.split('/')[3];
  const baseline: Record<string, number> = {};
  const byName = new Map<string, LayoutNode>();
  const points = trees.map(([, picks], index) => {
    // The export has fractional grid offsets. Archon stretches three-column trees to full width.
    const nodes = layout.trees[index].nodes;
    const remaining = new Map(nodes.map(node => [Math.round(node.row) + ',' + Math.round(node.col), node]));
    assert(remaining.size === nodes.length);
    const columns = [...new Set(picks.map(p => p[1]))].sort();
    let sum = 0;
    for (const [row, col, name, rank, max] of picks) {
      assert(Number.isInteger(row) && Number.isInteger(col) && typeof name === 'string' && name.length > 0);
      const key = row + ',' + columns.indexOf(col);
      const node = remaining.get(key);
      assert(node && node.entries.length === 1 && node.entries[0].maxRank === max, url + ' ' + name);
      remaining.delete(key);
      assert(Number.isInteger(rank) && rank >= 0 && rank <= max);
      assert(!byName.has(name), url + ' ' + name);
      byName.set(name, node);
      if (rank) baseline[node.id] = rank;
      sum += rank;
    }
    assert(remaining.size === 0);
    return sum;
  });
  const main = points.indexOf(Math.max(...points));
  assert(layout.trees[main].id === build.treeId);
  assert(trees[main][0].toLowerCase().replaceAll(' ', '-') === (spec === 'guardian' ? 'feral' : spec));
  const plans = rows.map(([[label, popularity], added, removed], index) => {
    assert(index ? label.trim().endsWith('#' + index) : label.startsWith('Recommended') && !added.length && !removed.length, url);
    assert(typeof popularity === 'string');
    assert(/^\d+(\.\d+)?%$/.test(popularity) && Number(popularity.slice(0, -1)) <= 100);
    const ranks = { ...baseline };
    for (const [sign, changes] of [[1, added], [-1, removed]] as const) {
      for (const [name, delta, max] of changes) {
        const node = byName.get(name);
        assert(node && node.entries[0].maxRank === max && Number.isInteger(delta) && delta > 0, url + ' ' + name);
        const value = (ranks[node.id] ?? 0) + sign * delta;
        assert(value >= 0 && value <= max, url + ' ' + name);
        if (value) ranks[node.id] = value;
        else delete ranks[node.id];
      }
    }
    assert(Object.values(ranks).reduce((a, b) => a + b, 0) === 51);
    const totals = layout.trees.map(t => t.nodes.reduce((sum, node) => sum + (ranks[node.id] ?? 0), 0));
    assert(totals.every((value, i) => i === main || value < totals[main]));
    return { popularity, ranks };
  });
  assert(new Set(plans.map(p => JSON.stringify(p.ranks))).size === plans.length);
  return { ...build, plans };
}

export interface ArchonSnapshot {
  schema: number;
  date: string;
  builds: ReferenceBuild[];
}

// A download is atomic. A missing specialization must not silently become "unavailable".
export function validateSnapshot(input: unknown, catalog: ArchonSnapshot, layouts: Record<string, TalentLayout>): ArchonSnapshot {
  const { schema, date, builds } = input as ArchonSnapshot;
  assert(schema === 1 && typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date));
  assert(new Date(date).toISOString().slice(0, 10) === date && date >= catalog.date);
  assert(Array.isArray(builds) && builds.length === catalog.builds.length);
  const byUrl = new Map(builds.map(build => [build.url, build]));
  const checked = catalog.builds.map(base => {
    const build = byUrl.get(base.url);
    assert(build && build.classId === base.classId && build.treeId === base.treeId && build.role === base.role && build.size === base.size);
    assert(Array.isArray(build.plans) && build.plans.length >= 1 && build.plans.length <= 4);
    const trees = layouts[base.classId].trees;
    const nodes = new Map(trees.flatMap(tree => tree.nodes.map(node => [String(node.id), node] as const)));
    const seen = new Set<string>();
    const plans = build.plans.map(({ popularity, ranks }) => {
      assert(typeof popularity === 'string' && /^\d+(\.\d+)?%$/.test(popularity) && Number(popularity.slice(0, -1)) <= 100);
      assert(ranks && typeof ranks === 'object' && !Array.isArray(ranks));
      for (const [id, rank] of Object.entries(ranks)) {
        const node = nodes.get(id);
        assert(node && node.entries.length === 1 && typeof rank === 'number' && Number.isInteger(rank) && rank >= 1 && rank <= node.entries[0].maxRank);
      }
      const totals = trees.map(tree => tree.nodes.reduce((sum, node) => sum + (ranks[node.id] ?? 0), 0));
      assert(totals.reduce((sum, points) => sum + points, 0) === 51);
      const main = trees.findIndex(tree => tree.id === base.treeId);
      assert(main >= 0 && totals.every((points, index) => index === main || points < totals[main]));
      const key = JSON.stringify(ranks);
      assert(!seen.has(key));
      seen.add(key);
      return { popularity, ranks };
    });
    return { ...base, plans };
  });
  return { schema, date, builds: checked };
}
