import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "@/lib/api";
import type { Lesson } from "@/library/useLibrary";
import Player from "./Player";
export default function Studio({
  uid,
  item,
  full,
  playRequest,
}: {
  uid: string;
  item: Lesson;
  full: boolean;
  playRequest: number;
}) {
  const job = useQuery({
    queryKey: ["audio", uid, item.jobId],
    queryFn: ({ signal }) => api.getJobStatus(item.jobId, signal),
    staleTime: Infinity,
    gcTime: 0,
  });
  const url = job.data?.audioUrl;
  return (
    <section className={full ? "studio" : "dock"}>
      <div className="row">
        <img alt="" src="/summit.webp" />
        <Link to="/dashboard/studio">{item.filename}</Link>
      </div>
      {url ? (
        <Player
          key={url}
          storageKey={uid + ".time." + item.jobId}
          url={url}
          mini={!full}
          playRequest={playRequest}
          onRefresh={() => job.refetch()}
        />
      ) : job.isPending ? (
        <div className="skeleton" />
      ) : (
        <button className="link" onClick={() => job.refetch()}>
          Audio unavailable · Retry
        </button>
      )}
      {full && (
        <details open>
          <summary>Transcript</summary>
          <p>
            {job.data?.transcript ||
              (!job.isPending ? "Transcript unavailable." : "Loading…")}
          </p>
        </details>
      )}
    </section>
  );
}
