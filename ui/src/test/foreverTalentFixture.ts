import layouts from '../../public/game-data/forever/talent-layouts.json';
import type { TalentPick } from '../api/types';
import type { LayoutNode, TalentLayout } from '../gameData';

export function layoutFor(classId: number): TalentLayout {
  const raw = layouts.layouts[String(classId) as keyof typeof layouts.layouts];
  return {
    hero: [],
    trees: raw.trees.map((tree) => ({
      ...tree,
      edges: tree.edges.map(([from, to]) => [from, to]),
      nodes: tree.nodes.map((node) => ({
        ...node,
        kind: node.kind as LayoutNode['kind'],
        entries: node.entries.map((entry) => ({ ...entry, icon: layouts.iconNames[entry.icon] ?? null })),
      })),
    })),
  };
}

export function picksFor(layout: TalentLayout, plan: { ranks: Record<string, number | undefined> }): TalentPick[] {
  const entries = new Map(layout.trees.flatMap((tree) => tree.nodes.map((node) => [node.id, node.entries[0].id])));
  return Object.entries(plan.ranks).map(([node, rank]) => ({ node: Number(node), entry: entries.get(Number(node))!, rank: rank! }));
}
