import { validate } from "./validation";
import { useState, ReactNode } from "react";
import { UploadCloud } from "lucide-react";
import { useMutation } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { api, Course, SourceVersion } from "@/lib/api";
import type { Library } from "./useLibrary";

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="formbox max-h-[88dvh] overflow-auto">
        <DialogTitle className="pr-8 break-words">{title}</DialogTitle>
        <DialogDescription className="sr-only">{title}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
export function CourseForm({
  course,
  done,
  close,
}: {
  course?: Course;
  done: (id?: string) => void;
  close: () => void;
}) {
  const [title, set] = useState(course?.title ?? "");
  const save = useMutation({
    mutationFn: async (archive: boolean) => {
      if (archive && course) {
        await api.archive("courses", course.id);
        return;
      }
      return (await api.saveCourse(title.trim(), course?.id)).id;
    },
    onSuccess: done,
  });
  return (
    <Modal close={close} title={course ? "Manage course" : "New course"}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(false);
        }}
      >
        <label>
          Course name
          <input
            required
            maxLength={160}
            value={title}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        {save.error && <p role="alert">{save.error.message}</p>}
        <div className="between">
          <button className="btn" disabled={!title.trim() || save.isPending}>
            {course ? "Save changes" : "Create course"}
          </button>
          {course && (
            <button
              type="button"
              disabled={save.isPending}
              onClick={() =>
                confirm(
                  "Archive course? Sources and audio will stay in your library.",
                ) && save.mutate(true)
              }
            >
              Archive course
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
export function UploadForm({
  courses,
  courseId,
  version,
  done,
  close,
}: {
  courses: Course[];
  courseId?: string;
  version?: SourceVersion;
  done: (message: string) => void;
  close: () => void;
}) {
  const [course, select] = useState(courseId ?? ""),
    [file, set] = useState<File>(),
    [link, paste] = useState(""),
    [error, fail] = useState(""),
    [drag, over] = useState(false);
  function choose(files: FileList) {
    if (!files.length) return;
    const msg =
      files.length === 1 ? validate(files[0]) : "Choose one file at a time.";
    fail(msg);
    set(msg ? undefined : files[0]);
    paste("");
  }
  const upload = useMutation({
    mutationFn: async () => {
      const item = file
        ? await api.uploadFile(file, version?.sourceId)
        : await api.submitYoutubeUrl(link.trim(), version?.sourceId);
      if (course)
        try {
          await api.associate(course, item.sourceId, true);
        } catch {
          throw Error(
            "Source saved. Retry to attach it to the course, or open All sources.",
          );
        }
      return item;
    },
    onSuccess: (item) =>
      done(
        item.reused
          ? "Already in your library. Reused the existing source."
          : "Source added.",
      ),
  });
  return (
    <Modal title={version ? "Add a new version" : "Add source"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          upload.mutate();
        }}
      >
        <label
          className={"drop " + (drag ? "over" : "")}
          onDragOver={(e) => {
            e.preventDefault();
            over(true);
          }}
          onDragLeave={() => over(false)}
          onDrop={(e) => {
            e.preventDefault();
            over(false);
            choose(e.dataTransfer.files);
          }}
        >
          <UploadCloud />
          {file?.name || "Drop a file or browse"}
          <small>PDF, PPTX, DOCX, MP4, MOV or WebM · 25 MB</small>
          <input
            className="sr-only"
            type="file"
            aria-label="Source file"
            accept=".pdf,.pptx,.docx,.mp4,.mov,.webm"
            onChange={(e) => {
              choose(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
        <label>
          Or paste a YouTube link
          <input
            type="url"
            pattern="https?://(www[.]|m[.])?(youtube[.]com|youtu[.]be)/.+"
            placeholder="https://youtu.be/…"
            value={link}
            onChange={(e) => {
              paste(e.target.value);
              set(undefined);
              fail("");
            }}
          />
        </label>
        {!version && (
          <label>
            Course
            <select value={course} onChange={(e) => select(e.target.value)}>
              <option value="">Uncategorized</option>
              {courses.map((c) => (
                <option value={c.id} key={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </label>
        )}
        {(error || upload.error) && (
          <p role="alert">{error || upload.error?.message}</p>
        )}
        <button
          className="btn"
          disabled={(!file && !link.trim()) || upload.isPending}
        >
          {upload.isPending ? "Uploading…" : "Add and index"}
        </button>
      </form>
    </Modal>
  );
}
export function Settings({
  source,
  generate,
  close,
}: {
  source: SourceVersion;
  generate: Library["generate"];
  close: () => void;
}) {
  return (
    <Modal title="Generate audio" close={close}>
      <p>{source.filename}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          generate({
            uploadId: source.uploadId,
            mode: String(data.get("mode")),
            language: String(data.get("language")),
            length: String(data.get("length")),
            voice: String(data.get("voice")),
          });
          close();
        }}
      >
        <label>
          Study style
          <select name="mode">
            <option value="understanding">Understanding</option>
            <option value="memorization">Memorization</option>
          </select>
        </label>
        <label>
          Voice
          <select name="voice">
            <option value="onyx">Lecture</option>
            <option value="echo">Podcast</option>
            <option value="shimmer">Calm</option>
            <option value="nova">Energetic</option>
          </select>
        </label>
        <label>
          Language
          <select name="language">
            <option>English</option>
            <option>Korean</option>
          </select>
        </label>
        <label>
          Target length
          <select defaultValue="10" name="length">
            {[5, 10, 15, 30].map((n) => (
              <option value={n} key={n}>
                {n} minutes
              </option>
            ))}
          </select>
        </label>
        <button className="btn">Create audio</button>
      </form>
    </Modal>
  );
}
