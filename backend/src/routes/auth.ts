import { Router, Request, Response } from "express";
import bcrypt from "bcrypt";
import { pool } from "../db";
import jwt from "jsonwebtoken";
import { authSecret, type ResetDelivery } from "../lib/authConfig";
import { requestReset, redeemReset } from "../lib/recovery";
import { authRateLimiter, recoveryLimiter } from "../middleware/rateLimit";
import { validateBody } from "../middleware/validate";
import { logger } from "../lib/logger";
import { signupSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema } from "../schemas/auth.schema";

const accounts = Router();
const dummyHash = bcrypt.hashSync("unused login timing placeholder", 10);

accounts.post("/signup", validateBody(signupSchema),authRateLimiter, async (req: Request, res: Response) => {
    const { email, password } = req.body;

    const normalizedEmail = email.trim().toLowerCase();

    try {
        const existing = await pool.query("SELECT id FROM users WHERE email = $1", [normalizedEmail]);
        if (existing.rows.length > 0) {
            return res.status(409).json({error: "An account with this email already exists"});
        }

        // hash the password - 10 salt rounds is the standard default
        const passwordHash = await bcrypt.hash(password, 10);

        // insert the user
        const userResult = await pool.query(
            "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at",
            [normalizedEmail, passwordHash]
        );
        const newUser = userResult.rows[0];

        // auto-create the matching profile row
        await pool.query("INSERT INTO profiles (user_id) VALUES ($1)", [newUser.id]);

        return res.status(201).json({
            id: newUser.id,
            email: newUser.email,
            createdAt: newUser.created_at,
        });
    } catch {
        logger.error("Signup error");
        return res.status(500).json({error: "Something went wrong creating your account"});
    }
});

accounts.post("/login", validateBody(loginSchema), authRateLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body;

  const normalizedEmail = email.trim().toLowerCase();

  try {
    const result = await pool.query(
      "SELECT id, email, password_hash, auth_version FROM users WHERE email = $1",
      [normalizedEmail]
    );

    const user = result.rows[0];
    const passwordMatches = await bcrypt.compare(password, user?.password_hash ?? dummyHash);
    if (!user || !passwordMatches) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = jwt.sign(
      { userId: user.id, version: user.auth_version },
      authSecret(),
      { algorithm: "HS256", expiresIn: "7d" }
    );

    return res.json({
      token,
      user: { id: user.id, email: user.email },
    });
  } catch {
    logger.error("Login error");
    return res.status(500).json({ error: "Something went wrong logging in" });
  }
});

export function createAuthRouter(deliver: ResetDelivery | undefined) {
  const router = Router();
  router.use(accounts);
  router.post("/forgot-password", recoveryLimiter(), validateBody(forgotPasswordSchema), (req, res) => {
    if (!deliver) return res.status(503).json({ error: "Password recovery is unavailable" });
    // Acknowledge before lookup so delivery latency cannot identify registered accounts.
    res.json({ message: "If an account exists, you may receive a reset link shortly." });
    void requestReset(req.body.email, deliver).catch(() => logger.error("Recovery request failed"));
  });

  router.post("/reset-password", recoveryLimiter(), validateBody(resetPasswordSchema), async (req, res) => {
    try {
      if (!await redeemReset(req.body.token, req.body.newPassword)) {
        return res.status(400).json({ error: "Invalid or expired reset link" });
      }
      return res.json({ message: "Password has been reset successfully" });
    } catch {
      logger.error("Reset-password error");
      return res.status(500).json({ error: "Something went wrong" });
    }
  });
  return router;
}
