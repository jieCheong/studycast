import type { PoolClient } from "pg";
import { UnrecoverableError } from "bullmq";
import { GetObjectCommand } from "@aws-sdk/client-s3";
import { s3, BUCKET_NAME } from "./s3";
import { fetchYouTubeTranscript } from "./youtube-transcript";
import { generateEmbedding, transcribeVideoAudio } from "./openai";
import { splitSource, type Span } from "./chunking";
import { indexVersion, limit, sourceHash } from "./sources";

export class SourceError extends UnrecoverableError {}
type Progress = (stage:string,percent:number)=>Promise<void>;

async function extract(row:Record<string,string>,spans:Span[]) {
  const videoId=row.video_id ?? (!row.file_path && /^YouTube: ([\w-]{11})$/.exec(row.filename)?.[1]);
  if (videoId) return fetchYouTubeTranscript(videoId,undefined,spans);
  if (!row.file_path) throw new SourceError("Original unavailable. Upload a complete version.");
  const max=limit("SOURCE_MAX_BYTES",25*1024*1024);
  const response=await s3.send(new GetObjectCommand({Bucket:BUCKET_NAME,Key:row.file_path}));
  if (!response.Body) throw new Error("Missing object body");
  const buffers:Buffer[]=[];
  let bytes=0;
  for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
    bytes+=chunk.length;
    if (bytes>max) throw new SourceError("Source exceeds byte limit: "+max);
    buffers.push(Buffer.from(chunk));
  }
  const buffer=Buffer.concat(buffers);
  if (row.source_kind==="video" || (row.source_kind==="legacy" && /\.(mp4|mov|webm)$/i.test(row.filename))) {
    return transcribeVideoAudio(buffer,row.filename,spans);
  }
  const { OfficeParser }=await import("officeparser");
  const ast=await OfficeParser.parseOffice(buffer);
  const text=(await ast.to("text")).value;
  spans.push(...officeSpans(text,ast.content));
  return text;
}

// Some slide nodes only expose text through their children. Match parser
// strings in reading order against the actual export, without estimating offsets.
type NodeText = {text?:string; children?:NodeText[]};
export function officeSpans(text:string,nodes:ReadonlyArray<NodeText & {
  type:string; metadata?:unknown;
}>) {
  const spans:Span[]=[];
  let cursor=0;
  let section:Span | undefined;
  function locate(node:NodeText):number | undefined {
    const value=node.text?.trim();
    const start=value ? text.indexOf(value,cursor) : -1;
    if (start>=0 && value) {
      cursor=start+value.length;
      return start;
    }
    let first:number | undefined;
    for (const child of node.children ?? []) {
      const match=locate(child);
      first ??= match;
    }
    return first;
  }
  for (const node of nodes) {
    const start=locate(node);
    if (start===undefined) continue;
    const meta=node.metadata as {pageNumber?:number;slideNumber?:number} | undefined;
    const value=text.slice(start,cursor);
    if (node.type==="heading") {
      if (section) section.end=start;
      section={start,end:text.length,section:value};
      spans.push(section);
    } else if (node.type==="page" && meta?.pageNumber!=null) {
      spans.push({start,end:cursor,page:meta.pageNumber});
    } else if (node.type==="slide" && meta?.slideNumber!=null) {
      spans.push({start,end:cursor,slide:meta.slideNumber});
    }
  }
  return spans;
}

