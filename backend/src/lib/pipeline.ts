import { UnrecoverableError } from "bullmq";
import { maxAttempts, retryDelay } from "./jobs";
import { pool } from "../db";
import { s3, BUCKET_NAME } from "./s3";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { openai } from "./openai";
import { logger } from "./logger";
import { ensureIndex, SourceError } from "./ingestion";

import { selectChunksWithinBudget } from "./retrieval";

import type { PipelineJobData } from "./queue";

export function chunkTextForTTS(text: string, maxChars = 4096): string[] {
  const chunks: string[] = [];
  let remaining = text;
  while (remaining.length > 0) {
    if (remaining.length <= maxChars) {
      chunks.push(remaining);
      break;
    }
    let splitIndex = remaining.lastIndexOf(". ", maxChars - 1);
    if (splitIndex === -1) splitIndex = maxChars - 1;
    chunks.push(remaining.slice(0, splitIndex + 1));
    remaining = remaining.slice(splitIndex + 1).trim();
  }
  return chunks;
}

export function buildSystemPrompt(mode: string, language: string, lengthMinutes: number): string {
  const wordsPerMinute = 150;
  const targetWords = lengthMinutes * wordsPerMinute;

  if (mode === "memorization") {
    return `You are creating an audio script designed for passive memorization. Write in ${language}. Target approximately ${targetWords} words.

PART 1 - PREVIEW (15%): Briefly introduce all key terms and concepts.
PART 2 - FULL EXPLANATION (65%): Explain naturally with examples.
PART 3 - RAPID RECALL RECAP (20%): Start with "Now let's lock it in. Here are the key things to remember..." then restate every key term and fact clearly.

Write as continuous spoken script — no headers, no markdown.`;
  }

  return `You are creating an educational audio script for deep understanding. Write in ${language}. Target approximately ${targetWords} words. Explain clearly with natural transitions and examples, like a great podcast host. Write as continuous spoken script — no headers, no markdown.`;
}

export type ProgressReporter = (step: string, percent: number) => Promise<void> | void;

// BullMQ stores thrown messages and traces. Keep provider details out of Redis.
function publicFailure(terminal: boolean) {
  return terminal ? new UnrecoverableError("Generation failed") : new Error("Temporary generation failure");
}

function permanent(error: unknown) {
  if (error instanceof UnrecoverableError) return true;
  const e = error as { status?: number; $metadata?: { httpStatusCode?: number } } | null;
  const code = e?.status ?? e?.$metadata?.httpStatusCode;
  return code !== undefined && code >= 400 && code < 500 && ![408,409,425,429].includes(code);
}

