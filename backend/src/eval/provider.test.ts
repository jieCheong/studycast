import { expect, it, vi } from "vitest";
import { estimate, evaluate, budget, scoreResponse } from "./provider";
import tasks from "./tasks.json";
it("bounds the provider workload and refuses unsafe or unapproved runs before network access", async () => {
  expect(estimate().requests).toBe(32);
  expect(estimate().estimatedUpperUSD).toBeLessThan(0.01);
  const start = vi.mocked(fetch).mock.calls.length;
  for (const env of [
    {},
    { DATABASE_URL: "invalid" },
    { STUDYCAST_EVAL_USD: "1" },
    {
      NODE_ENV: "test",
      STUDYCAST_EVAL_KEY: "fixture",
      STUDYCAST_EVAL_USD: "0.01",
      STUDYCAST_EVAL_APPROVAL: "approved-32-fixtures",
    },
  ])
    await expect(evaluate(env, true)).rejects.toThrow();
  expect(vi.mocked(fetch).mock.calls.length).toBe(start);
  for (const kind of [
    "entailment",
    "abstention",
    "visual",
    "graph",
    "rubric",
  ]) {
    const items = tasks.checks.filter((row) => row[0] === kind);
    expect(items.length).toBe(4);
    expect(new Set(items.map((row) => row[2]))).toEqual(new Set([true, false]));
  }
});

it("reserves every attempt before IO including failures", () => {
  const next = budget();
  for (let i = 1; i <= 32; i++)
    expect(next()).toEqual({ requests: i, reservedNanoUSD: i * 230400 });
  expect(next).toThrow();
});
it("distinguishes malformed rubric evidence and unsupported claims", () => {
  expect(() =>
    scoreResponse("rubric", '{"response":"no"}', {
      met: true,
      excerpt: "invented",
    }),
  ).toThrow();
  expect(scoreResponse("grounding", "", { checks: [false] })).toBe(false);
  expect(() =>
    scoreResponse("grounding", "", { checks: [true, true] }),
  ).toThrow();
});
