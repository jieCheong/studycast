import * as Sentry from "@sentry/node";
import dotenv from "dotenv";
import { logger } from "./logger";

dotenv.config();

export function initSentry() {
  if (!process.env.SENTRY_DSN) {
    logger.warn("SENTRY_DSN not set — error tracking disabled");
    return;
  }

  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    sendDefaultPii: false,
    beforeSend(event) {
      if (event.request?.url?.includes("/api/auth/")) return null;
      if (event.request) event.request = { method: event.request.method };
      return event;
    },
    beforeSendTransaction(event) {
      if (event.request?.url?.includes("/api/auth/") || event.transaction?.includes("/api/auth/")) return null;
      if (event.request) event.request = { method: event.request.method };
      return event;
    },
    tracesSampleRate: 0.1, // capture 10% of transactions for performance monitoring (keeps free tier usage low)
    environment: process.env.NODE_ENV === "production" ? "production" : "development",
  });
}

export { Sentry };