export async function ensureIndex(db:PoolClient,uploadId:string,userId:string,progress:Progress,standalone:boolean) {
  const row=(await db.query(
    `SELECT u.*,source_meta->>'videoId' AS video_id FROM uploads u JOIN sources s ON u.source_id=s.id
     WHERE u.id=$1 AND u.user_id=$2 AND s.archived_at IS NULL`,[uploadId,userId])).rows[0];
  if (!row) throw new SourceError("Source unavailable");
  if (row.index_status==="ready" && row.index_version===indexVersion) {
    const chunks=await db.query(
      "SELECT chunk_text FROM chunks WHERE upload_id=$1 AND user_id=$2 AND index_version=$3 AND chunk_index>=0 AND chunk_index<$4 ORDER BY chunk_index",
      [uploadId,userId,indexVersion,row.chunk_count]);
    if (chunks.rowCount===row.chunk_count && chunks.rowCount) return chunks.rows.map(c=>String(c.chunk_text));
  }
  if (!standalone && row.index_status==="failed") throw new SourceError("Retry source indexing first");
  await db.query("UPDATE uploads SET index_status='indexing',index_error=NULL WHERE id=$1",[uploadId]);
  await progress("extracting",10);
  let text:string=row.extracted_text;
  const spans:Span[]=row.source_meta.spans ?? [];
  // Historical extractions at the old cap cannot establish complete coverage.
  if (!text || (row.source_kind==="legacy" && !row.source_meta.extracted && (text.length>=50000 || row.file_path || row.video_id))) {
    spans.length=0;
    text=await extract(row,spans);
  }
  const max=limit("SOURCE_MAX_CHARS",500000);
  if (text.length>max) throw new SourceError("Source exceeds character limit: "+max);
  if (!text.trim()) throw new SourceError("No readable text found");
  const hash=sourceHash(text);
  const parts=splitSource(text,spans);
  const maxChunks=limit("SOURCE_MAX_CHUNKS",2000);
  if (parts.length>maxChunks) throw new SourceError("Source exceeds chunk limit: "+maxChunks);
  await db.query(
    `UPDATE uploads SET extracted_text=$2,content_hash=$3,source_meta=source_meta || $4::jsonb,
      index_version=$5,chunk_count=$6 WHERE id=$1`,
    [uploadId,text,hash,{spans,extracted:true},indexVersion,parts.length]);
  await progress("embedding",25);
  const existing=await db.query(
    "SELECT chunk_index,chunk_text FROM chunks WHERE upload_id=$1 AND user_id=$2 AND index_version=$3",
    [uploadId,userId,indexVersion]);
  const saved=new Map(existing.rows.map(c=>[c.chunk_index,c.chunk_text]));
  const reusable=await db.query(
    `SELECT u.id FROM uploads u JOIN sources s ON s.id=u.source_id
     WHERE u.user_id=$1 AND u.content_hash=$2 AND u.index_version=$3 AND u.index_status='ready'
       AND s.archived_at IS NULL LIMIT 1`,[userId,hash,indexVersion]);
  for (let i=0;i<parts.length;i++) {
    const {text:value,start,end,spans:locations}=parts[i];
    if (saved.get(i)===value) continue;
    let vector:string | undefined;
    if (reusable.rowCount) {
      const cached=await db.query(
        "SELECT embedding::text AS vector FROM chunks WHERE upload_id=$1 AND user_id=$2 AND chunk_index=$3 AND chunk_text=$4 AND index_version=$5",
        [reusable.rows[0].id,userId,i,value,indexVersion]);
      vector=cached.rows[0]?.vector;
    }
    vector ??= JSON.stringify(await generateEmbedding(value));
    await db.query(
      `INSERT INTO chunks(upload_id,user_id,chunk_index,chunk_text,embedding,location,index_version)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT(upload_id,chunk_index) DO UPDATE SET chunk_text=EXCLUDED.chunk_text,
       embedding=EXCLUDED.embedding,user_id=EXCLUDED.user_id,location=EXCLUDED.location,index_version=EXCLUDED.index_version`,
      [uploadId,userId,i,value,vector,{start,end,spans:locations},indexVersion]);
    await progress("embedding",25+Math.floor((standalone?74:14)*(i+1)/parts.length));
  }
  const published=await db.query(
    `UPDATE uploads SET index_status='ready',index_error=NULL WHERE id=$1 AND user_id=$2 AND
       chunk_count=(SELECT count(*) FROM chunks WHERE upload_id=$1 AND user_id=$2 AND index_version=$3
        AND chunk_index>=0 AND chunk_index<uploads.chunk_count)`,[uploadId,userId,indexVersion]);
  if (!published.rowCount) throw new Error("Index incomplete");
  return parts.map(p=>p.text);
}
