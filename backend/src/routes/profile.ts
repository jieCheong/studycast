import { dailyLimit, usageQuery } from "../lib/jobs";
import { Router, Response } from "express";
import { pool } from "../db";
import { requireAuth, AuthRequest } from "../middleware/auth";
import { logger } from "../lib/logger";

const router = Router();

router.get("/", requireAuth, async (req: AuthRequest, res: Response) => {
  const userId = req.userId as string;

  try {
    const result = await pool.query(usageQuery, [userId]);
    const freeLimit = dailyLimit();
    return res.json({ generationCount: parseInt(result.rows[0].count), freeLimit });
  } catch (err) {
    logger.error({ err }, "Profile fetch error");
    return res.status(500).json({ error: "Failed to fetch profile" });
  }
});

export default router;
