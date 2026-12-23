type Environment = Record<string, string | undefined>;

export function authSecret(env: Environment = process.env): string {
  const secret = env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret.trim()) < 32 ||
      (env.NODE_ENV !== "test" && secret.startsWith("disposable-test-only"))) {
    throw new Error("Configure JWT_SECRET with at least 32 random bytes");
  }
  return secret;
}

export type ResetDelivery = (email: string, token: string) => Promise<void>;

export function resetDelivery(env: Environment = process.env): ResetDelivery | undefined {
  const { RESET_APP_ORIGIN: origin, RESET_MAIL_URL: endpoint, RESET_MAIL_KEY: key } = env;
  if (!origin && !endpoint && !key) return undefined;
  const invalid = new Error("Invalid reset mail configuration");
  if (!origin || !endpoint || !key?.trim()) throw invalid;
  try {
    const app = new URL(origin);
    const mail = new URL(endpoint);
    if (app.protocol !== "https:" || app.origin !== origin || mail.protocol !== "https:" ||
        mail.username || mail.password || mail.search || mail.hash) throw invalid;
  } catch {
    throw invalid;
  }
  return async (email, token) => {
    const resetUrl = origin + "/reset-password#token=" + encodeURIComponent(token);
    const result = await fetch(endpoint, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(10000),
      headers: { Authorization: "Bearer " + key, "Content-Type": "application/json" },
      body: JSON.stringify({ to: email, resetUrl }),
    });
    if (!result.ok) throw new Error("Reset mail delivery failed");
  };
}
