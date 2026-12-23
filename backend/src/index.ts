import dotenv from "dotenv";
dotenv.config();
import { initSentry, Sentry } from "./lib/sentry";
import { authSecret, resetDelivery } from "./lib/authConfig";
authSecret();
const deliver = resetDelivery();
initSentry();

import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import { pool } from "./db";
import { createAuthRouter } from "./routes/auth";
import { requireAuth, AuthRequest } from "./middleware/auth";
import uploadRouter from "./routes/upload";
import extractRouter from "./routes/extract";
import youtubeRouter from "./routes/youtube";
import historyRouter from "./routes/history";
import profileRouter from "./routes/profile";
import practiceRouter from "./routes/practice";
import graphRouter from "./routes/graph";
import tutorRouter from "./routes/tutor";
import libraryRouter from "./routes/library";
import jobsRouter from "./routes/jobs";
import { logger } from "./lib/logger";
import pinoHttp from "pino-http";
import searchRouter from "./routes/search";
import askRouter from "./routes/ask";


export const app = express();
const PORT = process.env.PORT || 3001;

app.set("trust proxy", 1);
app.use(cors());
app.use(express.json());
// Express's default development error handler can include malformed JSON in logs.
app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof SyntaxError) return res.status(400).json({ error: "Invalid JSON" });
  next(err);
});
app.use(pinoHttp({ logger, wrapSerializers: false }));

app.get("/health", (req: Request, res: Response) => {
    res.json({ status: "ok" });
});

app.get("/health-db", async (req: Request, res: Response) => {
    try {
        const result = await pool.query("SELECT NOW()");
        res.json({status: "ok", dbTime: result.rows[0].now});
    } catch (err) {
        logger.error({ err }, "DB health check failed");
        res.status(500).json({status:"error", message: "Database connection failed"});
    }
});

app.use("/api/auth", createAuthRouter(deliver));
app.use("/api/upload", uploadRouter);
app.use("/api/extract", extractRouter);
app.use("/api/youtube", youtubeRouter);
app.use("/api/history", historyRouter);
app.use("/api/profile", profileRouter);
app.use("/api", graphRouter);
app.use("/api", practiceRouter);
app.use("/api", tutorRouter);
app.use("/api", libraryRouter);
app.use("/api/jobs", jobsRouter);
app.use("/api/search", searchRouter);
app.use("/api/ask", askRouter);

app.get("/api/me", requireAuth, (req: AuthRequest, res) => {
  res.json({ userId: req.userId });
});

if(require.main===module){
process.on("unhandledRejection", (reason) => {
  logger.error({ err:reason }, "Unhandled promise rejection");
  Sentry.captureException(reason);
});

process.on("uncaughtException", (err) => {
  logger.error({ err }, "Uncaught exception");
  Sentry.captureException(err);
});

Sentry.setupExpressErrorHandler(app);

app.listen(PORT, () => {
    logger.info(`Server running on http://localhost:${PORT}`);
});

}
