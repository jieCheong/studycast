import { maxAttempts, retryDelay } from "./jobs";
import { Queue } from "bullmq";
import { redisConnection } from "./redis";

export interface PipelineJobData {
  jobId: string; // your existing Postgres jobs.id, not BullMQ's internal id
  uploadId: string;
  userId: string;
  mode: string;
  language: string;
  length: string;
  voice?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const pipelineQueue = new Queue<PipelineJobData, any, string>("ai-pipeline", {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  connection: redisConnection as any,
  defaultJobOptions: {
    attempts: maxAttempts,
    backoff: { type: "exponential", delay: retryDelay },
    // Durable history is in PostgreSQL. Never let a retained Redis ID
    // obstruct redelivery after a crash between queue and SQL updates.
    removeOnComplete: true,
    removeOnFail: true,
  },
});

export async function publishJob(data: PipelineJobData) {
  await pipelineQueue.add("process-pipeline", data, { jobId: data.jobId });
}
