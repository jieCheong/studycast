import { grounded } from "../tutor/visual";
import { expect, it } from "vitest";
import { run } from "../visual/engine";
import { specSchema } from "../visual/schema";
it("merges unequal halves without losing duplicates or changing input", () => {
    const spec = { version: 1, kind: "merge", values: [5, -2, 5, 0, 3] } as const;
    const frames = run(specSchema.parse(spec));
    expect(frames[frames.length - 1].values).toEqual([-2, 0, 3, 5, 5]);
    expect(frames).toEqual(run(specSchema.parse(spec)));
    expect(frames[0].values).toEqual(spec.values);
    expect(frames.some(f => f.comparisons > 0)).toBe(true);
});
it("rejects model transitions, code, unknown versions and unbounded arrays", () => {
    const base = { version: 1, kind: "merge", values: [1] };
    for (const patch of [{ steps: [] }, { code: "alert(1)" }, { version: 2 }, { kind: "other" }, { values: [] }, { values: Array(1000).fill(1) }])
        expect(specSchema.safeParse({ ...base, ...patch }).success).toBe(false);
});
function last(input: unknown) {
    const frames = run(specSchema.parse({ version: 1, ...input as object }));
    expect(frames.length).toBeLessThanOrEqual(512);
    return frames[frames.length - 1];
}
it.each(["merge", "quick", "bubble", "insertion"])("sorts signed, equal and reverse values with %s", kind => {
    for (const values of [[0], [3, 3, 3], [-9, 3, 0, -9, 2], Array.from({ length: 16 }, (_, i) => 16 - i)])
        expect(last({ kind, values }).values).toEqual([...values].sort((a, b) => a - b));
});
it("finds a target, reports missing, and rejects unsorted inputs", () => {
    const query = { kind: "binary", values: [-2, 1, 6, 7] };
    expect(last({ ...query, target: 6 }).result).toBe(2);
    expect(last({ ...query, target: 9 }).result).toBe(-1);
    expect(() => last({ ...query, target: 1, values: [2, 1] })).toThrow();
});
const graph = { size: 5, start: 0, edges: [[0, 1, 6], [0, 2, 1], [2, 1, 2], [1, 3, 1]] };
it("traverses cyclic graphs once and leaves unreachable distances unset", () => {
    expect(last({ ...graph, kind: "bfs" }).sequence).toEqual([0, 1, 2, 3]);
    expect(last({ ...graph, kind: "dfs" }).sequence).toEqual([0, 1, 2, 3]);
    expect(last({ ...graph, edges: [[0, 1, 1], [0, 2, 1], [1, 3, 1]], kind: "dfs" }).sequence).toEqual([0, 1, 3, 2]);
    expect(last({ ...graph, kind: "dijkstra" }).distances).toEqual([0, 3, 1, 4, null]);
});
it("rejects invalid graph edges and sizes", () => {
    for (const patch of [{ size: 11 }, { edges: [[1, 1, 2]] }, { edges: [[1, 7, 2]] }, { edges: [[1, 2, -1]] }, { edges: [[1, 2, 1], [2, 1, 2]] }])
        expect(() => last({ ...graph, kind: "bfs", ...patch })).toThrow();
});
it("builds and traverses a binary search tree", () => {
    const tree = { kind: "bst", values: [4, 2, 1, 3, 6] };
    expect(last({ ...tree, order: "inorder" }).sequence).toEqual([1, 2, 3, 4, 6]);
    expect(last({ ...tree, order: "preorder" }).sequence).toEqual([4, 2, 1, 3, 6]);
    expect(last({ ...tree, order: "postorder" }).sequence).toEqual([1, 3, 2, 6, 4]);
    expect(last({ ...tree, order: "insert" }).links).toHaveLength(4);
    expect(() => last({ ...tree, order: "insert", values: [1, 1] })).toThrow();
});
it("plots bounded functions and advances through process labels", () => {
    const plot = { kind: "plot", fn: "quadratic", a: 1, b: 2, c: 1, range: 2 };
    expect(last(plot).values.slice(-1)).toEqual([9]);
    expect(() => last({ ...plot, fn: "eval" })).toThrow();
    expect(() => last({ ...plot, range: 100 })).toThrow();
    expect(last({ kind: "process", labels: ["Start", "Finish"] }).sequence).toEqual([0, 1]);
});
it("requires ordered verbatim process labels and matching plot evidence", () => {
    const process = { version: 1, kind: "process", labels: ["Heat", "Cool"] } as const;
    const spec = specSchema.parse(process);
    expect(grounded(spec, "Heat and then Cool", "Draw this process")).toBe(true);
    expect(grounded(spec, "Cool and then Heat", "Draw this process")).toBe(false);
    expect(grounded({ version: 1, kind: "plot", fn: "sine", a: 1, b: 1, c: 0, range: 4 }, "A quadratic curve", "Plot sine")).toBe(false);
});
