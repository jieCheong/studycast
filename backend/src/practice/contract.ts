import type { Citation } from "../tutor/contract";
export type Kind = "mcq" | "short" | "trace";
export type Difficulty = "easy" | "medium" | "hard";
export type Question = {
  id: string;
  version: number;
  conceptId: string;
  difficulty: Difficulty;
  kind: Kind;
  prompt: string;
  options?: string[];
};
export type Outcome = {
  correct: boolean;
  answer: string;
  response: string;
  citation: Citation;
  mastery: number;
  due: number;
  method: "exact" | "rubric";
  criteria?: { text: string; met: boolean }[];
};
export type Skill = {
  mastery: number | null;
  due: number | null;
  attempts: number;
  correct: number;
  streak: number;
};
export type Priority = Skill & {
  id: string;
  label: string;
  difficulty: Difficulty;
  blocked: string[];
  reason: string;
};
export type Summary = {
  attempts: number;
  correct: number;
  priorities: Priority[];
  active?: Question;
  canTrace: boolean;
  canChoose: boolean;
};
