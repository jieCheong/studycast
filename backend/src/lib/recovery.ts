import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { pool } from "../db";
import type { ResetDelivery } from "./authConfig";

function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function requestReset(email: string, deliver: ResetDelivery) {
  const token = randomBytes(32).toString("hex");
  const hash = digest(token);
  const result = await pool.query(
    `UPDATE users SET reset_digest=$1, reset_expires_at=now()+interval '1 hour'
     WHERE email=$2 RETURNING id`, [hash, email]);
  if (!result.rowCount) return;
  try {
    await deliver(email, token);
  } catch {
    // A delayed failure must not cancel a newer request.
    await pool.query(
      "UPDATE users SET reset_digest=NULL, reset_expires_at=NULL WHERE id=$1 AND reset_digest=$2",
      [result.rows[0].id, hash]);
    throw new Error("Reset delivery failed");
  }
}

export async function redeemReset(token: string, newPassword: string) {
  const passwordHash = await bcrypt.hash(newPassword, 10);
  // PostgreSQL rechecks the predicate after waiting on a concurrent writer.
  const result = await pool.query(
    `UPDATE users SET password_hash=$1, auth_version=auth_version+1,
       reset_digest=NULL, reset_expires_at=NULL
     WHERE reset_digest=$2 AND reset_expires_at > clock_timestamp()`,
    [passwordHash, digest(token)]);
  return result.rowCount === 1;
}
