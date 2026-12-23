import { readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { pool } from "../db";
import { runPipelineJob } from "../lib/pipeline";
import { generateEmbedding, openai } from "../lib/openai";
import { s3 } from "../lib/s3";
import Redis from "ioredis";

describe("offline baseline", () => {
  it("uses the disposable Redis instance", async () => {
    const redis = new Redis(process.env.REDIS_URL!, { retryStrategy: () => null });
    try {
      expect(await redis.ping()).toBe("PONG");
    } finally {
      redis.disconnect();
    }
  });

  it("extracts a DOCX, persists a vector and publishes simulated speech", async () => {
    const userId = randomUUID(), uploadId = randomUUID(), jobId = randomUUID();
    const source = readFileSync(join(__dirname, "fixtures", "sorting.docx"));
    const script = "Merge sort recursively sorts two halves.";
    // Four silent MPEG-1 Layer III frames, 128 kbps at 44.1 kHz.
    const speech = new Uint8Array(417 * 4);
    for (let offset = 0; offset < speech.length; offset += 417) {
      speech.set([0xff, 0xfb, 0x90, 0xc0], offset);
    }
    const send = s3.send as unknown as ReturnType<typeof vi.fn>;
    send.mockResolvedValueOnce({ Body: [source] }).mockResolvedValueOnce({});
    vi.mocked(generateEmbedding).mockResolvedValue(Array(1536).fill(0.01));
    const chat = openai.chat.completions.create as unknown as ReturnType<typeof vi.fn>;
    chat.mockResolvedValue({ choices: [{ message: { content: script } }] });
    const synthesize = openai.audio.speech.create as unknown as ReturnType<typeof vi.fn>;
    synthesize.mockResolvedValue({ arrayBuffer: async () => speech.buffer });

    await pool.query("INSERT INTO users(id,email,password_hash) VALUES ($1,$2,'fixture')", [userId, userId + "@example.invalid"]);
    try {
      await pool.query("INSERT INTO uploads(id,user_id,filename,file_path) VALUES ($1,$2,'sorting.docx','fixture')", [uploadId, userId]);
      await pool.query("INSERT INTO jobs(id,user_id,upload_id,mode) VALUES ($1,$2,$3,'understanding')", [jobId, userId, uploadId]);
      const result = await runPipelineJob({ jobId, userId, uploadId, mode: "understanding", length: "1", language: "English" });
      expect(send.mock.calls[0][0]).toBeInstanceOf(GetObjectCommand);
      expect(generateEmbedding).toHaveBeenCalledWith(expect.stringContaining("Merge sort divides"));
      expect(chat.mock.calls[0][0].messages[1].content).toContain("sorted halves");
      expect(synthesize).toHaveBeenCalledWith(expect.objectContaining({ input: script }), {timeout:60000,maxRetries:0});
      expect(send.mock.calls[1][0]).toBeInstanceOf(PutObjectCommand);
      expect(send.mock.calls[1][0].input.Body).toEqual(Buffer.from(speech));
      const rows = await pool.query("SELECT status, transcript, audio_url FROM jobs JOIN outputs ON jobs.id=outputs.job_id WHERE jobs.id=$1", [jobId]);
      expect(rows.rows).toEqual([{status: "complete", transcript: script, audio_url: result.s3Key}]);
    } finally {
      await pool.query("DELETE FROM users WHERE id=$1", [userId]);
    }
  });
});
