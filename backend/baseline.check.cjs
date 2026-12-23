const test = require("node:test");
const assert = require("node:assert/strict");
const { isolatedEnv } = require("./baseline.cjs");

test("reject ambient production, remote and wrong local targets before I/O", () => {
  for (const env of [
    { NODE_ENV: "production" },
    { DATABASE_URL: "postgres://example.invalid/studycast_test" },
    { DATABASE_URL: "postgres://localhost:5432/studycast" },
    { REDIS_URL: "redis://example.invalid" },
    { OPENAI_API_KEY: "unexpected" },
    { STUDYCAST_EVAL_KEY: "unexpected" },
    { RESET_MAIL_URL: "https://example.invalid" },
    { AWS_PROFILE: "unexpected" },
    { PGHOSTADDR: "192.0.2.1" },
  ]) assert.throws(() => isolatedEnv(env), /Unsafe/);
});
test("only dedicated loopback endpoints are configured", () => {
  const env = isolatedEnv({});
  assert.equal(new URL(env.DATABASE_URL).host, "127.0.0.1:55432");
  assert.equal(new URL(env.DATABASE_URL).pathname, "/studycast_test");
  assert.equal(env.REDIS_URL, "redis://127.0.0.1:56379/15");
});

test("all historical entry points load the blocker before any clients", () => {
  const fs = require("node:fs");
  for (const file of ["eval/cost-per-episode", "eval/eval-retrieval", "eval/pipeline-latency", "eval/pipeline-throughput", "scripts/seed-embeddings"]) {
    const source = fs.readFileSync(__dirname + "/src/" + file + ".ts", "utf8");
    assert.ok(source.startsWith('import "../scripts/blocked-live-run";'), file);
  }
});
