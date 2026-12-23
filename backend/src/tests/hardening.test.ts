import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { request } from "node:http";
import { expect, it, vi, afterAll } from "vitest";
import { app } from "../index";
import { pool } from "../db";
import { add, vector } from "./tutorFixtures";
import { generateEmbedding, openai } from "../lib/openai";
import { percentile } from "../eval/metrics";

const server = app.listen(0, "127.0.0.1");
afterAll(() => {
  server.close();
  vi.unstubAllEnvs();
});
async function api(path: string, token = "", body?: object) {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error();
  const req = request({
    hostname: "127.0.0.1",
    port: address.port,
    path: "/api/" + path,
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      authorization: token ? "Bearer " + token : "",
    },
  });
  req.end(body && JSON.stringify(body));
  const [res] = await once(req, "response");
  let raw = "";
  for await (const part of res) raw += part;
  const lines = raw
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
  return { status: res.statusCode, data: lines[lines.length - 1] };
}
async function signup() {
  const account = {
    email: randomUUID() + "@example.org",
    password: randomUUID(),
  };
  expect((await api("auth/signup", "", account)).status).toBe(201);
  const { data } = await api("auth/login", "", account);
  expect(typeof data.token).toBe("string");
  return data.token as string;
}
it("exercises mounted HTTP auth, course, optional planner, retrieval and history across tenants", async () => {
  const owner = await signup(),
    other = await signup();
  const user = (await api("me", owner)).data.userId;
  const course = (await api("courses", owner, { title: "Biology" })).data.id;
  const root = "courses/" + course + "/conversations";
  const chat = root + "/" + (await api(root, owner, { title: "ATP" })).data.id;
  const quote = "Mitochondria produce ATP.";
  const src = await add(user, course, [quote], vector("ATP"));
  const body = { question: "What is ATP?", sourceIds: [src] };
  vi.stubEnv("TUTOR_ROUTING", "model");
  const create = vi.mocked(openai.chat.completions.create);
  expect((await api(chat + "/turns", other, body)).status).toBe(404);
  expect((await api(chat, "")).status).toBe(401);
  expect(create).not.toHaveBeenCalled();
  vi.mocked(generateEmbedding).mockResolvedValue(vector("ATP"));
  function answer() {
    create.mockResolvedValueOnce(
      (async function* () {
        yield {
          choices: [
            {
              delta: {
                content: JSON.stringify({ text: quote, id: 1, quote }) + "\n",
              },
              finish_reason: null,
            },
          ],
        };
        yield { choices: [{ delta: {}, finish_reason: "stop" }] };
      })() as never,
    );
  }
  create.mockResolvedValueOnce({
    choices: [
      {
        message: { content: '{"tools":["retrieve","audio"]}' },
        finish_reason: "stop",
      },
    ],
  } as never);
  answer();
  const response = await api(chat + "/turns", owner, body);
  expect(response.data.turn.answer.lesson).toHaveLength(1);
  expect((await api(chat, owner)).data.turns[0].id).toBe(response.data.turn.id);
  expect((await api(chat, other)).status).toBe(404);
  vi.stubEnv("TUTOR_RPM", "3");
  answer();
  expect(
    (await api(chat + "/turns", owner, body)).data.turn.answer.lesson,
  ).toBeUndefined();
  expect((await api(chat + "/turns", owner, body)).status).toBe(429);
  expect(create).toHaveBeenCalledTimes(3);
  vi.unstubAllEnvs();
}, 30000);

it("measures authenticated reads under bounded same-learner contention", async () => {
  const owner = await signup();
  const course = (await api("courses", owner, { title: "Load" })).data.id;
  const user = (await api("me", owner)).data.userId;
  await add(
    user,
    course,
    Array.from({ length: 16 }, (_, i) => "ATP production " + i),
    vector("ATP"),
  );
  const lock = await pool.connect();
  try {
    await lock.query("BEGIN");
    await lock.query("SELECT FROM users WHERE id=$1 FOR UPDATE", [user]);
    const read = api("courses/" + course + "/practice", owner);
    expect(
      await Promise.race([
        read.then((r) => r.status),
        new Promise((resolve) => setTimeout(() => resolve("blocked"), 1500)),
      ]),
    ).toBe(200);
  } finally {
    await lock.query("ROLLBACK");
    lock.release();
  }
  for (const endpoint of [
    "courses/" + course,
    "courses/" + course + "/practice",
  ]) {
    await api(endpoint, owner);
    const times: number[] = [];
    const start = performance.now();
    for (let i = 0; i < 5; i++)
      await Promise.all(
        Array.from({ length: 8 }, async () => {
          const then = performance.now();
          expect((await api(endpoint, owner)).status).toBe(200);
          times.push(performance.now() - then);
        }),
      );
    console.log(
      "OFFLINE HTTP",
      endpoint.endsWith("practice") ? "practice" : "course",
      JSON.stringify({
        n: times.length,
        concurrency: 8,
        p50: percentile(times, 50),
        p95: percentile(times, 95),
        rps: 40000 / (performance.now() - start),
      }),
    );
  }
}, 30000);
it("checks independent PostgreSQL sessions contend, survive commit and release on disconnect", async () => {
  const a = await pool.connect(),
    b = await pool.connect(),
    key = [randomUUID()];
  let released = false;
  try {
    await a.query("BEGIN");
    await a.query("SELECT pg_advisory_lock(hashtextextended($1,0))", key);
    await a.query("COMMIT");
    const attempt = async () =>
      (
        await b.query(
          "SELECT pg_try_advisory_lock(hashtextextended($1,0)) ok",
          key,
        )
      ).rows[0].ok;
    expect(await attempt()).toBe(false);
    a.release(true);
    released = true;
    await vi.waitFor(async () => expect(await attempt()).toBe(true));
    expect(
      (
        await b.query(
          "SELECT pg_advisory_unlock(hashtextextended($1,0)) ok",
          key,
        )
      ).rows[0].ok,
    ).toBe(true);
  } finally {
    if (!released) a.release(true);
    b.release(true);
  }
});
