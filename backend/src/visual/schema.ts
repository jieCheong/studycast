import { z } from "zod/v4";
const version = z.literal(1);
const number = z.number().int().min(-99).max(99);
const values = z.array(number).min(1).max(16);
const vertex = z.number().int().min(0).max(9);
export const specSchema = z.discriminatedUnion("kind", [
    z.strictObject({ version, kind: z.enum(["merge", "bubble", "insertion", "quick"]), values }),
    z.strictObject({ version, kind: z.literal("binary"), values, target: number }),
    z.strictObject({ version, kind: z.enum(["bfs", "dfs", "dijkstra"]), size: z.number().int().min(2).max(10), start: vertex, edges: z.array(z.tuple([vertex, vertex, z.number().int().min(1).max(99)])).min(1).max(20) }),
    z.strictObject({ version, kind: z.literal("bst"), values: values.max(10), order: z.enum(["insert", "inorder", "preorder", "postorder"]) }),
    z.strictObject({ version, kind: z.literal("process"), labels: z.array(z.string().trim().min(2).max(48).regex(/^[\p{L}\p{N} ,.'’()–-]+$/u)).min(2).max(8) }),
    z.strictObject({ version, kind: z.literal("plot"), fn: z.enum(["linear", "quadratic", "sine"]), a: number, b: number, c: number, range: z.number().int().min(1).max(20) })
]).superRefine((s, ctx) => {
    const invalid = (message: string) => ctx.addIssue({ code: "custom", message });
    if (s.kind === "plot" && s.fn === "sine" && Math.abs(s.b) * s.range > 30)
        invalid("Reduce the frequency or range.");
    if (s.kind === "binary" && s.values.some((n, i) => i > 0 && n < s.values[i - 1]))
        invalid("Binary search needs sorted values.");
    if (s.kind === "bst" && new Set(s.values).size !== s.values.length)
        invalid("Tree values must be unique.");
    if ("edges" in s) {
        const seen = new Set<string>();
        if (s.start >= s.size)
            invalid("Start node is outside the graph.");
        for (const [a, b] of s.edges) {
            const key = [Math.min(a, b), Math.max(a, b)].join(":");
            if (a === b || a >= s.size || b >= s.size || seen.has(key))
                invalid("Use distinct undirected edges between existing nodes.");
            seen.add(key);
        }
    }
});
export type Spec = z.infer<typeof specSchema>;
export const maxSteps = 512;
export const actionSchema = z.strictObject({ turnId: z.string().uuid(), intent: z.enum(["visualize", "explain", "example"]), step: z.number().int().min(0).max(maxSteps - 1).optional(), input: specSchema.optional() });
export type Action = z.infer<typeof actionSchema>;
