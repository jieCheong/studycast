import { officeSpans } from "../lib/ingestion";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pool } from "../db";
import { registerSource, queueIndex, sourceHash } from "../lib/sources";
import { runPipelineJob } from "../lib/pipeline";
import { generateEmbedding, openai, transcribeVideoAudio } from "../lib/openai";
import { fetchYouTubeTranscript } from "../lib/youtube-transcript";
import { retrieveAllChunksOrdered } from "../lib/retrieval";
import { submitJob, usageQuery } from "../lib/jobs";
import { s3 } from "../lib/s3";
import { splitSource } from "../lib/chunking";

let owner:string, other:string;
const send = s3.send as unknown as ReturnType<typeof vi.fn>;
const chat = openai.chat.completions.create as unknown as ReturnType<typeof vi.fn>;
const speech = openai.audio.speech.create as unknown as ReturnType<typeof vi.fn>;
const vector = Array(1536).fill(0.03);
const video = (hash:string, sourceId?:string, user=owner) => registerSource(user,{
  filename:"lecture.mp4", kind:"video", inputHash:sourceHash(hash), filePath:user+"/"+hash, sourceId,
});
const run = async (uploadId:string, userId=owner) => {
  const job = (await pool.query("SELECT id FROM jobs WHERE upload_id=$1 AND kind='ingest' ORDER BY created_at DESC",[uploadId])).rows[0];
  return runPipelineJob({jobId:job.id,userId,uploadId,mode:"understanding",language:"English",length:"1"});
};

beforeEach(async()=>{
  vi.clearAllMocks();
  owner=randomUUID(); other=randomUUID();
  for(const id of [owner,other]) await pool.query("INSERT INTO users(id,email,password_hash) VALUES ($1,$2,'fixture')",[id,id+"@example.invalid"]);
  vi.mocked(generateEmbedding).mockResolvedValue(vector);
  vi.mocked(transcribeVideoAudio).mockResolvedValue("This lecture explains how merge sort divides a sequence into two sorted subsequences.");
  send.mockImplementation(async()=>({Body:[Buffer.from("example")]}));
});
afterEach(async()=>{await pool.query("DELETE FROM users WHERE id IN ($1,$2)",[owner,other]);});

it("indexes all 640 paragraphs of a real DOCX without assigning missing page numbers",async()=>{
  const bytes=readFileSync(join(__dirname,"fixtures","long-sorting.docx"));
  send.mockResolvedValueOnce({Body:[bytes]});
  const item=await registerSource(owner,{filename:"notes.docx",kind:"document",filePath:"fixture",inputHash:sourceHash(bytes)});
  await run(item.uploadId);
  const rows=await retrieveAllChunksOrdered(item.uploadId);
  const text=rows.map(r=>r.chunkText).join("");
  expect(text.length).toBeGreaterThan(50000);
  expect(Array.from(text.matchAll(/Section (\d+)\./g),m=>Number(m[1]))).toEqual(Array.from({length:640},(_,i)=>i+1));
  expect(rows.every(r=>r.location && text.slice(r.location.start,r.location.end)===r.chunkText &&
    r.location.spans.every(s=>s.page===undefined && s.startMs===undefined))).toBe(true);
},30000);

it("preserves all long source text, real offsets and short final sections", async()=>{
  const text = "Lecture notes.\n\n".repeat(3400)+"Final section 🧪";
  const parts=splitSource(text);
  expect(parts.map(p=>p.text).join("")).toBe(text);
  expect(parts.every(p=>text.slice(p.start,p.end)===p.text && p.tokens<=384)).toBe(true);
  vi.mocked(transcribeVideoAudio).mockResolvedValueOnce(text);
  const item=await video("long");
  await run(item.uploadId);
  const rows=await retrieveAllChunksOrdered(item.uploadId);
  expect(rows.map(r=>r.chunkText).join("")).toBe(text);
  expect(rows[rows.length-1].location?.end).toBe(text.length);
  expect(chat).not.toHaveBeenCalled();
  expect((await pool.query(usageQuery,[owner])).rows[0].count).toBe(0);
});

it("deduplicates per owner, versions changed inputs and reuses compatible embeddings",async()=>{
  const [a,b]=await Promise.all([video("same"),video("same")]);
  expect(a.uploadId).toBe(b.uploadId);
  await run(a.uploadId);
  const next=await video("different",a.sourceId);
  expect(next.sourceId).toBe(a.sourceId);
  expect(next.version).toBe(2);
  expect(next.uploadId).not.toBe(a.uploadId);
  await run(next.uploadId);
  expect(generateEmbedding).toHaveBeenCalledTimes(1);
  await expect(video("foreign",a.sourceId,other)).rejects.toMatchObject({status:404});
  await expect(queueIndex(other,a.uploadId)).rejects.toMatchObject({status:404});
  const isolated=await video("same",undefined,other);
  await run(isolated.uploadId,other);
  expect(generateEmbedding).toHaveBeenCalledTimes(2);
});

