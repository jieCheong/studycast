import { pool } from "../db";
import type { PipelineJobData } from "./queue";
import { logger } from "./logger";

export const maxAttempts = 3;
export const retryDelay = 2000;

export class SubmissionError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function dailyLimit() {
  const limit = Number(process.env.FREE_GENERATION_LIMIT ?? "2");
  if (!Number.isSafeInteger(limit) || limit < 0) throw new Error("Invalid generation limit");
  return limit;
}

// The job is the reservation. Completion consumes it, failure releases it.
// Attribute usage to the submission day, including retries across midnight.
export const usageQuery = `SELECT count(*)::int AS count FROM jobs
  WHERE user_id=$1 AND kind='audio' AND status <> 'failed' AND created_at >= CURRENT_DATE`;

type Settings = Omit<PipelineJobData, "jobId" | "userId">;

export async function submitJob(userId: string, settings: Settings, key?: string, limit = dailyLimit()) {
  const { uploadId, mode, language, length, voice } = settings;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
    if (key) {
      const prior = await client.query(
        `SELECT id,status,upload_id,mode,language,length,voice FROM jobs WHERE user_id=$1 AND request_key=$2`,
        [userId,key]);
      const row = prior.rows[0];
      if (row) {
        if (row.upload_id !== uploadId.toLowerCase() || row.mode !== mode || row.language !== language ||
            row.length !== length || row.voice !== (voice || null)) {
          throw new SubmissionError(409,"Idempotency key already used for different settings");
        }
        await client.query("COMMIT");
        return { jobId: String(row.id), status: String(row.status) };
      }
    }
    const owned = await client.query("SELECT u.index_status FROM uploads u JOIN sources s ON u.source_id=s.id WHERE u.id=$1 AND u.user_id=$2 AND s.archived_at IS NULL FOR SHARE OF u",[uploadId,userId]);
    if (!owned.rowCount) throw new SubmissionError(404,"Upload not found");
    if (owned.rows[0].index_status === "failed") throw new SubmissionError(409,"Retry indexing this source first");
    if ((await client.query(usageQuery,[userId])).rows[0].count >= limit) {
      throw new SubmissionError(403,"You've used all free generations for today.");
    }
    const job = await client.query(
      `INSERT INTO jobs (user_id,upload_id,mode,language,length,voice,request_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [userId,uploadId,mode,language,length,voice || null,key ?? null]);
    await client.query("COMMIT");
    return { jobId: String(job.rows[0].id), status: "queued" };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

// A short claim, never a transaction across Redis I/O. Unfinished rows become
// eligible again even after an ambiguous enqueue, lost Redis data or a crash.
export async function dispatchDue(publish: (data: PipelineJobData) => Promise<void>, userId?: string) {
  const due = await pool.query(
    `WITH due AS (
       SELECT id FROM jobs WHERE status NOT IN ('complete','failed') AND dispatch_at<=now()
         AND (kind='ingest' OR NOT EXISTS (SELECT 1 FROM jobs i WHERE i.upload_id=jobs.upload_id
              AND i.kind='ingest' AND i.status NOT IN ('complete','failed')))
         AND ($1::uuid IS NULL OR user_id=$1)
       ORDER BY dispatch_at LIMIT 50 FOR UPDATE SKIP LOCKED
     ) UPDATE jobs j SET dispatch_at=now()+interval '30 seconds' FROM due WHERE j.id=due.id
       RETURNING j.id AS "jobId", j.user_id AS "userId", j.upload_id AS "uploadId",
                 j.mode,j.language,j.length,j.voice`, [userId ?? null]);
  await Promise.all(due.rows.map(async data => {
    try {
      await publish(data);
    } catch {
      logger.warn({jobId:data.jobId},"Dispatch unavailable, reservation retained for reconciliation");
    }
  }));
}
