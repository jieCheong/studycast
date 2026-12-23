import { motion, AnimatePresence } from "framer-motion";
import { useState } from "react";
import { ChevronDown, FileText, Headphones } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import { api, SourceVersion, Course } from "@/lib/api";
import { Modal } from "@/library/Forms";

export function Progress({
  stage,
  percent,
}: {
  stage: string;
  percent?: number;
}) {
  return (
    <div className="progressbox" role="status">
      <span>
        {stage.replace(/-/g, " ")} {percent != null && percent + "%"}
      </span>
      {percent != null && (
        <div className="rail">
          <motion.div initial={false} animate={{ width: percent + "%" }} />
        </div>
      )}
    </div>
  );
}
type Props = {
  sources: SourceVersion[];
  courses: Course[];
  limited: boolean;
  onGenerate: (s: SourceVersion) => void;
  version: (s: SourceVersion) => void;
  refresh: () => void;
};
export default function SourceLibrary({
  sources,
  courses,
  limited,
  onGenerate,
  version,
  refresh,
}: Props) {
  const [open, set] = useState("");
  const [reading, show] = useState("");
  const action = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: () => refresh(),
  });
  if (!sources.length)
    return (
      <div className="empty">
        <FileText />
        <h3>No sources yet</h3>Add a document, video or YouTube link to begin.
      </div>
    );
  return (
    <div>
      {action.error && <p role="alert">{action.error.message}</p>}
      {sources.map((s) => (
        <div key={s.uploadId} className="source">
          <div className="entry">
            <button
              className="row grow min-w-0 text-left"
              aria-expanded={open === s.uploadId}
              onClick={() => set(open === s.uploadId ? "" : s.uploadId)}
            >
              <span className="symbol">
                <FileText />
              </span>
              <span className="grow min-w-0">
                <b>{s.filename}</b>
                <small>
                  Version {s.version} · {s.status}
                  {s.status === "ready" &&
                    s.chunkCount != null &&
                    " · " + s.chunkCount + " chunks"}
                </small>
              </span>
              <ChevronDown />
            </button>
            {s.status === "ready" ? (
              <button
                className="btn secondary"
                disabled={limited || action.isPending}
                onClick={() => onGenerate(s)}
              >
                <Headphones />
                Generate audio
              </button>
            ) : ["failed", "legacy"].includes(s.status) ? (
              <button
                className="btn secondary"
                disabled={action.isPending}
                onClick={() => action.mutate(() => api.indexSource(s.uploadId))}
              >
                {s.status === "failed" ? "Retry indexing" : "Index source"}
              </button>
            ) : (
              <Progress
                stage={s.status === "retrying" ? s.status : s.stage || s.status}
                percent={s.progress}
              />
            )}
          </div>
          {s.status === "failed" && <p role="alert">{s.error}</p>}
          <AnimatePresence>
            {open === s.uploadId && (
              <motion.div
                className="overflow-hidden"
                initial={{ height: 0 }}
                animate={{ height: "auto" }}
                exit={{ height: 0 }}
              >
                <fieldset
                  disabled={action.isPending}
                  className="row flex-wrap py-4"
                >
                  {s.status === "ready" && (
                    <button
                      className="link"
                      onClick={() =>
                        action.mutate(async () =>
                          show((await api.extractText(s.uploadId)).text),
                        )
                      }
                    >
                      Read source
                    </button>
                  )}
                  <button onClick={() => version(s)}>New version</button>
                  {courses.length > 0 && (
                    <select
                      aria-label="Course membership"
                      value=""
                      onChange={(e) => {
                        const id = e.target.value;
                        if (id)
                          action.mutate(() =>
                            api.associate(
                              id,
                              s.sourceId,
                              !s.courseIds.includes(id),
                            ),
                          );
                      }}
                    >
                      <option value="">Manage courses</option>
                      {courses.map((c) => (
                        <option value={c.id} key={c.id}>
                          {s.courseIds.includes(c.id)
                            ? "Remove from "
                            : "Add to "}
                          {c.title}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    onClick={() =>
                      confirm(
                        "Archive all versions? Existing audio will be retained.",
                      ) &&
                      action.mutate(() => api.archive("sources", s.sourceId))
                    }
                  >
                    Archive source
                  </button>
                </fieldset>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
      {reading && (
        <Modal title="Source text" close={() => show("")}>
          <p className="whitespace-pre-wrap">{reading}</p>
        </Modal>
      )}
    </div>
  );
}
