import { Router } from "express";
import multer from "multer";
import { PutObjectCommand } from "@aws-sdk/client-s3";
import { s3, BUCKET_NAME } from "../lib/s3";
import { limit, registerSource, sourceHash } from "../lib/sources";
import { endpoint } from "./library";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";


const router = Router();

const ALLOWED_MIME_TYPES = [
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation", // .pptx
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document", // .docx
  "video/mp4",
  "video/quicktime", // .mov
  "video/webm",
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: limit("SOURCE_MAX_BYTES",25*1024*1024) },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only PDF, PPTX, DOCX, MP4, MOV, and WEBM files are supported"));
    }
  },
});


router.post("/",requireAuth,(req,res,next)=>{
  upload.single("file")(req,res,err=>{
    if (err) {
      const large=err.code==="LIMIT_FILE_SIZE";
      return res.status(large?413:400).json({error:large?"Source exceeds byte limit":"Unsupported file"});
    }
    next();
  });
},endpoint(async(userId,req,res)=>{
  const file=req.file;
  if (!file) return res.status(400).json({error:"File required"});
  const inputHash=sourceHash(file.buffer);
  const filePath=userId+"/sources/"+inputHash;
  const item=await registerSource(userId,{
    filename:file.originalname,kind:file.mimetype.startsWith("video/")?"video":"document",
    inputHash,filePath,sourceId:z.string().uuid().optional().parse(req.body.sourceId),
    size:file.size,mime:file.mimetype,
  },async()=>{
    await s3.send(new PutObjectCommand({Bucket:BUCKET_NAME,Key:filePath,Body:file.buffer,ContentType:file.mimetype}),
      {abortSignal:AbortSignal.timeout(30000)});
  });
  res.status(item.reused?200:201).json(item);
}));
export default router;