export async function runPipelineJob(data: PipelineJobData, onProgress: ProgressReporter = () => {}) {
  const { jobId, uploadId, userId } = data;
  // Session lock across checkpoints, without holding an open transaction during AI calls.
  // All writes use this connection. Losing the session also loses write access.
  const client = await pool.connect();
  let attempt = 0;
  let ingest = false;
  let indexing = false;
  let locked = false;
  let discard = false;
  const onDisconnect = () => { discard = true; };
  client.on("error",onDisconnect);
  const notify = (stage: string, percent: number) => {
    void Promise.resolve().then(() => onProgress(stage,percent)).catch(() =>
      logger.warn({jobId},"Progress notification unavailable"));
  };
  const progress = async (stage: string, percent: number) => {
    await client.query("UPDATE jobs SET stage=$2, progress=$3 WHERE id=$1", [jobId,stage,percent]);
    notify(stage,percent);
  };
  try {
    await client.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [uploadId.toLowerCase()]);
    locked = true;
    const row = (await client.query(
      `SELECT j.*,o.id AS output_id,o.transcript,
              o.script_ready,o.pending_audio,o.audio_url
       FROM jobs j JOIN uploads u ON u.id=j.upload_id AND u.user_id=j.user_id
       LEFT JOIN outputs o ON o.job_id=j.id
       WHERE j.id=$1 AND j.upload_id=$2 AND j.user_id=$3`,[jobId,uploadId,userId])).rows[0];
    if (!row || row.status === "failed") throw new UnrecoverableError("Inactive job");
    ingest = row.kind === "ingest";
    if (row.status === "complete") {
      if (ingest) return {success:true as const,uploadId};
      return { success: true as const, outputId: row.output_id as string, s3Key: row.audio_url as string };
    }
    attempt = row.attempt_count + 1;
    indexing = ingest;
    if (attempt > maxAttempts) throw new UnrecoverableError("Attempt budget exhausted");
    await client.query(
      `UPDATE jobs SET status='processing',attempt_count=$2,error_message=NULL,
       dispatch_at=now()+interval '30 seconds' WHERE id=$1`,[jobId,attempt]);
    let transcript: string = row.script_ready ? row.transcript : "";
    let outputId: string = row.output_id;
    if (!transcript) {
      indexing = true;
      const chunks = await ensureIndex(client,uploadId,userId,progress,ingest);
      indexing = false;
      if (ingest) {
        await client.query("UPDATE jobs SET status='complete',stage='complete',progress=100,completed_at=now() WHERE id=$1",[jobId]);
        notify("complete",100);
        return {success:true as const,uploadId};
      }
      await progress("generating-script",40);
      const ordered = chunks.map((chunkText,chunkIndex)=>({chunkText,chunkIndex,id:String(chunkIndex),distance:0}));
      const context = selectChunksWithinBudget(ordered,12000).map(c=>c.chunkText).join("\n\n");
      const completion = await openai.chat.completions.create({
        model:"gpt-4o-mini",
        messages:[
          {role:"system", content:buildSystemPrompt(row.mode,row.language,parseInt(row.length))},
          {role:"user", content:"Source material:\n\n"+context},
        ],
        temperature:0.7,
      },{timeout:60000,maxRetries:0});
      transcript = completion.choices[0]?.message?.content?.trim() ?? "";
      if (!transcript) throw new Error("Empty script");
      outputId = (await client.query(
        `INSERT INTO outputs(job_id,transcript,script_ready) VALUES ($1,$2,true)
         ON CONFLICT(job_id) DO UPDATE SET transcript=EXCLUDED.transcript,script_ready=true,
            pending_audio=NULL,audio_url=NULL RETURNING id`,[jobId,transcript])).rows[0].id;
    }

    let audio: Buffer = row.pending_audio;
    if (!audio) {
      await progress("generating-audio",70);
      const buffers: Buffer[] = [];
      const parts = chunkTextForTTS(transcript);
      for (const input of parts) {
        const response = await openai.audio.speech.create({
          model:"tts-1",voice:row.voice || "alloy",input,response_format:"mp3",
        },{timeout:60000,maxRetries:0});
        buffers.push(Buffer.from(await response.arrayBuffer()));
        await progress("generating-audio",70+Math.floor(20*buffers.length/parts.length));
      }
      audio = Buffer.concat(buffers);
      if (!audio.length) throw new Error("Empty speech");
      await client.query("UPDATE outputs SET pending_audio=$2 WHERE id=$1",[outputId,audio]);
    }
    await progress("publishing",95);
    const s3Key = "audio/"+jobId+".mp3";
    await s3.send(new PutObjectCommand({Bucket:BUCKET_NAME,Key:s3Key,Body:audio,ContentType:"audio/mpeg"}));
    await client.query(
      `WITH published AS (
        UPDATE outputs SET audio_url=$2,duration_seconds=$3,pending_audio=NULL WHERE job_id=$1 RETURNING job_id
       ) UPDATE jobs SET status='complete',stage='complete',progress=100,completed_at=now(),error_message=NULL
         FROM published WHERE jobs.id=published.job_id`,
      [jobId,s3Key,Math.round(transcript.split(" ").length/2.5)]);
    notify("complete",100);
    return {success:true as const, outputId, s3Key};
  } catch (error) {
    if (!attempt) throw error;
    const terminal = permanent(error) || attempt >= maxAttempts;
    await client.query(
      `WITH changed AS (
         UPDATE jobs SET status=$2,error_message=$3,dispatch_at=now()+$4::integer*interval '1 millisecond'
         WHERE id=$1 AND status NOT IN ('complete','failed') RETURNING id,status,upload_id
       ), source_failure AS (
         UPDATE uploads SET index_status=CASE WHEN $8::boolean THEN changed.status::text ELSE 'legacy' END,index_error=$6 FROM changed
         WHERE $5::boolean AND uploads.id=changed.upload_id AND uploads.index_status<>'ready' RETURNING uploads.id
       ), dependents AS (
         UPDATE jobs SET status='failed', error_message='Source indexing failed' FROM source_failure
         WHERE jobs.upload_id=source_failure.id AND jobs.id<>$1 AND jobs.kind='audio' AND jobs.status='queued' AND $7::boolean
       ) UPDATE outputs SET pending_audio=NULL FROM changed
         WHERE outputs.job_id=changed.id AND changed.status='failed'`,
      [jobId, terminal ? "failed" : "retrying", terminal ? "Generation failed" : null,
        retryDelay * 2 ** Math.min(attempt-1,maxAttempts-1), indexing, terminal ? (error instanceof SourceError ? error.message : "Indexing failed") : null, terminal && ingest, ingest]);
    throw publicFailure(terminal);
  } finally {
    if (locked && !discard) {
      try {
        const unlock = await client.query("SELECT pg_advisory_unlock(hashtextextended($1,0)) AS released",[uploadId.toLowerCase()]);
        if (!unlock.rows[0]?.released) discard = true;
      } catch { discard = true; }
    }
    client.off("error",onDisconnect);
    client.release(discard || !locked);
  }
}
