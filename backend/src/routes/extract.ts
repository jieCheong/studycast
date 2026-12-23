import { Router } from "express";
import { requireAuth } from "../middleware/auth";
import { extractTextSchema } from "../schemas/jobs.schema";
import { pool } from "../db";
import { queueIndex } from "../lib/sources";
import { endpoint } from "./library";

const router=Router();
router.post("/",requireAuth,endpoint(async(userId,req,res)=>{
  const {uploadId}=extractTextSchema.parse(req.body);
  const item=await queueIndex(userId,uploadId);
  if (item.status!=="ready") return res.status(202).json(item);
  const row=await pool.query("SELECT extracted_text FROM uploads WHERE id=$1 AND user_id=$2",[uploadId,userId]);
  const text=row.rows[0].extracted_text;
  res.json({text,length:text.length});
}));
export default router;
