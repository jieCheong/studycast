import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { request, type Server } from "node:http";
import { once } from "node:events";
import { randomUUID, createHash } from "node:crypto";
import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import pino from "pino";
import { pool } from "../db";
import { createAuthRouter } from "../routes/auth";
import { requireAuth } from "../middleware/auth";
import { authSecret, resetDelivery } from "../lib/authConfig";
import { requestReset } from "../lib/recovery";
import { logSafety } from "../lib/logger";

const email = randomUUID() + "@example.invalid";
const id = randomUUID();
const password = "initial-fixture";
const send = vi.fn<(email: string, token: string) => Promise<void>>().mockResolvedValue(undefined);
let server: Server;

beforeAll(async () => {
  await pool.query("INSERT INTO users(id,email,password_hash) VALUES ($1,$2,$3)", [id,email,await bcrypt.hash(password, 4)]);
  const app = express();
  app.use(express.json());
  app.use("/auth", createAuthRouter(send));
  app.use("/disabled", createAuthRouter(undefined));
  app.get("/me", requireAuth, (_, res) => res.sendStatus(204));
  server = app.listen(0,"127.0.0.1");
  await once(server,"listening");
});

afterAll(async () => {
  server?.close();
  await pool.query("DELETE FROM users WHERE id=$1", [id]);
});

async function call(path: string, body?: object, bearer?: string) {
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Test server unavailable");
  const req = request({ hostname:"127.0.0.1", port:address.port, path, method: body ? "POST" : "GET",
    headers: { "content-type":"application/json", ...(bearer ? {authorization:"Bearer " + bearer} : {}) } });
  req.end(body && JSON.stringify(body));
  const [res] = await once(req,"response");
  let text = "";
  for await (const chunk of res) text += chunk;
  return { status: res.statusCode, body: text ? JSON.parse(text) : null };
}

const forgot = (address = email) => call("/auth/forgot-password", {email:address});
const reset = (token: string) => call("/auth/reset-password", {token,newPassword:"updated-fixture"});
async function issue() {
  const count = send.mock.calls.length;
  const response = await forgot();
  await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(count + 1));
  return {response, token:send.mock.calls[count][1]};
}

describe("recovery HTTP contract", () => {
  it("does not reveal registration and replaces the previous digest", async () => {
    const missing = await forgot("missing@example.invalid");
    const first = await issue();
    expect(first.response).toEqual(missing);
    expect(first.response.status).toBe(200);
    const second = await issue();
    const row = (await pool.query("SELECT reset_digest FROM users WHERE id=$1",[id])).rows[0];
    expect(row.reset_digest).toBe(createHash("sha256").update(second.token).digest("hex"));
    expect((await reset(first.token)).status).toBe(400);
    expect((await reset("0".repeat(64))).status).toBe(400);
    await pool.query("UPDATE users SET reset_expires_at=now()-interval '1 second' WHERE id=$1",[id]);
    expect((await reset(second.token)).status).toBe(400);
  });

  it("permits one concurrent redemption, rejects replay and revokes prior JWTs", async () => {
    const legacy = jwt.sign({userId:id},authSecret(),{expiresIn:"7d"});
    expect((await call("/me",undefined,legacy)).status).toBe(204);
    const login = await call("/auth/login",{email,password});
    expect((await call("/me",undefined,login.body.token)).status).toBe(204);
    const {token} = await issue();
    const results = await Promise.all([reset(token),reset(token)]);
    expect(results.map(r => r.status).sort()).toEqual([200,400]);
    expect((await reset(token)).status).toBe(400);
    expect((await call("/me",undefined,login.body.token)).status).toBe(401);
    expect((await call("/me",undefined,legacy)).status).toBe(401);
    const next = await call("/auth/login",{email,password:"updated-fixture"});
    expect((await call("/me",undefined,next.body.token)).status).toBe(204);
  });

  it("returns the same unavailable response without delivery config", async () => {
    const disabled = (address: string) => call("/disabled/forgot-password",{email:address});
    const response = await disabled(email);
    expect(response.status).toBe(503);
    expect(response).toEqual(await disabled("missing@example.invalid"));
  });

  it("rejects absent, malformed, expired, wrong algorithm and unbounded tokens", async () => {
    const key = authSecret();
    for (const token of [undefined,"invalid",jwt.sign({userId:id},key,{expiresIn:-1}),
      jwt.sign({userId:id},key,{algorithm:"HS384", expiresIn:60}),jwt.sign({userId:id},key),
      jwt.sign({userId:"wrong"},key,{expiresIn:60})]) {
      expect((await call("/me",undefined,token)).status).toBe(401);
    }
  });

  it("discards a failed delivery without exposing provider errors", async () => {
    await expect(requestReset(email, async () => { throw new Error("provider details"); }))
      .rejects.toThrow(/^Reset delivery failed$/);
    const result = await pool.query("SELECT reset_digest,reset_expires_at FROM users WHERE id=$1",[id]);
    expect(result.rows[0]).toEqual({reset_digest:null,reset_expires_at:null});
  });

  it("does not revoke a replacement when an older delivery fails", async () => {
    const replacement = vi.fn<(email: string, token: string) => Promise<void>>().mockResolvedValue(undefined);
    await expect(requestReset(email, async () => {
      await requestReset(email, replacement);
      throw new Error("delayed failure");
    })).rejects.toThrow("Reset delivery failed");
    const row = (await pool.query("SELECT reset_digest FROM users WHERE id=$1",[id])).rows[0];
    expect(row.reset_digest).toBe(createHash("sha256").update(replacement.mock.calls[0][1]).digest("hex"));
  });

  it("limits even malformed reset attempts", async () => {
    const results = await Promise.all(Array.from({length:11},()=>reset("bad")));
    expect(results.some(r=>r.status===429)).toBe(true);
  });
});

it("rejects weak signing keys and unsafe mail configuration", () => {
  expect(() => authSecret({})).toThrow();
  expect(() => authSecret({JWT_SECRET:"short"})).toThrow();
  expect(resetDelivery({})).toBeUndefined();
  expect(() => resetDelivery({RESET_MAIL_URL:"http://example.invalid"})).toThrow();
});

it("uses a fragment on the configured origin and a mocked HTTPS gateway", async () => {
  vi.mocked(fetch).mockResolvedValueOnce({ok:true} as Response);
  const deliver = resetDelivery({RESET_MAIL_URL:"https://mail.invalid/send",RESET_MAIL_KEY:"fixture",RESET_APP_ORIGIN:"https://app.invalid"});
  await deliver!(email,"sample");
  const calls = vi.mocked(fetch).mock.calls;
  const options = calls[calls.length - 1]?.[1];
  expect(options?.redirect).toBe("error");
  expect(JSON.parse(String(options?.body)).resetUrl).toBe("https://app.invalid/reset-password#token=sample");
});

it("redacts credentials, URLs and request data in Pino output", () => {
  let output = "";
  const log = pino(logSafety,{write: line => {output += line;}});
  log.info({token:"private",password:"private",email:"private",resetUrl:"private",
    req:{method:"POST",headers:{authorization:"private"},url:"/?token=private",body:{newPassword:"private"}},
    err:new Error("private")},"safe");
  expect(output).toContain("safe");
  expect(output).not.toContain("private");
});
