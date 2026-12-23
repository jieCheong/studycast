import { Router, Response } from "express";
import { pool } from "../db";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { submitJob, SubmissionError } from "../lib/jobs";
import { validateBody } from "../middleware/validate";
import { createJobSchema } from "../schemas/jobs.schema";
import { logger } from "../lib/logger";

const router = Router();

router.post("/", requireAuth, validateBody(createJobSchema),async (req: AuthRequest, res: Response) => {
  const key = req.get("Idempotency-Key");
  if (key !== undefined && !/^[a-zA-Z0-9._:-]{1,128}$/.test(key)) {
    return res.status(400).json({ error: "Invalid idempotency key" });
  }
  try {
    return res.status(202).json(await submitJob(req.userId!, req.body, key));
  } catch (err) {
    if (err instanceof SubmissionError) return res.status(err.status).json({error: err.message});
    logger.error({ err }, "Job creation error");
    return res.status(500).json({ error: "Failed to create job" });
  }
});

router.get("/:id/status", requireAuth, async (req: AuthRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.userId as string;

  try {
    const result = await pool.query(
      `SELECT j.id, j.status, j.stage, j.progress, j.error_message, o.transcript, o.audio_url, o.id as output_id
       FROM jobs j
       LEFT JOIN outputs o ON o.job_id = j.id
       WHERE j.id = $1 AND j.user_id = $2`,
      [id, userId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: "Job not found" });
    }

    const row = result.rows[0];

    let audioUrl = null;
    if (row.audio_url) {
      const { GetObjectCommand } = await import("@aws-sdk/client-s3");
      const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
      const { s3, BUCKET_NAME } = await import("../lib/s3");
      audioUrl = await getSignedUrl(
        s3,
        new GetObjectCommand({ Bucket: BUCKET_NAME, Key: row.audio_url }),
        { expiresIn: 60 * 60 }
      );
    }

    return res.json({
      jobId: row.id,
      status: row.status,
      stage: row.stage,
      progress: row.progress,
      errorMessage: row.error_message,
      transcript: row.transcript || null,
      audioUrl,
    });
  } catch (err) {
    logger.error({ err }, "Job status fetch error");
    return res.status(500).json({ error: "Failed to fetch job status" });
  }
});

export default router;
