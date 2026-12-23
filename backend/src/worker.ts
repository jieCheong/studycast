import { initSentry, Sentry } from "./lib/sentry";
import { Worker } from "bullmq";
import { pool } from "./db";
import { redisConnection } from "./lib/redis";
import { PipelineJobData, pipelineQueue, publishJob } from "./lib/queue";
import { dispatchDue } from "./lib/jobs";
import { runPipelineJob } from "./lib/pipeline";
import { logger } from "./lib/logger";

initSentry();
const worker = new Worker<PipelineJobData>(
  "ai-pipeline",
  job => runPipelineJob(job.data, (step, percent) => job.updateProgress({step,percent})),
  { connection: redisConnection as unknown as import("bullmq").ConnectionOptions, concurrency: 1 }
);

worker.on("failed", job => logger.warn({jobId: job?.id}, "Pipeline attempt failed"));
worker.on("error", err => logger.error({err}, "Worker error"));
pipelineQueue.on("error", err => logger.warn({err}, "Queue unavailable"));
redisConnection.on("error", err => logger.warn({err}, "Redis unavailable"));

let dispatch: Promise<void> | undefined;
let stopping = false;
function reconcile() {
  if (stopping || dispatch || redisConnection.status !== "ready") return;
  dispatch = dispatchDue(publishJob)
    .catch(err => logger.error({err}, "Job reconciliation failed"))
    .finally(() => { dispatch = undefined; });
}
const timer = setInterval(reconcile, 1000);
redisConnection.on("ready", reconcile);
reconcile();

async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  // A disconnected broker can block close forever. Recovery uses the SQL checkpoints.
  const deadline = setTimeout(() => process.exit(1), 90000);
  deadline.unref();
  try {
    await Promise.all([worker.close(), dispatch]);
    await pipelineQueue.close();
    await redisConnection.quit();
    await pool.end();
    await Sentry.close(2000);
    clearTimeout(deadline);
  } catch (err) {
    logger.error({err}, "Worker shutdown failed");
    process.exitCode = 1;
  }
}
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
logger.info("Worker started");
