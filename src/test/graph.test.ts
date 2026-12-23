import { expect, it } from "vitest";
import { ancestors, arrange } from "@/graph/layout";
import type { Fragment } from "../../backend/src/graph/contract";
const graph: Fragment = {
  nodes: ["A", "B", "C", "D"].map((id) => ({
    label: id,
    id,
    citations: [],
    mastery: null,
  })),
  edges: [
    { from: "A", to: "B", kind: "prerequisite", citations: [] },
    { from: "B", to: "C", kind: "prerequisite", citations: [] },
    { from: "C", to: "D", kind: "related", citations: [] },
  ],
};
it("highlights all upstream requirements without following associations", () => {
  expect([...ancestors("C", graph.edges)]).toEqual(["B", "A"]);
  expect(ancestors("D", graph.edges).size).toBe(0);
});
it.each([true, false])(
  "places prerequisites above dependents with compact=%s",
  (compact) => {
    const { points } = arrange(graph, compact);
    expect(points.get("A").y).toBeLessThan(points.get("B").y);
    expect(points.get("B").y).toBeLessThan(points.get("C").y);
    expect(new Set([...points.values()].map((p) => p.x + "," + p.y)).size).toBe(
      4,
    );
  },
);
