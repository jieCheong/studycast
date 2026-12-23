import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useCallback, useEffect, useState } from "react";
import { followJob, pendingJob, rememberJob } from "@/lib/jobs";

export function useLibrary(uid: string) {
  const client = useQueryClient();
  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: ["library", uid] }),
    [uid, client],
  );
  const courses = useQuery({
    queryKey: ["library", uid, "courses"],
    queryFn: api.courses,
  });
  const sources = useQuery({
    queryKey: ["library", uid, "sources"],
    queryFn: api.sources,
    refetchInterval: (q) =>
      q.state.data?.sources.some((x) =>
        ["queued", "indexing", "retrying"].includes(x.status),
      )
        ? 3000
        : false,
  });
  const history = useQuery({
    queryKey: ["library", uid, "history"],
    queryFn: api.getHistory,
  });
  const profile = useQuery({
    queryKey: ["library", uid, "profile"],
    queryFn: api.getProfile,
  });
  const [pending, set] = useState(() => pendingJob(uid));
  const [completed, ready] = useState("");
  const [progress, report] = useState<{ stage: string; percent?: number }>({
    stage: "",
  });
  const [error, fail] = useState("");
  useEffect(() => {
    if (!pending) return;
    const controller = new AbortController();
    followJob(uid, pending, controller.signal, (stage, percent) =>
      report({ stage, percent }),
    )
      .then((job) => {
        if (job && !controller.signal.aborted) {
          ready(job.jobId);
          report({ stage: "complete", percent: 100 });
          set(null);
          refresh();
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          fail(e.message);
          set(null);
          refresh();
        }
      });
    return () => controller.abort();
  }, [pending, refresh, uid]);
  function generate(options: Parameters<typeof rememberJob>[1]) {
    fail("");
    ready("");
    report({ stage: "Submitting" });
    set(pendingJob(uid) ?? rememberJob(uid, options));
  }
  const all = [courses, sources, history, profile];
  return {
    completed,
    refresh,
    courses: courses.data?.courses ?? [],
    sources: sources.data?.sources ?? [],
    history: history.data?.history ?? [],
    loading: all.some((q) => q.isPending),
    unavailable: all.some((q) => q.isError),
    generate,
    pending,
    progress,
    error,
    limited:
      !!profile.data && profile.data.generationCount >= profile.data.freeLimit,
  };
}
export type Library = ReturnType<typeof useLibrary>;
export type Lesson = Library["history"][number];
