const local = {
  DATABASE_URL: "postgresql://studycast_test:disposable@127.0.0.1:55432/studycast_test",
  REDIS_URL: "redis://127.0.0.1:56379/15",
  JWT_SECRET: "disposable-test-only-not-a-deployment-key",
  NODE_ENV: "test",
  TUTOR_ROUTING: "rules",
  AWS_EC2_METADATA_DISABLED: "true",
};

function isolatedEnv(env) {
  for (const [key, value] of Object.entries(env)) {
    if (!value || local[key] === value) continue;
    if (/^(STUDYCAST_EVAL_KEY$|DATABASE_URL$|REDIS_URL$|JWT_SECRET$|PG[A-Z_]+$|RESET_MAIL_|RESET_APP_ORIGIN$|AWS_|OPENAI_|GEMINI_|SENTRY_DSN$)/i.test(key)
        || (key === "NODE_ENV" && value !== "development")) {
      throw new Error("Unsafe test environment. Unset " + key + " before running.");
    }
  }
  return { ...local };
}
module.exports = { isolatedEnv };

if (require.main === module) {
  const env = isolatedEnv(process.env);
  const { runner } = require("node-pg-migrate");
  runner({
    databaseUrl: env.DATABASE_URL,
    dir: require("node:path").join(__dirname, "migrations"),
    direction: "up",
    migrationsTable: "pgmigrations",
  }).catch(error => {
    console.error("Isolated migrations failed", error.code || error.name);
    process.exitCode = 1;
  });
}
