import type { Citation } from "../tutor/contract";
export type Concept = {
  id: string;
  label: string;
  mastery: number | null;
  citations: Citation[];
};
export type Relation = {
  from: string;
  to: string;
  kind: "prerequisite" | "related";
  citations: Citation[];
};
export type Fragment = { nodes: Concept[]; edges: Relation[] };
export type CourseGraph = Fragment & { pending: number; total: number };
