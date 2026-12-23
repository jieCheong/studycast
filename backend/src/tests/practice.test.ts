import { afterAll, it, expect, vi } from "vitest";
import express from "express";
import { request } from "node:http";
import { once } from "node:events";
import jwt from "jsonwebtoken";
import { authSecret } from "../lib/authConfig";
import { openai } from "../lib/openai";
import { pool } from "../db";
import graph from "../routes/graph";
import practice from "../routes/practice";
import { seed, add } from "./tutorFixtures";
import { updateMastery, rank, interval } from "../practice/model";
import { trace, exact } from "../practice/questions";

const server = express()
  .use(express.json(), graph, practice)
  .listen(0, "127.0.0.1");
afterAll(() => {
  server.close();
});
function mock(content: unknown) {
  vi.mocked(openai.chat.completions.create).mockResolvedValueOnce({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(content) } },
    ],
  } as never);
}
async function call(user: string, course: string, path: string, body?: object) {
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const req = request({
    hostname: "127.0.0.1",
    port: address.port,
    method: body ? "POST" : "GET",
    path: "/courses/" + course + "/" + path,
    headers: {
      "content-type": "application/json",
      authorization: user
        ? "Bearer " +
          jwt.sign({ userId: user }, authSecret(), { expiresIn: 60 })
        : "",
    },
  });
  req.end(body && JSON.stringify(body));
  const [res] = await once(req, "response");
  let data = "";
  for await (const part of res) data += part;
  return { status: res.statusCode, data: JSON.parse(data) };
}
const quote = "Arrays store values in order. Learn arrays before merge sort.";
async function setup() {
  const { user, course } = await seed();
  const source = await add(user, course, [quote]);
  mock({
    concepts: ["Arrays", "merge sort"].map((name) => ({ name, id: 1, quote })),
    relationships: [
      { from: "Arrays", to: "merge sort", kind: "prerequisite", id: 1, quote },
    ],
  });
  const map = await call(user, course, "graph", {});
  expect(map.status).toBe(200);
  return { user, course, source, concept: map.data.nodes[0].id };
}
it("applies Bayes before the learning transition and resets spacing on misses", () => {
  expect(updateMastery(0.2, true)).toBeCloseTo(0.1 + (0.9 * 0.18) / 0.34);
  expect(updateMastery(0.2, false)).toBeCloseTo(0.1 + (0.9 * 0.02) / 0.66);
  expect([0, 1, 2, 3, 4, 5, 6].map(interval)).toEqual([0, 1, 3, 7, 14, 30, 30]);
});
it("prioritizes prerequisites, then weak and overdue skills, adjusting difficulty", () => {
  const nodes = ["a", "b", "c"].map((id) => ({
    id,
    label: id,
    citations: [],
    mastery: null,
  }));
  const graph = {
    nodes,
    edges: [
      { from: "a", to: "b", kind: "prerequisite" as const, citations: [] },
    ],
  };
  const now = Date.now();
  const good = {
    mastery: 0.9,
    streak: 4,
    due: now + 86400000,
    attempts: 4,
    correct: 4,
  };
  const scores = rank(
    graph,
    { a: { ...good, mastery: 0.3, due: now - 10 }, c: good },
    now,
  );
  expect(scores[0].id).toBe("a");
  expect(scores.find((s) => s.id === "b")?.blocked).toEqual(["a"]);
  expect(scores.find((s) => s.id === "c")?.difficulty).toBe("hard");
  expect(rank(graph, { a: good, c: good }, now)[0].id).toBe("b");
});
it("grades a reproducible algorithm trace from the simulation engine", () => {
  const q = trace("bubble", "easy", [4, 2, 1]);
  expect(q.answer).toBe("2,4,1");
  expect(exact(q, "2, 4, 1")).toBe(true);
  expect(exact(q, "1,2,4")).toBe(false);
});
it("stores a question once, serializes concurrent attempts and projects mastery into the graph", async () => {
  const { user, course } = await setup();
  const q = (await call(user, course, "practice/questions", { kind: "mcq" }))
    .data;
  expect(q.answer).toBeUndefined();
  expect(q.citation).toBeUndefined();
  expect(q.options).toContain("Arrays");
  const post = () =>
    call(user, course, "practice/" + q.id + "/attempts", { answer: "Arrays" });
  const [a, b] = await Promise.all([post(), post()]);
  expect(a.status).toBe(200);
  expect(a.data).toEqual(b.data);
  expect(a.data.correct).toBe(true);
  expect(a.data.citation.quote).toBe(quote);
  const stats = (await call(user, course, "practice")).data;
  expect(stats.attempts).toBe(1);
  expect(stats.correct).toBe(1);
  expect(
    (await call(user, course, "graph")).data.nodes.find(
      (n: { id: string }) => n.id === q.conceptId,
    ).mastery,
  ).toBeCloseTo(updateMastery(0.2, true));
  const next = (await call(user, course, "practice/questions", { kind: "mcq" }))
    .data;
  expect(next.version).toBeGreaterThan(q.version);
});
it("requires ownership and current evidence on read, generation and grading", async () => {
  const { user, course, source } = await setup(),
    other = await seed();
  const q = (await call(user, course, "practice/questions", { kind: "trace" }))
    .data;
  expect(q.kind).toBe("trace");
  expect((await call("", course, "practice")).status).toBe(401);
  expect((await call(other.user, course, "practice")).status).toBe(404);
  expect(
    (await call(other.user, course, "practice/questions", { kind: "mcq" }))
      .status,
  ).toBe(404);
  const path = "practice/" + q.id + "/attempts";
  expect((await call(other.user, course, path, { answer: "1" })).status).toBe(
    404,
  );
  await pool.query("UPDATE uploads SET index_status='failed' WHERE id=$1", [
    source,
  ]);
  expect((await call(user, course, path, { answer: "1" })).status).toBe(409);
  expect((await call(user, course, "practice")).data.attempts).toBe(0);
});
it("validates short-answer keys and rubric evidence before recording a result", async () => {
  const { user, course } = await setup();
  const generate = () =>
    call(user, course, "practice/questions", { kind: "short" });
  mock({
    prompt: "What do arrays do?",
    answer: "invented text",
    rubric: ["invented text"],
  });
  expect((await generate()).status).toBe(502);
  mock({
    prompt: "What do arrays do?",
    answer: "Arrays store values in order.",
    rubric: ["store values in order"],
  });
  const q = (await generate()).data;
  const grade = () =>
    call(user, course, "practice/" + q.id + "/attempts", {
      answer: "They keep values ordered.",
    });
  mock({ checks: [{ met: true, excerpt: "fabricated" }] });
  expect((await grade()).status).toBe(502);
  expect((await call(user, course, "practice")).data.attempts).toBe(0);
  mock({ checks: [{ met: true, excerpt: "keep values ordered" }] });
  const result = await grade();
  expect(result.data.correct).toBe(true);
  expect((await grade()).data).toEqual(result.data);
});
it("uses the existing daily tutor budget for AI practice", async () => {
  const { user, course } = await setup();
  vi.stubEnv("TUTOR_DAILY_MICROS", "1");
  try {
    expect(
      (await call(user, course, "practice/questions", { kind: "short" }))
        .status,
    ).toBe(429);
  } finally {
    vi.unstubAllEnvs();
  }
});
