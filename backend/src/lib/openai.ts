import type { Span } from "./chunking";
import OpenAI from "openai";
import dotenv from "dotenv";
import fs from "fs";
import { randomUUID } from "node:crypto";
import os from "os";
import path from "path";

dotenv.config();

export const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

export async function generateEmbedding(text: string, signal?: AbortSignal): Promise<number[]> {
  const response = await openai.embeddings.create({
    model: "text-embedding-3-small",
    input: text,
  }, {signal, maxRetries:0,timeout:30000});
  return response.data[0].embedding;
}

export async function transcribeVideoAudio(buffer: Buffer, filename: string, spans?: Span[]): Promise<string> {
  // Whisper's SDK requires a file-like object, not a raw buffer —
  // writing to a temp file is the simplest reliable way to satisfy that
  const tempPath = path.join(os.tmpdir(), `whisper-${randomUUID()}${path.extname(filename).replace(/[^.a-z0-9]/gi,"")}`);
  fs.writeFileSync(tempPath, buffer);

  try {
    const transcription = await openai.audio.transcriptions.create({
      file: fs.createReadStream(tempPath),
      model: "whisper-1",
      response_format: "verbose_json",
      timestamp_granularities: ["segment"],
    });
    let cursor=0;
    for (const segment of transcription.segments ?? []) {
      const value=segment.text.trim();
      const start=transcription.text.indexOf(value,cursor);
      if (start<0 || !value) continue;
      cursor=start+value.length;
      if (!Number.isFinite(segment.start) || segment.start < 0) continue;
      const endMs = Number.isFinite(segment.end) && segment.end >= segment.start ? segment.end*1000 : undefined;
      spans?.push({start,end:cursor,startMs:segment.start*1000,endMs});
    }
    return transcription.text;
  } finally {
    fs.unlinkSync(tempPath); // always clean up the temp file, even if transcription fails
  }
}
