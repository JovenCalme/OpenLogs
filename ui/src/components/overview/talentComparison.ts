import type { PlayerRef, SetupRow, TalentPick } from '../../api/types';
import type { LayoutNode, TalentLayout } from '../../gameData';
import type { ReferenceBuild } from './archonData';
import foreverBuilds from './foreverBuilds.json';

const FERAL_TREE_ID = 281;
const TALENT_BUDGET = 51;

export interface TalentPlan {
  expected: number[];
  changes: { name: string; actual: number; expected: number }[];
  points: number;
  popularity: string;
  picks: TalentPick[];
}

export interface TalentComparison {
  tree: string;
  actual: number[];
  plans: TalentPlan[];
  closest: number;
}

type Nodes = Map<number, { node: LayoutNode; index: number }>;

function mainTree(points: number[]): number {
  const highest = Math.max(...points);
  return highest > 0 && points.filter((value) => value === highest).length === 1 ? points.indexOf(highest) : -1;
}

function comparePlan(
  plan: { popularity: string; ranks: Record<string, number | undefined> },
  nodes: Nodes,
  logged: Map<number, number>,
  treeCount: number,
): TalentPlan | null {
  const expected = Array<number>(treeCount).fill(0);
  const recommended = new Map<number, number>();
  const picks: TalentPick[] = [];
  for (const [id, rank] of Object.entries(plan.ranks)) {
    const location = nodes.get(Number(id));
    const entry = location?.node.entries[0];
    if (!location || location.node.entries.length !== 1 || !entry || typeof rank !== 'number' || !Number.isInteger(rank) || rank < 1 || rank > entry.maxRank || recommended.has(location.node.id)) return null;
    expected[location.index] += rank;
    recommended.set(location.node.id, rank);
    picks.push({ node: location.node.id, entry: entry.id, rank });
  }
  if (expected.reduce((sum, rank) => sum + rank, 0) !== TALENT_BUDGET) return null;

  const changes: TalentPlan['changes'] = [];
  let missing = 0;
  let extra = 0;
  for (const [id, { node }] of nodes) {
    const actualRank = logged.get(id) ?? 0;
    const expectedRank = recommended.get(id) ?? 0;
    if (actualRank === expectedRank) continue;
    changes.push({ name: node.entries[0].name, actual: actualRank, expected: expectedRank });
    missing += Math.max(0, expectedRank - actualRank);
    extra += Math.max(0, actualRank - expectedRank);
  }
  // One reassigned point can cover one extra rank and one missing rank.
  return { expected, changes, points: Math.max(missing, extra), popularity: plan.popularity, picks };
}

export function compareTalents(
  player: PlayerRef, row: Pick<SetupRow, 'setup'> | undefined, layout: TalentLayout | undefined,
  size = 20, builds: readonly ReferenceBuild[] = foreverBuilds.builds,
): TalentComparison | null {
  const setup = row?.setup;
  if (!layout || setup?.kind !== 'logged' || setup.game !== 'forever' || setup.layoutKey === null || !setup.talents.length) return null;

  const nodes: Nodes = new Map(layout.trees.flatMap((tree, index) => tree.nodes.map((node) => [node.id, { node, index }] as const)));
  const actual = layout.trees.map(() => 0);
  const logged = new Map<number, number>();

  for (const pick of setup.talents) {
    const location = nodes.get(pick.node);
    const entry = location?.node.entries.find((option) => option.id === pick.entry);
    if (!location || !entry || !Number.isInteger(pick.rank) || pick.rank < 1 || pick.rank > entry.maxRank || logged.has(pick.node)) return null;
    actual[location.index] += pick.rank;
    logged.set(pick.node, pick.rank);
  }

  const main = mainTree(actual);
  if (main === -1 || actual.reduce((sum, rank) => sum + rank, 0) > TALENT_BUDGET) return null;
  const tree = layout.trees[main];
  const role = tree.id === FERAL_TREE_ID ? player.role : 'any';
  const build = builds.find((candidate) => candidate.size === size && candidate.classId === setup.layoutKey && candidate.treeId === tree.id && candidate.role === role);
  if (!build?.plans.length) return null;

  const plans: TalentPlan[] = [];
  let closest = 0;
  for (const reference of build.plans) {
    const plan = comparePlan(reference, nodes, logged, actual.length);
    if (!plan) return null;
    if (plans.length === 0 && mainTree(plan.expected) !== main) return null;
    if (plans.length > 0 && plan.points < plans[closest].points) closest = plans.length;
    plans.push(plan);
  }

  return { tree: tree.name, actual, plans, closest };
}
