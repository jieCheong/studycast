import { z } from "zod";
import type { Answer } from "./contract";

import { readContext } from "../routes/practice";

const tool = z.discriminatedUnion("name", [
  z.strictObject({ name: z.literal("graph") }),
  z.strictObject({ name: z.literal("review") }),
  z.strictObject({ name: z.literal("mastery") }),
  z.strictObject({ name: z.literal("practice") }),
  z.strictObject({ name: z.literal("retrieve") }),
  z.strictObject({ name: z.literal("visualize") }),
  z.strictObject({ name: z.literal("audio") }),
]);
type Call = z.infer<typeof tool>;
export function plan(text: string, visual: boolean) {
  const calls: Call[] = [];
  if (/\b(graph|prerequisites?|concept map)\b/i.test(text))
    calls.push({ name: "graph" });
  if (/\b(mastery|my progress|accuracy|weaknesses)\b/i.test(text))
    calls.push({ name: "mastery" });
  if (/\b(review|revise|study next|weak concepts)\b/i.test(text))
    calls.push({ name: "review" });
  if (/\b(quiz me|practice|assessment|test me)\b/i.test(text))
    calls.push({ name: "practice" });
  calls.push({ name: "retrieve" });
  if (visual) calls.push({ name: "visualize" });
  if (/\b(audio|narrate|read aloud|listen|spoken lesson)\b/i.test(text))
    calls.push({ name: "audio" });
  return calls;
}
export async function execute(
  raw: unknown,
  signal: AbortSignal,
  run: (call: Call) => Promise<void>,
) {
  const calls = z.array(tool).min(1).max(7).parse(raw);
  const names = calls.map((c) => c.name);
  if (new Set(names).size !== names.length || !names.includes("retrieve"))
    throw Error("Invalid tool plan");
  const tools: string[] = [];
  for (const call of calls) {
    signal.throwIfAborted();
    tools.push(call.name);
    await run(call);
    signal.throwIfAborted();
  }
  return tools;
}
export type Guide = {
  name: string;
  text: string;
  target: "graph" | "practice";
};
export async function guide(
  user: string,
  course: string,
  uploads: string[],
  question: string,
  filtered: boolean,
) {
  const { graph, summary } = await readContext(user, course);
  const valid = graph.nodes.filter((n) =>
    n.citations.some((c) => uploads.includes(c.uploadId)),
  );
  const priorities = summary.priorities.filter((p) =>
    valid.some((n) => n.id === p.id),
  );
  const focus =
    priorities.find((p) =>
      question.toLowerCase().includes(p.label.toLowerCase()),
    ) ?? priorities[0];
  const prerequisites = graph.edges
    .filter(
      (e) =>
        e.to === focus?.id &&
        e.kind === "prerequisite" &&
        e.citations.some((c) => uploads.includes(c.uploadId)),
    )
    .map((e) => valid.find((n) => n.id === e.from)?.label)
    .filter(Boolean)
    .slice(0, 3);
  const active = summary.active;
  const practice =
    !filtered && active && valid.some((n) => n.id === active.conceptId)
      ? active.prompt
      : "Start practice to generate a cited exercise.";
  return { focus, prerequisites, practice };
}
export function describe(
  name: Call["name"],
  data: Awaited<ReturnType<typeof guide>>,
): Guide {
  const { focus: f, prerequisites, practice } = data;
  const target = name === "graph" ? "graph" : "practice";
  let text = "Build the course graph from indexed sources first.";
  if (f)
    switch (name) {
      case "practice":
        text = practice;
        break;
      case "graph":
        text =
          f.label +
          " · " +
          (prerequisites.length
            ? "Prerequisites: " + prerequisites.join(", ")
            : "No recorded prerequisites");
        break;
      case "mastery":
        text =
          f.label +
          " · " +
          (f.mastery == null
            ? "Not yet estimated"
            : Math.round(f.mastery * 100) +
              "% estimated mastery · " +
              f.correct +
              "/" +
              f.attempts +
              " correct");
        break;
      case "review":
        text = f.label + " · " + f.reason + " · " + f.difficulty;
        break;
    }
  return { name, text, target };
}
export function segments(answer: Extract<Answer, { kind: "grounded" }>) {
  return answer.blocks.map((b, index) => ({
    index,
    chunkId: b.citation.chunkId,
    visual: index === 0 && !!answer.visual,
  }));
}
