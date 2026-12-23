import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { join } from "node:path";
import { request } from "node:http";
import { once } from "node:events";
import express from "express";
import jwt from "jsonwebtoken";
import { expect,it,vi } from "vitest";
import { pool } from "../db";
import library from "../routes/library";
import youtube from "../routes/youtube";
import jobs from "../routes/jobs";
import history from "../routes/history";
import search from "../routes/search";
import { authSecret } from "../lib/authConfig";
import { dispatchDue } from "../lib/jobs";
import { runPipelineJob } from "../lib/pipeline";
import { generateEmbedding } from "../lib/openai";
import { fetchYouTubeTranscript } from "../lib/youtube-transcript";
import { s3 } from "../lib/s3";

vi.mock("@aws-sdk/s3-request-presigner",()=>({
  getSignedUrl: vi.fn(async (...args:[unknown,{input:{Key:string}}])=>"mock://"+args[1].input.Key),
}));

it("backfills uncategorized sources without replacing historical artifacts",async()=>{
  const client=await pool.connect();
  try {
    await client.query("BEGIN");
    const schema="fixture_"+randomUUID().replace(/-/g,"");
    await client.query(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema},public;
      CREATE TABLE users(id uuid PRIMARY KEY);
      CREATE TABLE uploads(id uuid PRIMARY KEY,user_id uuid,created_at timestamptz,extracted_text text);
      CREATE TABLE jobs(id uuid PRIMARY KEY,upload_id uuid,status text);
      CREATE TABLE chunks(upload_id uuid);
      CREATE TABLE outputs(job_id uuid,transcript text,audio_url text);
      INSERT INTO users VALUES(gen_random_uuid());
      INSERT INTO uploads SELECT gen_random_uuid(),id,now(),'stored text' FROM users;
      INSERT INTO jobs SELECT gen_random_uuid(),id,'complete' FROM uploads;
      INSERT INTO outputs SELECT id,'historical script','audio/old.mp3' FROM jobs;`);
    const migration=createRequire(join(process.cwd(),"package.json"))("./migrations/1797600000002_course_sources.js");
    await migration.up({sql:(sql:string)=>client.query(sql)});
    const result=await client.query(`SELECT u.id=s.id AS stable,u.index_status,u.version,u.extracted_text,j.kind,o.transcript,o.audio_url
      FROM uploads u JOIN sources s ON u.source_id=s.id JOIN jobs j ON j.upload_id=u.id JOIN outputs o ON o.job_id=j.id
      WHERE NOT EXISTS (SELECT 1 FROM course_sources)`);
    expect(result.rows).toEqual([{stable:true,index_status:"legacy",version:1,extracted_text:"stored text",kind:"audio",
      transcript:"historical script",audio_url:"audio/old.mp3"}]);
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

it("isolates courses, versions, association, retrieval, retry, archive and dependent audio over HTTP",async()=>{
  const owner=randomUUID(),other=randomUUID();
  const app=express();
  app.use(express.json());
  app.use("/api",library);
  app.use("/api/youtube",youtube);
  app.use("/api/jobs",jobs);
  app.use("/api/history",history);
  app.use("/api/search",search);
  const server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  async function call(method:string,path:string,body?:object,userId=owner) {
    const address=server.address();
    if (!address || typeof address==="string") throw new Error("test server unavailable");
    const req=request({hostname:"127.0.0.1",port:address.port,method,path:"/api/"+path,headers:{
      "content-length":body?Buffer.byteLength(JSON.stringify(body)):0,"content-type":"application/json",authorization:"Bearer "+jwt.sign({userId},authSecret(),{expiresIn:60})}});
    req.end(body && JSON.stringify(body));
    const [res]=await once(req,"response");
    let text="";
    for await(const chunk of res) text+=chunk;
    return {status:res.statusCode,body:text?JSON.parse(text):null};
  }
  try {
    for(const id of [owner,other]) await pool.query("INSERT INTO users(id,email,password_hash) VALUES ($1,$2,'fixture')",[id,id+"@example.invalid"]);
    const course=(await call("POST","courses",{title:"History"})).body.id;
    const item=(await call("POST","youtube",{youtubeUrl:"https://youtu.be/abcdefghijk"})).body;
    const {sourceId,uploadId}=item;
    const member="courses/"+course+"/sources/"+sourceId;
    const version="sources/versions/"+uploadId;
    const settings={uploadId,mode:"understanding",length:"1",language:"English"};
    expect((await call("GET","courses/"+course)).body.title).toBe("History");
    expect((await call("PATCH","courses/"+course,{title:"Modern history"})).body.title).toBe("Modern history");
    for(const [method,path] of [["GET",version],["GET","sources/"+sourceId],["DELETE","sources/"+sourceId],
      ["PUT",member],["DELETE",member],["GET","courses/"+course],["DELETE","courses/"+course],
      ["POST",version+"/retry"],["POST","jobs"],["POST","search"]]){
      expect((await call(method,path,{...settings,query:"history"},other)).status,method+" "+path).toBe(404);
    }
    expect((await call("PUT",member)).status).toBe(204);
    expect((await call("GET","courses/"+course+"/sources")).body.sources[0].uploadId).toBe(uploadId);
    expect((await call("POST","search",{uploadId,query:"history"})).status).toBe(422);
    expect(generateEmbedding).not.toHaveBeenCalled();
    const audio=await call("POST","jobs",settings);
    expect(audio.status).toBe(202);
    expect((await call("DELETE","sources/"+sourceId)).status).toBe(409);
    const publish=vi.fn().mockResolvedValue(undefined);
    await dispatchDue(publish,owner);
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0].jobId).toBe(item.jobId);
    vi.mocked(fetchYouTubeTranscript).mockResolvedValue("Modern history uses written evidence.");
    vi.mocked(generateEmbedding).mockResolvedValue(Array(1536).fill(0.02));
    await runPipelineJob(publish.mock.calls[0][0]);
    expect((await call("GET",version)).body.status).toBe("ready");
    expect((await call("POST","search",{uploadId,query:"history"})).body.results[0].location.start).toBe(0);
    await dispatchDue(publish,owner);
    expect(publish.mock.calls[1][0].jobId).toBe(audio.body.jobId);
    await pool.query("UPDATE jobs SET status='complete' WHERE id=$1",[audio.body.jobId]);
    await pool.query("INSERT INTO outputs(job_id,transcript,audio_url) VALUES ($1,'prior script','audio/legacy.mp3')",[audio.body.jobId]);
    expect((await call("DELETE",member)).status).toBe(204);
    expect((await call("DELETE","courses/"+course)).status).toBe(204);
    expect((await call("GET",version)).body.courseIds).toEqual([]);
    expect((await call("DELETE","sources/"+sourceId)).status).toBe(204);
    expect((await call("GET",version)).status).toBe(404);
    expect((await call("GET","history")).body.history).toMatchObject([{uploadId,audioUrl:"mock://audio/legacy.mp3"}]);
    const statusPath="jobs/"+audio.body.jobId+"/status";
    expect((await call("GET",statusPath)).body).toMatchObject({status:"complete",transcript:"prior script",audioUrl:"mock://audio/legacy.mp3"});
    expect((await call("GET",statusPath,undefined,other)).status).toBe(404);
    expect((await call("GET","history",undefined,other)).body.history).toEqual([]);
    expect((await call("POST","search",{uploadId,query:"history"})).status).toBe(404);
    expect(s3.send).not.toHaveBeenCalled();
  } finally {
    server.close();
    await pool.query("DELETE FROM users WHERE id IN ($1,$2)",[owner,other]);
  }
},30000);
