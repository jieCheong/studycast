import { afterAll, vi } from "vitest";
import { pool } from "../db";

// Production modules call dotenv.config() at import time.
vi.mock("dotenv", () => ({ default: { config: () => ({}) } }));
vi.mock("../lib/openai", () => ({
  generateEmbedding: vi.fn(),
  transcribeVideoAudio: vi.fn(),
  openai: {
    chat: { completions: { create: vi.fn() } },
    audio: { speech: { create: vi.fn() } },
  },
}));
vi.mock("../lib/s3", () => ({ s3: { send: vi.fn() }, BUCKET_NAME: "offline" }));
vi.mock("../lib/gemini", () => ({ geminiModel: { generateContent: vi.fn() } }));
vi.mock("../lib/youtube-transcript", () => ({ fetchYouTubeTranscript: vi.fn() }));
vi.mock("../lib/sentry", () => ({ initSentry: vi.fn(), Sentry: { captureException: vi.fn(),setupExpressErrorHandler:vi.fn() } }));
vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("External test request blocked"); }));

afterAll(async () => {
  await pool.end();
});
