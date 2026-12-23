import { Router, Response } from "express";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { retrieveRelevantChunks } from "../lib/retrieval";
import { pool } from "../db";
import { validateBody } from "../middleware/validate";
import { logger } from "../lib/logger";
import { z } from "zod";

const router = Router();

const searchSchema = z.object({
    uploadId: z.string().uuid(),
    query: z.string().min(1, "Query is required"),
});

router.post("/", requireAuth, validateBody(searchSchema), async (req: AuthRequest, res: Response) => {
    const { uploadId, query } = req.body;
    const userId = req.userId as string;

    try {
        const uploadCheck = await pool.query(
            "SELECT u.index_status FROM uploads u JOIN sources s ON u.source_id=s.id WHERE u.id=$1 AND u.user_id=$2 AND s.archived_at IS NULL",
            [uploadId, userId]
        );
        if (uploadCheck.rows.length === 0) {
            return res.status(404).json({ error: "Upload not found"});
        }
    if (uploadCheck.rows[0].index_status !== "ready") return res.status(422).json({error:"Source is not indexed yet"});
        const chunks = await retrieveRelevantChunks(uploadId, query, 5);

        return res.json({ query, results: chunks });
    } catch (err) {
        logger.error({ err }, "Search error");
        return res.status(500).json({ error: "Search failed" });
    }
});
export default router;
