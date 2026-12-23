import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import bcrypt from "bcrypt";
import { pool } from "../db";

import { submitJob, dispatchDue } from "../lib/jobs";

describe("Job creation: ownership and limits", () => {
  const testEmail = "vitest-jobs@example.com";
  let userId: string;
  let uploadId: string;

  beforeEach(async () => {
    const hash = await bcrypt.hash("password123", 10);
    const userResult = await pool.query(
      "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id",
      [testEmail, hash]
    );
    userId = userResult.rows[0].id;
    await pool.query("INSERT INTO profiles (user_id) VALUES ($1)", [userId]);

    const uploadResult = await pool.query(
      "INSERT INTO uploads (user_id, filename, extracted_text) VALUES ($1, $2, $3) RETURNING id",
      [userId, "test.pdf", "Some extracted text content for testing."]
    );
    uploadId = uploadResult.rows[0].id;

    vi.clearAllMocks();
  });

  afterEach(async () => {
    await pool.query("DELETE FROM users WHERE email = $1", [testEmail]); // cascades
  });

  const settings = () => ({uploadId,mode:"understanding",language:"English",length:"10",voice:"onyx"});

  it("rejects job creation for an upload that does not belong to the user", async () => {
    await expect(submitJob(userId,{...settings(),uploadId:"00000000-0000-0000-0000-000000000000"}))
      .rejects.toMatchObject({status:404});
  });

  it("persists dispatch intent before publishing to the queue", async () => {
    const job = await submitJob(userId,settings());
    expect(job.status).toBe("queued");
    const publish = vi.fn().mockResolvedValue(undefined);
    await dispatchDue(publish,userId);
    expect(publish).toHaveBeenCalledExactlyOnceWith({...settings(),jobId:job.jobId,userId});
  });

  it("completed jobs consume their reservations", async () => {
    await submitJob(userId,settings(),undefined,2);
    await submitJob(userId,settings(),undefined,2);
    await pool.query("UPDATE jobs SET status='complete' WHERE user_id=$1",[userId]);
    await expect(submitJob(userId,settings(),undefined,2)).rejects.toMatchObject({status:403});
  });
});
