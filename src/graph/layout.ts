import type { Fragment, Relation } from "../../backend/src/graph/contract";

export function ancestors(id: string, edges: Relation[]) {
  const found = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop();
    for (const edge of edges)
      if (
        edge.kind === "prerequisite" &&
        edge.to === current &&
        !found.has(edge.from)
      ) {
        found.add(edge.from);
        stack.push(edge.from);
      }
  }
  return found;
}

export function arrange(graph: Fragment, compact: boolean) {
  const levels = new Map<string, number>();
  function depth(id: string): number {
    if (levels.has(id)) return levels.get(id)!;
    levels.set(id, 0);
    const level = Math.max(
      0,
      ...graph.edges
        .filter((e) => e.kind === "prerequisite" && e.to === id)
        .map((e) => 1 + depth(e.from)),
    );
    levels.set(id, level);
    return level;
  }
  const layers: string[][] = [];
  for (const node of graph.nodes) (layers[depth(node.id)] ??= []).push(node.id);
  const columns = compact ? 2 : 4;
  const width = Math.max(
    compact ? 344 : 510,
    Math.min(columns, Math.max(...layers.map((l) => l.length))) * 172,
  );
  const points = new Map<string, { x: number; y: number }>();
  let y = 55;
  for (const layer of layers) {
    for (let i = 0; i < layer.length; i += columns) {
      const group = layer.slice(i, i + columns);
      group.forEach((id, j) =>
        points.set(id, {
          x: width / 2 + ((j - (group.length - 1) / 2) * width) / group.length,
          y,
        }),
      );
      y += 100;
    }
  }
  return { points, width, height: y - 44 };
}
