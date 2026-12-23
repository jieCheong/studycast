import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Queue, Worker } from "bullmq";
import type { PipelineJobData } from "../lib/queue";
import { pool } from "../db";
import { submitJob, dispatchDue, maxAttempts, retryDelay } from "../lib/jobs";
import { runPipelineJob } from "../lib/pipeline";
import { generateEmbedding, openai } from "../lib/openai";
import { s3 } from "../lib/s3";
import { chunkTextForEmbedding } from "../lib/chunking";

const source = "A stable merge preserves equal elements in their original order. ".repeat(42);
const vector = Array(1536).fill(0.01);
const chat = openai.chat.completions.create as unknown as ReturnType<typeof vi.fn>;
const speech = openai.audio.speech.create as unknown as ReturnType<typeof vi.fn>;
const store = s3.send as unknown as ReturnType<typeof vi.fn>;
let userId: string, uploadId: string;
const input = () => ({uploadId, mode:"understanding" as const, length:"1", language:"English"});
const submit = (key:string) => submitJob(userId, input(), key, 2);
const job = async () => ({...input(),userId,jobId:(await submit(randomUUID())).jobId});
const state = async (id:string) => (await pool.query("SELECT * FROM jobs WHERE id=$1",[id])).rows[0];

beforeEach(async () => {
  vi.resetAllMocks();
  userId=randomUUID();
  uploadId=randomUUID();
  await pool.query("INSERT INTO users(id,email,password_hash) VALUES ($1,$2,'fixture')",[userId,userId+"@example.invalid"]);
  await pool.query("INSERT INTO uploads(id,user_id,filename,extracted_text) VALUES ($1,$2,'sort.docx',$3)",[uploadId,userId,source]);
  vi.mocked(generateEmbedding).mockResolvedValue(vector);
  chat.mockResolvedValue({choices:[{message:{content:"A stable merge."}}]});
  speech.mockResolvedValue({arrayBuffer:async()=>new Uint8Array([73,68,51]).buffer});
  store.mockResolvedValue({});
});
afterEach(async () => {await pool.query("DELETE FROM users WHERE id=$1",[userId]);});

it("serializes identical submissions and rejects key reuse for different settings",async()=>{
  const jobs=await Promise.all(Array.from({length:6},()=>submit("same")));
  expect(new Set(jobs.map(j=>j.jobId)).size).toBe(1);
  await expect(submitJob(userId,{...input(),length:"2"},"same",2)).rejects.toMatchObject({status:409});
});

it("reserves at most two slots concurrently and releases only on terminal failure",async()=>{
  const results=await Promise.allSettled(Array.from({length:6},()=>submit(randomUUID())));
  expect(results.filter(r=>r.status==="fulfilled")).toHaveLength(2);
  const {jobId}=await submit("replacement").catch(async err=>{
    expect(err.status).toBe(403);
    const first=await pool.query("SELECT id FROM jobs WHERE user_id=$1",[userId]);
    const data={...input(),userId,jobId:first.rows[0].id};
    vi.mocked(generateEmbedding).mockRejectedValueOnce(new Error("timeout"));
    await expect(runPipelineJob(data)).rejects.toThrow();
    await expect(submit("replacement")).rejects.toMatchObject({status:403});
    vi.mocked(generateEmbedding).mockRejectedValueOnce(Object.assign(new Error("invalid"),{status:400}));
    await expect(runPipelineJob(data)).rejects.toThrow();
    expect((await state(data.jobId)).status).toBe("failed");
    return submit("replacement");
  });
  expect(jobId).toBeTruthy();
});

it("resumes a partial index and serializes duplicate deliveries",async()=>{
  const data=await job();
  vi.mocked(generateEmbedding).mockResolvedValueOnce(vector).mockRejectedValueOnce(new Error("timeout"));
  await expect(runPipelineJob(data)).rejects.toThrow();
  expect(await state(data.jobId)).toMatchObject({status:"retrying",stage:"embedding"});
  const results=await Promise.all([runPipelineJob(data),runPipelineJob(data)]);
  expect(results[0]).toEqual(results[1]);
  expect(generateEmbedding).toHaveBeenCalledTimes(chunkTextForEmbedding(source).length+1);
  expect(chat).toHaveBeenCalledTimes(1);
  expect(store).toHaveBeenCalledTimes(1);
  expect(await state(data.jobId)).toMatchObject({status:"complete",progress:100});
  expect((await pool.query("SELECT id FROM outputs WHERE job_id=$1",[data.jobId])).rowCount).toBe(1);
});

it("reuses speech and script after storage failure and tolerates lost progress notifications",async()=>{
  const data=await job();
  store.mockRejectedValueOnce(new Error("offline"));
  await expect(runPipelineJob(data)).rejects.toThrow();
  expect((await state(data.jobId)).status).toBe("retrying");
  await runPipelineJob(data,async()=>{throw new Error("lost Redis");});
  expect(chat).toHaveBeenCalledTimes(1);
  expect(speech).toHaveBeenCalledTimes(1);
  expect(store).toHaveBeenCalledTimes(2);
  expect(chat.mock.calls[0][1]).toMatchObject({timeout:60000,maxRetries:0});
  expect(speech.mock.calls[0][1]).toMatchObject({timeout:60000,maxRetries:0});
  expect((await state(data.jobId)).status).toBe("complete");
});

