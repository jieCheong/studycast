import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { ArrowUpRight, Play, LibraryBig, Headphones } from "lucide-react";
import type { Library, Lesson } from "./useLibrary";
import { clock } from "@/audio/signal";

export function History({
  items,
  listen,
}: {
  items: Lesson[];
  listen: (job: Lesson) => void;
}) {
  return items.length ? (
    <div>
      {items.map((item) => (
        <button
          key={item.jobId}
          className="entry w-full text-left"
          onClick={() => listen(item)}
        >
          <span className="symbol">
            <Headphones />
          </span>
          <b className="grow">{item.filename}</b>
          <small>{new Date(item.createdAt).toLocaleDateString()}</small>
          <Play />
        </button>
      ))}
    </div>
  ) : (
    <div className="empty">
      <Headphones />
      <h3>No audio yet</h3>Choose Generate audio on a ready source.
    </div>
  );
}
export default function Overview({
  data,
  uid,
  listen,
  create,
}: {
  data: Library;
  uid: string;
  listen: (job: Lesson) => void;
  create: () => void;
}) {
  const last =
    data.history.find((j) => j.jobId === localStorage.getItem(uid + ".last")) ??
    data.history[0];
  const position = last
    ? Number(localStorage.getItem(uid + ".time." + last.jobId))
    : 0;
  return (
    <>
      {last && (
        <section className="resume">
          <small>{position ? "Continue listening" : "Latest audio"}</small>
          <h2>{last.filename}</h2>
          <button className="btn" onClick={() => listen(last)}>
            <Play fill="currentColor" />
            {position ? "Resume at " + clock(position) : "Listen now"}
          </button>
        </section>
      )}
      <div className="between sectionHead">
        <h2>Courses</h2>
        <button className="link" onClick={create}>
          + New course
        </button>
      </div>
      {data.courses.length ? (
        <div className="courseGrid">
          {data.courses.map((c, i) => {
            const count = new Set(
              data.sources
                .filter((s) => s.courseIds.includes(c.id))
                .map((s) => s.sourceId),
            ).size;
            return (
              <motion.div layout key={c.id}>
                <Link className="courseTile" to={"/dashboard/courses/" + c.id}>
                  <div className={"art" + (i % 4)} />
                  <div className="between">
                    <b>{c.title}</b>
                    <ArrowUpRight />
                  </div>
                  <small>
                    {count} source{count !== 1 ? "s" : ""}
                  </small>
                </Link>
              </motion.div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <LibraryBig />
          <h3>Start your library</h3>Group related sources and audio in a
          course.
          <button className="btn" onClick={create}>
            Create a course
          </button>
        </div>
      )}
      <div className="between sectionHead">
        <h2>Recent activity</h2>
        <Link className="link" to="/dashboard/studio">
          Audio history
        </Link>
      </div>
      {[
        ...data.history.map((j) => ({
          id: j.jobId,
          title: j.filename,
          date: j.createdAt,
          label: "Audio generated",
          go: () => listen(j),
        })),
        ...data.sources.map((s) => ({
          id: s.uploadId,
          title: s.filename,
          date: s.createdAt,
          label: "Source added · " + s.status,
          go: null,
        })),
      ]
        .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
        .slice(0, 6)
        .map((x) => {
          const content = (
            <>
              <b className="grow">{x.title}</b>
              <small>{x.label}</small>
              {x.date && <small>{new Date(x.date).toLocaleDateString()}</small>}
            </>
          );
          return x.go ? (
            <button
              className="entry w-full text-left"
              key={x.id}
              onClick={x.go}
            >
              {content}
            </button>
          ) : (
            <Link key={x.id} className="entry" to="/dashboard/sources">
              {content}
            </Link>
          );
        })}
      {!last && !data.sources.length && (
        <p>Your recent uploads and lessons will appear here.</p>
      )}
    </>
  );
}
