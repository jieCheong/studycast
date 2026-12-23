import { supportedEdges } from "./prerequisite";
import { z } from "zod";
import { validateLine } from "../tutor/answer";
import type { Evidence } from "../tutor/retrieve";
import { sourceHash } from "../lib/sources";
import type { Concept, Relation, Fragment } from "./contract";

const label = z
  .string()
  .trim()
  .min(1)
  .max(56)
  .regex(/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,+#'’()&/-]*$/u);
const support = {
  id: z.number().int().positive(),
  quote: z.string().min(8).max(360),
};
const schema = z.strictObject({
  concepts: z.array(z.strictObject({ name: label, ...support })).max(12),
  relationships: z
    .array(
      z.strictObject({
        from: label,
        to: label,
        kind: z.enum(["related", "prerequisite"]),
        ...support,
      }),
    )
    .max(16),
});
const normalize = (text: string) =>
  text.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
export class GraphLimit extends Error {}
export function validate(
  course: string,
  raw: unknown,
  rows: Evidence[],
): Fragment[] {
  const data = schema.parse(raw);
  const fragments = rows.map<Fragment>(() => ({ nodes: [], edges: [] }));
  const idFor = (name: string) => sourceHash(course + "|" + normalize(name));
  function check(e: { id: number; quote: string }, names: string[]) {
    const block = validateLine(
      JSON.stringify({ text: "Evidence", id: e.id, quote: e.quote }),
      rows,
    );
    if (
      !block ||
      !names.every((n) => normalize(e.quote).includes(normalize(n)))
    )
      throw Error("Unverified evidence");
    return block.citation;
  }
  for (const entry of data.concepts) {
    const citation = check(entry, [entry.name]);
    fragments[entry.id - 1].nodes.push({
      id: idFor(entry.name),
      label: entry.name,
      citations: [citation],
      mastery: null,
    });
  }
  for (const entry of data.relationships) {
    const citation = check(entry, [entry.from, entry.to]);
    const part = fragments[entry.id - 1];
    let from = idFor(entry.from),
      to = idFor(entry.to);
    if (
      from === to ||
      ![from, to].every((id) => part.nodes.some((n) => n.id === id))
    )
      throw Error("Invalid endpoints");
    if (entry.kind === "related" && from > to) [from, to] = [to, from];
    part.edges.push({ from, to, kind: entry.kind, citations: [citation] });
  }
  return fragments.map((part, i) => supportedEdges(part, rows[i].content));
}
export function combine(parts: Fragment[]): Fragment {
  const nodes = new Map<string, Concept>(),
    edges = new Map<string, Relation>();
  function collect<T extends Concept | Relation>(
    map: Map<string, T>,
    id: string,
    entry: T,
  ) {
    const found = map.get(id);
    if (!found) {
      map.set(id, { ...entry, citations: [...entry.citations] });
      return;
    }
    for (const c of entry.citations)
      if (
        !found.citations.some(
          (x) => x.chunkId === c.chunkId && x.quote === c.quote,
        )
      )
        found.citations.push(c);
  }
  for (const part of parts) {
    for (const node of part.nodes) collect(nodes, node.id, node);
    for (const edge of part.edges)
      collect(edges, [edge.from, edge.to, edge.kind].join(":"), edge);
    if (nodes.size > 60 || edges.size > 120) throw new GraphLimit();
  }
  const visiting = new Set<string>(),
    seen = new Set<string>();
  function visit(id: string) {
    if (visiting.has(id)) throw Error("Prerequisite cycle");
    if (seen.has(id)) return;
    visiting.add(id);
    for (const edge of edges.values())
      if (edge.kind === "prerequisite" && edge.from === id) visit(edge.to);
    visiting.delete(id);
    seen.add(id);
  }
  for (const id of nodes.keys()) visit(id);
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}
