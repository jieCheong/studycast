import { Router } from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth";
import { registerSource, sourceHash } from "../lib/sources";
import { endpoint } from "./library";

const router=Router();
router.post("/",requireAuth,endpoint(async(userId,req,res)=>{
  const url=new URL(z.string().url().parse(req.body?.youtubeUrl));
  const host=url.hostname.replace(/^(www|m)\./,"");
  const videoId=host==="youtu.be" ? url.pathname.slice(1) :
    host==="youtube.com" ? (url.pathname==="/watch" ? url.searchParams.get("v") : url.pathname.match(/^\/(?:embed|shorts)\/([\w-]{11})/)?.[1]) : null;
  if (!videoId || !/^[\w-]{11}$/.test(videoId)) return res.status(400).json({error:"Invalid YouTube video"});
  const item=await registerSource(userId,{filename:"YouTube: "+videoId,videoId,kind:"youtube",
    inputHash:sourceHash("youtube:"+videoId),sourceId:z.string().uuid().optional().parse(req.body.sourceId)});
  res.status(item.reused?200:201).json(item);
}));
export default router;
