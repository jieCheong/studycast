import type { Fragment } from "./contract";
function normal(s: string) {
  return s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
}
// Direction is derived from a complete explicit relation, never mention order alone.
export function required(from: string, to: string, quote: string) {
  const a = normal(from),
    b = normal(to);
  const statements = normal(quote)
    .split(/[.!?;]\s+|[.!?;]$/)
    .map((x) => x.trim())
    .filter(Boolean);
  const forward = (x: string, y: string) =>
    [
      x + " is required for " + y,
      x + " is a prerequisite for " + y,
      x + " is a prerequisite to " + y,
      y + " requires " + x,
      y + " depends on " + x,
      "learn " + x + " before " + y,
      "learn " + x + " before studying " + y,
      "study " + x + " before " + y,
      x + " must be learned before " + y,
      x + " must be understood before " + y,
      "before studying " + y + ", learn " + x,
    ].some((s) => statements.includes(s));
  return (
    forward(a, b) &&
    !forward(b, a) &&
    !statements.some(
      (s) =>
        s.includes(a) &&
        s.includes(b) &&
        /\b(no|not|never|optional|incorrect|false)\b/.test(s),
    )
  );
}
export function supportedEdges(part: Fragment, source: string): Fragment {
  const names = new Map(part.nodes.map((n) => [n.id, n.label]));
  return {
    ...part,
    edges: part.edges.flatMap((edge) => {
      if (edge.kind !== "prerequisite") return [edge];
      const from = names.get(edge.from),
        to = names.get(edge.to);
      if (!from || !to) return [];
      const citations = edge.citations.filter(
        (c) => required(from, to, c.quote) && required(from, to, source),
      );
      return citations.length ? [{ ...edge, citations }] : [];
    }),
  };
}
