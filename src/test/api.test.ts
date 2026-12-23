import { afterEach, expect, it, vi } from "vitest";
import { api } from "../lib/api";

afterEach(() => {
  localStorage.clear();
  vi.mocked(fetch).mockClear();
});

it("polls the relative status endpoint and sends the session bearer token", async () => {
  localStorage.setItem("authToken", "fixture");
  vi.mocked(fetch).mockResolvedValueOnce({ ok: true, json: async () => ({ status: "queued" }) } as Response);
  await expect(api.getJobStatus("sample")).resolves.toEqual({ status: "queued" });
  expect(fetch).toHaveBeenCalledWith("/api/jobs/sample/status", expect.objectContaining({
    headers: expect.objectContaining({ Authorization: "Bearer fixture" }),
  }));
});

it("surfaces API errors without contacting a real server", async () => {
  vi.mocked(fetch).mockResolvedValueOnce({ ok: false, json: async () => ({ error: "Job not found" }) } as Response);
  await expect(api.getJobStatus("missing")).rejects.toThrow("Job not found");
});
