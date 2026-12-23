import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { pool } from "../db";
import { requireAuth, type AuthRequest } from "../middleware/auth";
import { ownedWrite, queueIndex } from "../lib/sources";
import { SubmissionError } from "../lib/jobs";
import { logger } from "../lib/logger";

const router=Router();
type Action=(user:string,req:Request,res:Response)=>Promise<unknown>;
export function endpoint(action:Action) {
  return async (req:AuthRequest,res:Response)=>{
    try {
      for (const id of Object.values(req.params)) z.string().uuid().parse(id);
      await action(req.userId!,req,res);
    } catch (err) {
      if (err instanceof z.ZodError) return res.status(400).json({error:"Invalid input"});
      if (err instanceof SubmissionError) return res.status(err.status).json({error:err.message});
      logger.error({err},"Source request failed");
      res.status(500).json({error:"Unable to process source request"});
    }
  };
}
function requireRow<T>(row:T | undefined):T {
  if (!row) throw new SubmissionError(404,"Resource not found");
  return row;
}
const title=z.string().trim().min(1).max(160);
router.use(["/courses","/sources"], requireAuth);

router.get("/courses",endpoint(async(user,_,res)=>{
  const result=await pool.query("SELECT id,title FROM courses WHERE user_id=$1 AND archived_at IS NULL ORDER BY created_at",[user]);
  res.json({courses:result.rows});
}));
router.post("/courses",endpoint(async(user,req,res)=>{
  const result=await pool.query("INSERT INTO courses(user_id,title) VALUES ($1,$2) RETURNING id,title",[user,title.parse(req.body?.title)]);
  res.status(201).json(result.rows[0]);
}));
router.get("/courses/:courseId",endpoint(async(user,req,res)=>{
  const result=await pool.query("SELECT id,title FROM courses WHERE user_id=$1 AND id=$2 AND archived_at IS NULL",[user,req.params.courseId]);
  res.json(requireRow(result.rows[0]));
}));
router.patch("/courses/:courseId",endpoint(async(user,req,res)=>{
  const result=await pool.query("UPDATE courses SET title=$3 WHERE user_id=$1 AND id=$2 AND archived_at IS NULL RETURNING id,title",
    [user,req.params.courseId,title.parse(req.body?.title)]);
  res.json(requireRow(result.rows[0]));
}));
router.delete("/courses/:courseId",endpoint(async(user,req,res)=>{
  await ownedWrite(user,async db=>{
    requireRow((await db.query("UPDATE courses SET archived_at=now() WHERE user_id=$1 AND id=$2 AND archived_at IS NULL RETURNING id",[user,req.params.courseId])).rows[0]);
  });
  res.sendStatus(204);
}));

const association="/courses/:courseId/sources/:sourceId";
for(const method of ["put","delete"] as const) {
  router[method](association,endpoint(async(user,req,res)=>{
    const ids=[user,req.params.courseId,req.params.sourceId];
    await ownedWrite(user,async db=>{
      requireRow((await db.query(
        `SELECT c.id FROM courses c JOIN sources s ON s.user_id=c.user_id
         WHERE c.user_id=$1 AND c.id=$2 AND s.id=$3 AND c.archived_at IS NULL AND s.archived_at IS NULL`,ids)).rows[0]);
      if(method==="put") await db.query("INSERT INTO course_sources(user_id,course_id,source_id) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING",ids);
      else await db.query("DELETE FROM course_sources WHERE user_id=$1 AND course_id=$2 AND source_id=$3",ids);
    });
    res.sendStatus(204);
  }));
}

const selection=`SELECT u.source_id AS "sourceId",u.id AS "uploadId",u.version,u.filename,u.source_kind AS kind,
 u.index_status AS status,u.index_error AS error,u.content_hash AS "contentHash",u.chunk_count AS "chunkCount",
 u.source_meta-'spans' AS metadata,u.created_at AS "createdAt",j.stage,j.progress,j.id AS "jobId",
 ARRAY(SELECT cs.course_id FROM course_sources cs JOIN courses c ON c.id=cs.course_id
   WHERE cs.source_id=u.source_id AND cs.user_id=u.user_id AND c.archived_at IS NULL) AS "courseIds"
 FROM uploads u JOIN sources s ON u.source_id=s.id
 LEFT JOIN LATERAL (SELECT id,stage,progress FROM jobs WHERE upload_id=u.id AND kind='ingest'
   AND user_id=u.user_id ORDER BY created_at DESC LIMIT 1) j ON true
 WHERE u.user_id=$1 AND s.archived_at IS NULL`;

router.get(["/sources","/courses/:courseId/sources"],endpoint(async(user,req,res)=>{
  const id=req.params.courseId;
  if(id) requireRow((await pool.query("SELECT id FROM courses WHERE user_id=$1 AND id=$2 AND archived_at IS NULL",[user,id])).rows[0]);
  const result=await pool.query(selection+` AND ($2::uuid IS NULL OR EXISTS
    (SELECT 1 FROM course_sources cs WHERE cs.source_id=u.source_id AND cs.course_id=$2 AND cs.user_id=$1))
    ORDER BY u.created_at DESC`,[user,id??null]);
  res.json({sources:result.rows});
}));
router.get("/sources/:sourceId",endpoint(async(user,req,res)=>{
  const result=await pool.query(selection+" AND u.source_id=$2 ORDER BY version DESC",[user,req.params.sourceId]);
  requireRow(result.rows[0]);
  res.json({versions:result.rows});
}));
router.get("/sources/versions/:uploadId",endpoint(async(user,req,res)=>{
  res.json(requireRow((await pool.query(selection+" AND u.id=$2",[user,req.params.uploadId])).rows[0]));
}));
router.post("/sources/versions/:uploadId/retry",endpoint(async(user,req,res)=>{
  res.status(202).json(await queueIndex(user,String(req.params.uploadId)));
}));
router.delete("/sources/:sourceId",endpoint(async(user,req,res)=>{
  await ownedWrite(user,async db=>{
    const ids=[user,req.params.sourceId];
    const active=await db.query(`SELECT 1 FROM jobs j JOIN uploads u ON j.upload_id=u.id
      WHERE u.user_id=$1 AND u.source_id=$2 AND j.status NOT IN ('complete','failed') LIMIT 1`,ids);
    if (active.rowCount) throw new SubmissionError(409,"Wait for current jobs to finish");
    requireRow((await db.query("UPDATE sources SET archived_at=now() WHERE user_id=$1 AND id=$2 AND archived_at IS NULL RETURNING id",ids)).rows[0]);
  });
  res.sendStatus(204);
}));
export default router;
