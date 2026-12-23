import pino from "pino";

const isDev = process.env.NODE_ENV !== "production";

const fields = ["authorization", "cookie", "password", "newPassword", "password_hash",
  "email", "token", "resetUrl", "reset_digest", "accessToken", "refreshToken", "secret"];

export const logSafety: pino.LoggerOptions = {
  redact: { paths: fields.flatMap(key => [key, "*." + key]), remove: true },
  serializers: {
    req: req => ({ id: req.id, method: req.method }),
    res: res => ({ statusCode: res.statusCode }),
    err: err => ({ type: err?.name ?? "Error" }),
  },
};

export const logger = pino({
  ...logSafety,
  level: process.env.LOG_LEVEL || "info",
  transport: isDev
    ? {
        target: "pino-pretty",
        options: { colorize: true, translateTime: "HH:MM:ss", ignore: "pid,hostname" },
      }
    : undefined, // production: plain JSON to stdout, ready for log aggregation tools
});
