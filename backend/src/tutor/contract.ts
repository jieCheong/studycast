import type { Spec } from "../visual/schema";
export type Citation = {
  chunkId: string;
  sourceId: string;
  uploadId: string;
  version: number;
  filename: string;
  quote: string;
  location?: {
    page?: number;
    slide?: number;
    section?: string;
    startMs?: number;
    endMs?: number;
  };
};
export type Passage = { type: "text"; text: string; citation: Citation };
export type Answer = (
  | { kind: "grounded"; blocks: Passage[]; visual?: Spec }
  | { kind: "abstention"; message: string }
) & {
  guides?: import("./tools").Guide[];
  lesson?: { index: number; chunkId: string; visual: boolean }[];
};
export type Turn = {
  id: string;
  question: string;
  sourceIds: string[];
  answer: Answer;
};
export type Conversation = { id: string; title: string };
export type TutorEvent =
  | {
      type: "stage";
      stage:
        | "Reading course graph"
        | "Checking mastery"
        | "Checking practice"
        | "Ranking reviews"
        | "Preparing narration"
        | "Selecting tools"
        | "Checking evidence"
        | "Searching"
        | "Composing"
        | "Designing simulation"
        | "Validating simulation";
    }
  | { type: "delta"; block: Passage }
  | { type: "done"; turn: Turn }
  | { type: "error"; message: string };