it("bounds retries and never reopens exhausted jobs",async()=>{
  const data=await job();
  store.mockRejectedValue(new Error("provider detail"));
  for (const status of ["retrying","retrying","failed","failed"]) {
    await expect(runPipelineJob(data)).rejects.toThrow();
    expect((await state(data.jobId)).status).toBe(status);
  }
  expect(store).toHaveBeenCalledTimes(3);
  expect((await state(data.jobId)).error_message).not.toContain("provider detail");
});

it("recovers dispatch after Redis failure, delivery loss and an interrupted worker",async()=>{
  const data=await job();
  const due=()=>pool.query("UPDATE jobs SET dispatch_at=now() WHERE id=$1",[data.jobId]);
  const unavailable=vi.fn().mockRejectedValue(new Error("offline"));
  await dispatchDue(unavailable,userId);
  expect(unavailable).toHaveBeenCalledOnce();
  expect((await state(data.jobId)).status).toBe("queued");
  const url = new URL(process.env.REDIS_URL!);
  const connection = {host:url.hostname,port:Number(url.port),db:Number(url.pathname.slice(1))};
  const queue=new Queue("test-"+userId,{connection});
  try {
    const publish=async (payload:PipelineJobData)=>{
      await queue.add("process-pipeline",payload,{jobId:payload.jobId});
    };
    await due();
    await dispatchDue(publish,userId);
    await due();
    await dispatchDue(publish,userId);
    expect(await queue.getWaitingCount()).toBe(1);
    const item=await queue.getJob(data.jobId);
    expect(item?.data).toMatchObject(data);
    await item!.remove();
    await pool.query("UPDATE jobs SET status='processing',attempt_count=1,dispatch_at=now() WHERE id=$1",[data.jobId]);
    await dispatchDue(publish,userId);
    const recovered=await queue.getJob(data.jobId);
    await runPipelineJob(recovered!.data);
    expect((await state(data.jobId)).status).toBe("complete");
    await recovered!.remove();
  } finally {
    await queue.close();

  }
});

it("reclaims an actual stalled BullMQ delivery and backs off a transient upload failure",async()=>{
  const data = await job();
  const url = new URL(process.env.REDIS_URL!);
  const connection = {host:url.hostname,port:Number(url.port),db:Number(url.pathname.slice(1))};
  const name = "interruption-"+userId;
  const queue = new Queue(name,{connection});
  const interrupted = new Worker(name,async () => {
    await pool.query("UPDATE jobs SET status='processing',attempt_count=1 WHERE id=$1",[data.jobId]);
    // Simulate a process disappearing after the durable claim, before checkpointing.
    return new Promise<void>(()=>{});
  },{connection,lockDuration:500,stalledInterval:250});
  let replacement: Worker | undefined;
  try {
    await queue.add("process-pipeline",data,{
      jobId:data.jobId,attempts:maxAttempts,backoff:{type:"exponential",delay:retryDelay},
      removeOnComplete:true,removeOnFail:true,
    });
    await vi.waitFor(async()=>expect((await state(data.jobId)).attempt_count).toBe(1),{timeout:3000});
    const started=performance.now();
    await interrupted.close(true);
    store.mockRejectedValueOnce(new Error("timeout"));
    replacement = new Worker(name,async task=>runPipelineJob(task.data),{connection,stalledInterval:250});
    await vi.waitFor(async()=>expect((await state(data.jobId)).status).toBe("retrying"),{timeout:5000});
    await vi.waitFor(async()=>expect((await state(data.jobId)).status).toBe("complete"),{timeout:6000});
    console.log("OFFLINE recovery ms",Math.round(performance.now()-started));
    expect((await state(data.jobId)).attempt_count).toBe(3);
    expect(store).toHaveBeenCalledTimes(2);
    expect(speech).toHaveBeenCalledOnce();
  } finally {
    await interrupted.close(true);
    await replacement?.close();
    await queue.close();
  }
},20000);

it("measures bounded mocked audio pipeline concurrency with canonical outputs",async()=>{
  const items:PipelineJobData[]=[]
  for(let i=0;i<8;i++){
    const id=randomUUID()
    await pool.query("INSERT INTO uploads(id,user_id,filename,extracted_text) VALUES($1,$2,'lesson.txt',$3)",[id,userId,source+i])
    const settings={...input(),uploadId:id}
    const submitted=await submitJob(userId,settings,randomUUID(),8)
    items.push({...settings,userId,jobId:submitted.jobId})
  }
  const started=performance.now()
  for(let i=0;i<items.length;i+=4){
    await Promise.all(items.slice(i,i+4).map(item=>runPipelineJob(item)))
  }
  const elapsed=performance.now()-started
  expect((await pool.query("SELECT FROM jobs j JOIN outputs o ON o.job_id=j.id WHERE j.user_id=$1 AND j.status='complete' AND o.pending_audio IS NULL",[userId])).rowCount).toBe(8)
  expect(speech).toHaveBeenCalledTimes(8)
  console.log("OFFLINE pipeline",JSON.stringify({jobs:8,concurrency:4,ms:elapsed,jobsPerSecond:8000/elapsed}))
},30000)
