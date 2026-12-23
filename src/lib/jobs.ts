import { api, ApiError } from "./api";

type Settings = { uploadId:string; mode:string; language:string; length:string; voice:string };
type Pending = Settings & { key:string; jobId?:string };
const storageKey = (userId:string) => "studycast.pending." + userId;

export function pendingJob(userId:string): Pending | null {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(userId)) ?? "null");
    if (!data || !/^[a-f0-9]{32}$/.test(data.key) ||
        !["uploadId","mode","language","length","voice"].every(field=>typeof data[field]==="string")) return null;
    return data;
  } catch { return null; }
}

export function rememberJob(userId:string, settings:Settings): Pending {
  const key = Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,"0")).join("");
  const pending = { ...settings,key };
  // Save before POST, so a lost 202 can be replayed without a second reservation.
  localStorage.setItem(storageKey(userId), JSON.stringify(pending));
  return pending;
}

function wait(ms:number, signal:AbortSignal) {
  return new Promise<void>(resolve=>{
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort",finish);
      resolve();
    };
    const timer = setTimeout(finish,ms);
    signal.addEventListener("abort",finish,{once:true});
    if (signal.aborted) finish();
  });
}

export async function followJob(userId:string, pending:Pending, signal:AbortSignal,
  report:(stage:string,progress:number)=>void) {
  const { uploadId,mode,language,length,voice,key } = pending;
  const current = () => pendingJob(userId)?.key === key;
  const forget = () => { if (current()) localStorage.removeItem(storageKey(userId)); };
  let jobId = pending.jobId;
  let delay = 2000;
  let progress = 0;
  while (!signal.aborted) {
    const request = new AbortController();
    const abort = () => request.abort();
    const timeout = setTimeout(abort,15000);
    signal.addEventListener("abort",abort,{once:true});
    let data: Awaited<ReturnType<typeof api.getJobStatus>> | undefined;
    try {
      if (!jobId) {
        jobId = (await api.createJob(uploadId,mode,language,length,voice,key,request.signal)).jobId;
        if (signal.aborted) return;
        if (current()) localStorage.setItem(storageKey(userId),JSON.stringify({...pending,jobId}));
      } else {
        data = await api.getJobStatus(jobId,request.signal);
      }
      delay = 2000;
    } catch (error) {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.status < 500 && ![408,429].includes(error.status)) {
        if (error.status !== 401) forget();
        throw error;
      }
      report("reconnecting",progress);
      delay = Math.min(delay * 2,30000);
    } finally {
      clearTimeout(timeout);
      signal.removeEventListener("abort",abort);
    }
    if (signal.aborted) return;
    if (data) {
      if (data.status === "complete" || data.status === "failed") {
        forget();
        if (data.status === "failed") throw new Error(data.errorMessage || "Generation failed");
        return data;
      }
      progress = data.progress ?? progress;
      report(data.status === "processing" ? data.stage || data.status : data.status,progress);
    } else if (jobId && delay === 2000) continue;
    await wait(delay,signal);
  }
}
