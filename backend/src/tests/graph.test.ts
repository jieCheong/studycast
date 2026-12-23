import { request } from "node:http";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import { afterAll, expect, it, vi } from "vitest";
import { pool } from "../db";
import { authSecret } from "../lib/authConfig";
import { openai } from "../lib/openai";
import { add, seed } from "./tutorFixtures";
import graph from "../routes/graph";
import { combine, validate } from "../graph/model";
const app = express();
app.use(graph);
const server = app.listen(0, "127.0.0.1");
afterAll(() => {
  server.close();
});
const create = vi.mocked(openai.chat.completions.create);
const quote = "Learn arrays before studying merge sort.";
const result = {
  concepts: [
    { name: "Arrays", id: 1, quote },
    { name: "merge sort", id: 1, quote },
  ],
  relationships: [
    { from: "Arrays", to: "merge sort", kind: "prerequisite", id: 1, quote },
  ],
};
function mock(value: unknown) {
  create.mockResolvedValueOnce({
    choices: [
      { finish_reason: "stop", message: { content: JSON.stringify(value) } },
    ],
  } as never);
}
async function call(user: string, course: string, method = "POST") {
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const req = request({
    hostname: "127.0.0.1",
    port: address.port,
    path: "/courses/" + course + "/graph",
    method,
    headers: {
      authorization: user
        ? "Bearer " +
          jwt.sign({ userId: user }, authSecret(), { expiresIn: 60 })
        : "",
    },
  });
  req.end();
  const [res] = await once(req, "response");
  let data = "";
  for await (const part of res) data += part;
  return { status: res.statusCode, data: JSON.parse(data) };
}
it("extracts once, deduplicates stable concepts and drops detached evidence", async () => {
  const { user, course } = await seed();
  const src = await add(user, course, [quote]);
  const before = create.mock.calls.length;
  mock(result);
  const first = await call(user, course);
  expect(first.status).toBe(200);
  const node = first.data.nodes.find(
    (n: { label: string }) => n.label === "Arrays",
  );
  expect(node).toMatchObject({
    mastery: null,
    citations: [{ sourceId: src, version: 1, quote }],
  });
  expect(first.data.edges[0].from).toBe(node.id);
  await call(user, course);
  expect(create.mock.calls.length).toBe(before + 1);
  const second = await add(user, course, [quote]);
  mock({
    ...result,
    concepts: [{ name: " ARRAYS ", id: 1, quote }],
    relationships: [],
  });
  const next = await call(user, course);
  expect(next.data.nodes).toHaveLength(2);
  expect(
    next.data.nodes.find((n: { id: string }) => n.id === node.id).citations,
  ).toHaveLength(2);
  expect(create.mock.calls.length).toBe(before + 2);
  await pool.query(
    "DELETE FROM course_sources WHERE course_id=$1 AND source_id=$2",
    [course, src],
  );
  const current = await call(user, course, "GET");
  expect(current.data.edges).toHaveLength(0);
  expect(current.data.nodes).toMatchObject([
    { id: node.id, citations: [{ sourceId: second }] },
  ]);
  await pool.query(
    "INSERT INTO uploads(user_id,source_id,filename,version) VALUES($1,$2,'replacement',2)",
    [user, second],
  );
  expect((await call(user, course, "GET")).data.nodes).toEqual([]);
});
it("refuses cross-owner, anonymous and archived access", async () => {
  const { user, course } = await seed(),
    other = await seed();
  for (const method of ["POST", "GET"]) {
    expect((await call(other.user, course, method)).status).toBe(404);
    expect((await call("", course, method)).status).toBe(401);
  }
  await pool.query("UPDATE courses SET archived_at=now() WHERE id=$1", [
    course,
  ]);
  expect((await call(user, course)).status).toBe(404);
});
it("rejects invalid quote, dangling relation and excessive output without marking chunks done", async () => {
  const { user, course } = await seed();
  await add(user, course, [quote]);
  for (const bad of [
    { ...result, concepts: [{ name: "Arrays", id: 2, quote }] },
    {
      ...result,
      relationships: [{ ...result.relationships[0], to: "Unknown" }],
    },
    { ...result, concepts: Array(50).fill(result.concepts[0]) },
    {
      ...result,
      relationships: [
        { ...result.relationships[0], quote: "invented evidence" },
      ],
    },
  ]) {
    mock(bad);
    expect((await call(user, course)).status).toBe(502);
  }
  create.mockRejectedValueOnce(Error("private provider error"));
  expect((await call(user, course)).status).toBe(502);
  expect((await call(user, course, "GET")).data.pending).toBe(1);
  mock(result);
  expect((await call(user, course)).data.pending).toBe(0);
});
it("rejects cycles and enforces graph-wide limits", () => {
  const edge = { id: 1, quote, kind: "prerequisite" };
  const reverse = "Learn merge sort before arrays.";
  const row = {
    chunkId: "a",
    sourceId: "s",
    uploadId: "u",
    content: quote,
    filename: "x",
    version: 1,
    chunkIndex: 0,
    distance: 0,
    location: null,
  };
  const part = validate(
    "course",
    {
      ...result,
      relationships: [...result.relationships],
    },
    [row],
  );
  const backwards = validate(
    "course",
    {
      concepts: result.concepts.map((c) => ({ ...c, quote: reverse })),
      relationships: [
        { ...edge, from: "merge sort", to: "arrays", quote: reverse },
      ],
    },
    [{ ...row, content: reverse }],
  );
  expect(() => combine([...part, ...backwards])).toThrow();
  expect(() =>
    combine(
      Array.from({ length: 100 }, (_, i) => ({
        ...part[0],
        nodes: [{ ...part[0].nodes[0], id: String(i) }],
        edges: [],
      })),
    ),
  ).toThrow();
});

it("rejects concurrent updates and ignores a detached source while extraction is in flight", async () => {
  const { user, course } = await seed();
  const source = await add(user, course, [quote]);
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started = false;
  create.mockImplementationOnce((async () => {
    started = true;
    await wait;
    return {
      choices: [
        { finish_reason: "stop", message: { content: JSON.stringify(result) } },
      ],
    };
  }) as never);
  const first = call(user, course);
  try {
    await vi.waitFor(() => expect(started).toBe(true), { timeout: 4000 });
    expect((await call(user, course)).status).toBe(429);
    await pool.query(
      "DELETE FROM course_sources WHERE course_id=$1 AND source_id=$2",
      [course, source],
    );
  } finally {
    release();
  }
  expect((await first).status).toBe(409);
  expect(
    (
      await pool.query("SELECT FROM graph_evidence WHERE course_id=$1", [
        course,
      ])
    ).rowCount,
  ).toBe(0);
});
it("rebuilds only changed chunks and never uses an incomplete index", async () => {
  const { user, course } = await seed();
  const source = await add(user, course, [
    quote,
    "A stable passage about memory.",
  ]);
  mock(result);
  expect((await call(user, course)).data.pending).toBe(0);
  await pool.query(
    "UPDATE chunks SET chunk_text='A revision about memory.' WHERE upload_id=$1 AND chunk_index=1",
    [source],
  );
  expect((await call(user, course, "GET")).data.pending).toBe(1);
  mock({
    concepts: [{ name: "memory", quote: "A revision about memory.", id: 1 }],
    relationships: [],
  });
  const next = await call(user, course);
  expect(next.data.nodes).toHaveLength(3);
  expect(JSON.stringify(create.mock.calls.slice(-1)[0])).not.toContain(quote);
  await pool.query("UPDATE uploads SET chunk_count=3 WHERE id=$1", [source]);
  expect((await call(user, course, "GET")).data.total).toBe(0);
});
