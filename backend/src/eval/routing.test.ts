import held from "./held-out.json";
import { it, expect, vi } from "vitest";
import tasks from "./tasks.json";
import { choose, parsePlan } from "../tutor/select";
import { plan } from "../tutor/tools";
import { wantsVisual } from "../tutor/visual";
import { openai } from "../lib/openai";
const create = vi.mocked(openai.chat.completions.create);
const signal = new AbortController().signal;
function mock(names: string[]) {
  create.mockResolvedValueOnce({
    choices: [
      {
        finish_reason: "stop",
        message: { content: JSON.stringify({ tools: names }) },
      },
    ],
  } as never);
}
it("compares deterministic routing and simulated tool responses on labeled tasks", async () => {
  let rules = 0,
    replay = 0;
  // Hand-authored replay for parser and scorer coverage only.
  const recorded = [
    "retrieve",
    "mastery retrieve",
    "practice retrieve",
    "retrieve audio",
    "retrieve visualize",
    "review retrieve",
    "graph review retrieve",
    "retrieve visualize audio",
    "mastery retrieve",
    "retrieve audio",
    "practice retrieve",
    "retrieve",
  ];
  for (const [i, row] of tasks.routing.entries()) {
    const q = String(row[0]),
      want = JSON.stringify(row[1]);
    const direct = plan(q, wantsVisual(q));
    mock(recorded[i].split(" "));
    const result = await choose(q, direct, signal);
    if (JSON.stringify(direct.map((t) => t.name)) === want) rules++;
    if (JSON.stringify(result.calls.map((t) => t.name)) === want) replay++;
  }
  console.log("OFFLINE routing", {
    rules,
    replay,
    total: tasks.routing.length,
  });
  expect(replay).toBe(11);
  expect(rules).toBeGreaterThanOrEqual(8);
});
it("rejects model arguments, duplicates, ungrounded and misordered plans", () => {
  for (const tools of [
    ["review"],
    ["retrieve", "retrieve"],
    ["audio", "retrieve"],
    ["retrieve", "delete"],
    [{ name: "retrieve", user: "other" }],
  ])
    expect(() => parsePlan({ tools })).toThrow();
});
it("falls back on malformed or unavailable selection and honors cancellation", async () => {
  const direct = plan("ATP", false);
  mock(["delete"]);
  expect((await choose("ATP", direct, signal)).calls).toEqual(direct);
  create.mockRejectedValueOnce(Error());
  expect((await choose("ATP", direct, signal)).mode).toBe("fallback");
  await expect(choose("ATP", direct, AbortSignal.abort())).rejects.toThrow();
});

it("scores rules on independent synthetic routing cases", () => {
  const start = performance.now();
  const matches = held.routing.filter(
    ([q, desired]) =>
      JSON.stringify(
        plan(String(q), wantsVisual(String(q))).map((x) => x.name),
      ) === JSON.stringify(desired),
  );
  console.log(
    "OFFLINE held-out routing",
    matches.length,
    held.routing.length,
    performance.now() - start,
  );
  expect(
    held.routing.some(([q]) => tasks.routing.some(([old]) => old === q)),
  ).toBe(false);
});