it("hides partial chunks until complete and generates audio without extracting or embedding again",async()=>{
  const item=await video("interrupted");
  vi.mocked(transcribeVideoAudio).mockResolvedValueOnce("A source with enough words to split. ".repeat(120));
  vi.mocked(generateEmbedding).mockResolvedValueOnce(vector).mockRejectedValueOnce(new Error("offline"));
  await expect(run(item.uploadId)).rejects.toThrow();
  expect(await retrieveAllChunksOrdered(item.uploadId)).toHaveLength(0);
  await run(item.uploadId);
  expect((await retrieveAllChunksOrdered(item.uploadId)).length).toBeGreaterThan(1);
  const count=vi.mocked(generateEmbedding).mock.calls.length;
  const settings={uploadId:item.uploadId,mode:"understanding",language:"English",length:"1"};
  const audio=await submitJob(owner,settings,"audio",2);
  chat.mockResolvedValue({choices:[{message:{content:"Narration"}}]});
  speech.mockResolvedValue({arrayBuffer:async()=>new Uint8Array([1,2]).buffer});
  await runPipelineJob({...settings,userId:owner,jobId:audio.jobId});
  expect(generateEmbedding).toHaveBeenCalledTimes(count);
  expect(transcribeVideoAudio).toHaveBeenCalledOnce();
  expect(speech).toHaveBeenCalledOnce();
});

it("rejects oversized sources explicitly and permits one concurrent retry",async()=>{
  const item=await video("limit");
  const waiting=await submitJob(owner,{uploadId:item.uploadId,mode:"understanding",language:"English",length:"1"},"waiting",2);
  vi.stubEnv("SOURCE_MAX_CHARS","55");
  try { await expect(run(item.uploadId)).rejects.toThrow(); } finally {vi.unstubAllEnvs();}
  const row=(await pool.query("SELECT index_status,index_error FROM uploads WHERE id=$1",[item.uploadId])).rows[0];
  expect(row.index_status).toBe("failed");
  expect(row.index_error).toMatch(/limit/i);
  expect((await pool.query("SELECT status FROM jobs WHERE id=$1",[waiting.jobId])).rows[0].status).toBe("failed");
  expect((await pool.query(usageQuery,[owner])).rows[0].count).toBe(0);
  await Promise.all([queueIndex(owner,item.uploadId),queueIndex(owner,item.uploadId)]);
  await run(item.uploadId);
  expect((await pool.query("SELECT id FROM jobs WHERE upload_id=$1 AND kind='ingest'",[item.uploadId])).rowCount).toBe(2);
});

it("indexes YouTube independently with caption timing",async()=>{
  const item=await registerSource(owner,{filename:"YouTube: abcdefghijk",kind:"youtube",videoId:"abcdefghijk",inputHash:sourceHash("youtube:abcdefghijk")});
  expect(fetchYouTubeTranscript).not.toHaveBeenCalled();
  vi.mocked(fetchYouTubeTranscript).mockImplementationOnce(async (_id,_language,marks)=>{
    marks?.push({start:0,end:70,startMs:1500});
    return "This lecture is about graphs and the relationships between their nodes.";
  });
  await run(item.uploadId);
  expect((await retrieveAllChunksOrdered(item.uploadId))[0].location?.spans[0].startMs).toBe(1500);
});

it("retains parser locations, including child-only slides, without inventing page numbers",()=>{
  expect(officeSpans("First Second Third",[
    {type:"page",metadata:{pageNumber:4},text:"First"},
    {type:"slide",metadata:{slideNumber:6},children:[{text:"Second"}]},
    {type:"page",text:"Third"},
  ])).toEqual([{start:0,end:5,page:4},{start:6,end:12,slide:6}]);
});

it("keeps only caption timestamps present in the input",async()=>{
  const {parseTranscriptXml}=await vi.importActual<typeof import("../lib/youtube-transcript")>("../lib/youtube-transcript");
  const spans:import("../lib/chunking").Span[]=[];
  const text=parseTranscriptXml('<text start="1.5" dur="2">Timed</text><text>Unknown</text>',spans);
  expect(text).toBe("Timed Unknown");
  expect(spans).toEqual([{start:0,end:5,startMs:1500,endMs:3500}]);
});

it("does not turn unrelated XML attributes into caption timestamps",async()=>{
  const {parseTranscriptXml}=await vi.importActual<typeof import("../lib/youtube-transcript")>("../lib/youtube-transcript");
  const spans:import("../lib/chunking").Span[]=[];
  expect(parseTranscriptXml('<text data-start="10">First</text><p data-t="25">Second</p>',spans)).toBe("First Second");
  expect(spans).toEqual([]);
});
