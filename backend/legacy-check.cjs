// Uses a fresh database inside the disposable baseline cluster. No down migrations.
const { isolatedEnv } = require("./baseline.cjs");
const { Client } = require("pg");
const { runner } = require("node-pg-migrate");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
async function verify() {
  const env = isolatedEnv(process.env);
  const admin = new Client({ connectionString: env.DATABASE_URL });
  const name = "legacy_" + randomUUID().replaceAll("-", "");
  await admin.connect();
  try {
    await admin.query("CREATE DATABASE " + name);
  } finally {
    await admin.end();
  }
  const url = new URL(env.DATABASE_URL);
  url.pathname = "/" + name;
  const opts = {
    databaseUrl: url.href,
    dir: require("node:path").join(__dirname, "migrations"),
    direction: "up",
    migrationsTable: "pgmigrations",
    log: () => {},
  };
  await runner({ ...opts, count: 9 });
  const db = new Client({ connectionString: url.href });
  await db.connect();
  try {
    await db.query(`
 INSERT INTO users(email,password_hash) VALUES ('legacy@example.invalid','fixture'),('second@example.invalid','fixture');
 INSERT INTO profiles(user_id) SELECT id FROM users;
 INSERT INTO uploads(user_id,filename,extracted_text) SELECT id,'notes.txt','stored text' FROM users;
 INSERT INTO uploads(user_id,filename) SELECT id,'blank.pdf' FROM users;
 INSERT INTO jobs(user_id,upload_id,status) SELECT user_id,id,'complete' FROM uploads WHERE extracted_text IS NOT NULL;
 INSERT INTO jobs(user_id,upload_id,status) SELECT user_id,id,'embedding' FROM uploads WHERE extracted_text IS NULL;
 INSERT INTO outputs(job_id,transcript,audio_url) SELECT id,'old transcript','audio/'||id||'.mp3' FROM jobs WHERE status='complete';
 INSERT INTO chunks(user_id,upload_id,chunk_index,chunk_text,embedding) SELECT user_id,id,0,extracted_text,array_fill(0.01::real,ARRAY[1536])::vector FROM uploads WHERE extracted_text IS NOT NULL;
 INSERT INTO reset_tokens(user_id,token,expires_at) SELECT id,gen_random_uuid()::text,now()-interval '1 day' FROM users;`);
    await runner(opts);
    const check = async (sql) =>
      (await db.query("SELECT count(*)::int AS n FROM " + sql)).rows[0].n;
    assert.equal(
      await check(
        "uploads u JOIN sources s ON s.id=u.id AND s.user_id=u.user_id WHERE u.index_status='legacy' AND u.version=1",
      ),
      4,
    );
    assert.equal(
      await check(
        "outputs o JOIN jobs j ON o.job_id=j.id WHERE transcript='old transcript' AND audio_url='audio/'||j.id||'.mp3' AND j.status='complete'",
      ),
      2,
    );
    assert.equal(await check("chunks WHERE chunk_text='stored text'"), 2);
    assert.equal(await check("jobs WHERE status='embedding'"), 2);
    assert.equal(
      await check("users WHERE reset_digest IS NULL AND auth_version=0"),
      2,
    );
    console.log(
      "Legacy upgrade passed",
      await check("pgmigrations"),
      "migrations",
      (await db.query("SHOW server_version")).rows[0].server_version,
    );
  } finally {
    await db.end();
  }
}
verify().catch((e) => {
  console.error("Legacy check failed", e.code || e.name, e.actual, e.expected);
  process.exitCode = 1;
});
