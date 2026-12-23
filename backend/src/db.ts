import { Pool } from "pg";
import dotenv from "dotenv";
import { logger } from "./lib/logger";

dotenv.config();

const isProduction = process.env.NODE_ENV === "production";

// pg connection-string SSL options can replace the explicit verification policy.
if (isProduction) {
  const url = new URL(process.env.DATABASE_URL || "");
  if ([...url.searchParams.keys()].some((key) => /^ssl/i.test(key)))
    throw Error(
      "Configure PostgreSQL TLS via trusted system CA or NODE_EXTRA_CA_CERTS, without SSL URL overrides",
    );
}
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: isProduction
    ? {
        rejectUnauthorized: true,
      }
    : false,
});

pool.on("error", (err) => {
  logger.error({ err }, "Unexpected error on idle Postgres client");
});
