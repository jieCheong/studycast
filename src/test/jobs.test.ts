import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { rememberJob, followJob, pendingJob } from "@/lib/jobs";

const params = {uploadId:"source",mode:"understanding",language:"English",length:"1",voice:"echo"};
const result = {jobId:"a",status:"complete",stage:"complete",progress:100,transcript:"ready",audioUrl:"audio",errorMessage:null};

beforeEach(()=>{ vi.useFakeTimers(); localStorage.clear(); });
afterEach(()=>{ vi.useRealTimers(); vi.restoreAllMocks(); localStorage.clear(); });

it("recovers an acknowledged job after refresh and tolerates transient polling errors",async()=>{
  const pending = rememberJob("student",params);
  const create = vi.spyOn(api,"createJob").mockResolvedValue({jobId:"a",status:"queued"});
  vi.spyOn(api,"getJobStatus").mockResolvedValueOnce({...result,status:"processing",stage:"embedding",progress:28})
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(result);
  const controller = new AbortController();
  const report = vi.fn();
  const stop = followJob("student",pending,controller.signal,report);
  await vi.advanceTimersByTimeAsync(0);
  expect(pendingJob("other")).toBeNull();
  expect(pendingJob("student")?.jobId).toBe("a");
  controller.abort();
  await stop;
  const resumed = followJob("student",pendingJob("student")!,new AbortController().signal,report);
  await vi.advanceTimersByTimeAsync(10000);
  expect(await resumed).toEqual(result);
  expect(report).toHaveBeenCalledWith("embedding",28);
  expect(create).toHaveBeenCalledOnce();
  expect(pendingJob("student")).toBeNull();
});

it("replays a lost submission response with the same idempotency key",async()=>{
  const pending=rememberJob("student",params);
  const create=vi.spyOn(api,"createJob").mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({jobId:"a",status:"queued"});
  vi.spyOn(api,"getJobStatus").mockResolvedValue(result);
  const done=followJob("student",pending,new AbortController().signal,vi.fn());
  await vi.advanceTimersByTimeAsync(10000);
  expect(await done).toEqual(result);
  expect(create.mock.calls.map(args=>args[5])).toEqual([pending.key,pending.key]);
});

it("keeps retrying jobs active until a terminal response",async()=>{
  const pending=rememberJob("student",params);
  vi.spyOn(api,"createJob").mockResolvedValue({jobId:"a",status:"queued"});
  vi.spyOn(api,"getJobStatus").mockResolvedValueOnce({...result,status:"retrying",progress:70})
    .mockResolvedValueOnce({...result,status:"failed",errorMessage:"Generation failed"});
  const report=vi.fn();
  const done=followJob("student",pending,new AbortController().signal,report);
  const failed=expect(done).rejects.toThrow("Generation failed");
  await vi.advanceTimersByTimeAsync(10000);
  await failed;
  expect(report).toHaveBeenCalledWith("retrying",70);
  expect(pendingJob("student")).toBeNull();
});
