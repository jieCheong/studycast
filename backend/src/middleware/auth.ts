import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { pool } from "../db";
import { authSecret } from "../lib/authConfig";

export interface AuthRequest extends Request {
  userId?: string;
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = /^Bearer ([^\s]+)$/.exec(req.headers.authorization ?? "")?.[1];
  if (!token) return res.status(401).json({ error: "No token provided" });

  let claims: jwt.JwtPayload;
  try {
    const payload = jwt.verify(token, authSecret(), { algorithms: ["HS256"], maxAge: "7d" });
    if (typeof payload === "string" || typeof payload.exp !== "number" ||
        typeof payload.iat !== "number" || payload.iat > Date.now() / 1000 ||
        typeof payload.userId !== "string" || !z.string().uuid().safeParse(payload.userId).success ||
        (payload.version !== undefined && !Number.isSafeInteger(payload.version))) {
      throw new Error("Invalid claims");
    }
    claims = payload;
  } catch {
    return res.status(401).json({ error: "Invalid or expired token" });
  }

  try {
    // Existing web and Capacitor JWTs have no version and remain valid until reset.
    const result = await pool.query("SELECT auth_version FROM users WHERE id=$1", [claims.userId]);
    if (result.rows[0]?.auth_version !== (claims.version ?? 0)) {
      return res.status(401).json({ error: "Invalid or expired token" });
    }
  } catch {
    return res.status(503).json({ error: "Authentication unavailable" });
  }
  req.userId = claims.userId;
  next();
}
