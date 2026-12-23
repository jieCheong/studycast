import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "../db";
import { SubmissionError } from "./jobs";

export const sourceHash = (content:string | Buffer) => createHash("sha256").update(content).digest("hex");
export const indexVersion = "text-embedding-3-small:1536:cl100k-v1";
export function limit(name:string, fallback:number) {
  const value=Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < 1) throw new Error("Invalid " + name);
  return value;
}

export async function ownedWrite<T>(userId:string, work:(db:PoolClient)=>Promise<T>) {
  const db=await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[userId]);
    const result=await work(db);
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  } finally { db.release(); }
}

async function schedule(db:PoolClient,userId:string,uploadId:string) {
  const existing=await db.query(
    "SELECT id FROM jobs WHERE upload_id=$1 AND user_id=$2 AND kind='ingest' AND status NOT IN ('complete','failed')",
    [uploadId,userId]);
  if (existing.rowCount) return existing.rows[0].id as string;
  await db.query("UPDATE uploads SET index_status='queued',index_error=NULL WHERE id=$1 AND user_id=$2",[uploadId,userId]);
  const job=await db.query(
    "INSERT INTO jobs(user_id,upload_id,kind,mode,length) VALUES ($1,$2,'ingest','understanding','0') RETURNING id",
    [userId,uploadId]);
  return job.rows[0].id as string;
}

export function queueIndex(userId:string,uploadId:string) {
  return ownedWrite(userId,async db=>{
    const result=await db.query(
      `SELECT u.index_status,u.index_version FROM uploads u JOIN sources s ON s.id=u.source_id
       WHERE u.id=$1 AND u.user_id=$2 AND s.archived_at IS NULL FOR UPDATE OF u`,[uploadId,userId]);
    if (!result.rowCount) throw new SubmissionError(404,"Source version not found");
    if (result.rows[0].index_status==="ready" && result.rows[0].index_version===indexVersion) return {uploadId,status:"ready"};
    return {uploadId,jobId:await schedule(db,userId,uploadId),status:"queued"};
  });
}

type Input = {
  filename:string; kind:"document"|"video"|"youtube"; inputHash:string; sourceId?:string;
  filePath?:string; videoId?:string; size?:number; mime?:string;
};

export function registerSource(userId:string,input:Input,store?:()=>Promise<void>) {
  return ownedWrite(userId,async db=>{
    let sourceId=input.sourceId;
    if (sourceId) {
      const owned=await db.query("SELECT id FROM sources WHERE id=$1 AND user_id=$2 AND archived_at IS NULL",[sourceId,userId]);
      if (!owned.rowCount) throw new SubmissionError(404,"Source not found");
    }
    const duplicate=await db.query(
      `SELECT u.id,u.source_id,u.version,u.filename,u.index_status,u.file_path FROM uploads u JOIN sources s ON s.id=u.source_id
       WHERE u.user_id=$1 AND u.input_hash=$2 AND u.source_kind=$3 AND s.archived_at IS NULL
       AND ($4::uuid IS NULL OR u.source_id=$4) ORDER BY u.created_at DESC LIMIT 1`,
      [userId,input.inputHash,input.kind,sourceId ?? null]);
    const prior=duplicate.rows[0];
    if (prior) return {uploadId:String(prior.id),sourceId:String(prior.source_id),version:Number(prior.version),
      filename:prior.filename,filePath:prior.file_path,status:prior.index_status,reused:true};
    if (!sourceId) sourceId=(await db.query("INSERT INTO sources(user_id) VALUES ($1) RETURNING id",[userId])).rows[0].id;
    if (store) await store();
    const result=await db.query(
      `INSERT INTO uploads(user_id,source_id,version,filename,file_path,source_kind,input_hash,source_meta)
       SELECT $1,$2,coalesce(max(version),0)+1,$3,$4,$5,$6,$7 FROM uploads WHERE source_id=$2
       RETURNING id,version`,[userId,sourceId,input.filename,input.filePath,input.kind,input.inputHash,
       {videoId:input.videoId,bytes:input.size,mime:input.mime}]);
    const uploadId=String(result.rows[0].id);
    return {uploadId,sourceId:String(sourceId),version:Number(result.rows[0].version),filename:input.filename,
      filePath:input.filePath,status:"queued",jobId:await schedule(db,userId,uploadId),reused:false};
  });
}
