import type { PoolClient } from "pg";
import { limit } from "../lib/sources";
// Call inside ownedWrite to serialize reservations per learner.
export async function reserve(db: PoolClient, user: string, floor = 0) {
  const usage = await db.query(
    `SELECT coalesce(sum(requests) FILTER(WHERE minute>=date_trunc('minute',now())),0) rpm,coalesce(sum(micros),0) cost FROM tutor_spend WHERE user_id=$1 AND minute>=date_trunc('day',now())`,
    [user],
  );
  // Reserve configured worst-case cost per attempt, even when cancelled. No SDK retries.
  const micros = Math.max(floor, limit("TUTOR_RESERVE_MICROS", 4000));
  if (
    +usage.rows[0].rpm >= limit("TUTOR_RPM", 12) ||
    +usage.rows[0].cost + micros > limit("TUTOR_DAILY_MICROS", 200000)
  )
    return false;
  await db.query(
    `INSERT INTO tutor_spend VALUES($1,date_trunc('minute',now()),1,$2)
 ON CONFLICT(user_id,minute) DO UPDATE SET requests=tutor_spend.requests+1,micros=tutor_spend.micros+$2`,
    [user, micros],
  );
  return true;
}
