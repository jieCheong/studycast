import type { Request, Response } from "express";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { ownedWrite, limit } from "../lib/sources";
import { openai } from "../lib/openai";
import { scope } from "./retrieve";
import { reserve } from "./budget";
import type { Answer } from "./contract";
import type { PoolClient } from "pg";
import { SubmissionError } from "../lib/jobs";

export async function narrate(user: string, req: Request, res: Response) {
  const { index } = z
    .strictObject({ index: z.number().int().min(0).max(5) })
    .parse(req.body);
  const course = String(req.params.course),
    turn = String(req.params.turn),
    chat = String(req.params.chat);
  const key = [turn, index],
    lease = randomUUID();
  const control = new AbortController();
  res.once("close", () => control.abort());
  const timer = setTimeout(() => control.abort(), 32000);
  async function authorized(db: PoolClient) {
    const result = await db.query<{ answer: Answer }>(
      "SELECT t.answer FROM tutor_turns t JOIN tutor_conversations c ON t.conversation_id=c.id WHERE t.id=$1 AND c.id=$2 AND c.user_id=$3 AND c.course_id=$4",
      [turn, chat, user, course],
    );
    const answer = result.rows[0]?.answer;
    const block = answer?.kind === "grounded" && answer.blocks[index];
    const missing = new SubmissionError(404, "Segment unavailable");
    if (!block || block.text.length > 1200) throw missing;
    const c = block.citation;
    const current = await scope(db, user, course, [c.sourceId]);
    if (
      !current.some((a) => a.id === c.uploadId) ||
      !(
        await db.query(
          "SELECT FROM chunks WHERE id=$1 AND user_id=$2 AND upload_id=$3 AND strpos(chunk_text,$4)>0",
          [c.chunkId, user, c.uploadId, c.quote],
        )
      ).rowCount
    )
      throw missing;
    return block.text;
  }
  try {
    const prepared = await ownedWrite(user, async (db) => {
      const input = await authorized(db);
      const hash = createHash("sha256")
        .update(JSON.stringify([user, course, "tts-1", "alloy", input]))
        .digest("hex");
      const hit = await db.query(
        "SELECT audio FROM tutor_narration WHERE fingerprint=$1 AND audio IS NOT NULL LIMIT 1",
        [hash],
      );
      if (hit.rowCount) return { audio: hit.rows[0].audio as Buffer };
      const claim = await db.query(
        `INSERT INTO tutor_narration(turn_id,segment,fingerprint,lease,expires_at) VALUES($1,$2,$3,$4,now()+interval '40 seconds')
 ON CONFLICT(turn_id,segment) DO UPDATE SET fingerprint=$3,lease=$4,expires_at=excluded.expires_at WHERE tutor_narration.lease IS NULL OR tutor_narration.expires_at<now()`,
        [...key, hash, lease],
      );
      if (!claim.rowCount)
        throw new SubmissionError(
          409,
          "Segment is being prepared. Retry shortly.",
        );
      if (
        !(await reserve(
          db,
          user,
          Math.max(20000, limit("NARRATION_RESERVE_MICROS", 25000)),
        ))
      )
        throw new SubmissionError(429, "Narration budget reached");
      return { input };
    });
    let audio = prepared.audio;
    if (!audio) {
      control.signal.throwIfAborted();
      const speech = await openai.audio.speech.create(
        {
          input: prepared.input!,
          model: "tts-1",
          voice: "alloy",
          response_format: "mp3",
        },
        { signal: control.signal, maxRetries: 0, timeout: 30000 },
      );
      const buffer = Buffer.from(await speech.arrayBuffer());
      if (!buffer.length || buffer.length > 4194304) throw Error();
      await ownedWrite(user, async (db) => {
        if ((await authorized(db)) !== prepared.input) throw Error();
        control.signal.throwIfAborted();
        if (
          !(
            await db.query(
              "UPDATE tutor_narration SET audio=$4,lease=NULL,expires_at=NULL WHERE turn_id=$1 AND segment=$2 AND lease=$3",
              [...key, lease, buffer],
            )
          ).rowCount
        )
          throw Error();
      });
      audio = buffer;
    }
    if (!res.destroyed) res.json({ audio: audio.toString("base64") });
  } catch (err) {
    if (err instanceof SubmissionError) throw err;
    await pool
      .query(
        "UPDATE tutor_narration SET lease=NULL WHERE turn_id=$1 AND segment=$2 AND lease=$3",
        [...key, lease],
      )
      .catch(() => {});
    if (!res.destroyed)
      res
        .status(503)
        .json({ error: "Narration interrupted. Retry this segment." });
  } finally {
    clearTimeout(timer);
  }
}
