import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { motion, useReducedMotion } from "framer-motion";
import {
  BookOpen,
  Headphones,
  Maximize2,
  Minus,
  Plus,
  Search,
  Network,
  ArrowUpRight,
} from "lucide-react";
import { request, type SourceVersion } from "@/lib/api";
import type { Lesson } from "@/library/useLibrary";
import { clock } from "@/audio/signal";
import type {
  CourseGraph,
  Concept,
  Relation,
} from "../../backend/src/graph/contract";
import { ancestors, arrange } from "./layout";
import "./graph.css";

type Props = {
  user: string;
  course: string;
  sources: SourceVersion[];
  lessons: Lesson[];
  listen: (lesson: Lesson) => void;
  ask: (text: string, ids: string[]) => void;
};
export default function KnowledgeGraph(props: Props) {
  const { course, user, sources } = props;
  const path = "/api/courses/" + course + "/graph";
  const key = [
    "graph",
    user,
    course,
    sources.map((s) => [s.uploadId, s.status, s.chunkCount]),
  ];
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => request<CourseGraph>(path, { signal }),
    retry: false,
  });
  const [running, set] = useState(false),
    [error, fail] = useState("");
  const control = useRef<AbortController>();
  const revision = JSON.stringify(key);
  useEffect(() => () => control.current?.abort(), [revision]);
  const graph = query.data;
  async function update() {
    if (control.current || !graph) return;
    const ctrl = new AbortController();
    control.current = ctrl;
    set(true);
    fail("");
    try {
      await cache.cancelQueries({ queryKey: key });
      let left = graph.pending;
      for (let i = 0; i < Math.ceil(graph.pending / 5) && left; i++) {
        const next = await request<CourseGraph>(path, {
          method: "POST",
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        cache.setQueryData(key, next);
        if (next.pending >= left) break;
        left = next.pending;
      }
    } catch (e) {
      if (!ctrl.signal.aborted)
        fail(e instanceof Error ? e.message : "Update failed.");
    } finally {
      control.current = undefined;
      set(false);
      cache.invalidateQueries({ queryKey: key });
    }
  }
  if (query.isPending)
    return (
      <div className="skeleton" role="status" aria-label="Loading concepts" />
    );
  if (query.isError)
    return (
      <div role="alert">
        {query.error.message}{" "}
        <button className="link" onClick={() => query.refetch()}>
          Retry
        </button>
      </div>
    );
  return (
    <section className="knowledge">
      {error && <p role="alert">{error}</p>}
      {!!graph.pending && (
        <div className="between graphNotice">
          <div>
            <b>
              {running
                ? "Extracting concepts…"
                : graph.nodes.length
                  ? "New evidence available"
                  : "Create a course map"}
            </b>
            <small>
              {graph.total - graph.pending} of {graph.total} indexed passages
              mapped ·{" "}
              {running
                ? "Updates are saved in batches"
                : "Uses AI on unmapped passages"}
            </small>
          </div>
          {running ? (
            <button
              className="btn secondary"
              onClick={() => control.current?.abort()}
            >
              Stop
            </button>
          ) : (
            <button className="btn" onClick={update}>
              {error
                ? "Retry"
                : graph.nodes.length
                  ? "Update graph"
                  : "Build graph"}
            </button>
          )}
        </div>
      )}
      {graph.nodes.length ? (
        <Explorer {...props} graph={graph} />
      ) : (
        !graph.pending && (
          <div className="empty">
            <Network />
            <h3>
              {graph.total
                ? "No supported concepts found"
                : "No indexed sources yet"}
            </h3>
            {graph.total
              ? "Add more course material to extend this graph."
              : "Check the Sources tab for processing status."}
          </div>
        )
      )}
    </section>
  );
}

export function Explorer({
  graph,
  ask,
  lessons,
  listen,
}: Pick<Props,"ask"|"lessons"|"listen"> & { graph: CourseGraph }) {
  const [selected, pick] = useState(""),
    [search, find] = useState(""),
    [source, filter] = useState(""),
    [kind, show] = useState("all");
  const [zoom, scale] = useState(1),
    [width, resize] = useState(560),
    [height, setHeight] = useState(465);
  const viewport = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; left: number; top: number }>();
  const reduced = useReducedMotion();
  const sources = new Map(
    graph.nodes.flatMap((n) =>
      n.citations.map(
        (c) => [c.uploadId, c.filename + " · v" + c.version] as const,
      ),
    ),
  );
  const scoped = source && sources.has(source) ? source : "";
  const visible = useMemo(() => {
    const matches = (item: Concept | Relation) =>
      !scoped || item.citations.some((c) => c.uploadId === scoped);
    const nodes = graph.nodes.filter(matches);
    const edges = graph.edges.filter(
      (e) => matches(e) && (kind === "all" || kind === e.kind),
    );
    return { nodes, edges };
  }, [graph, scoped, kind]);
  const layout = useMemo(() => arrange(visible, width < 480), [visible, width]);
  const ratio =
    Math.min(
      1.16,
      width / layout.width,
      Math.max(0.83, height / layout.height),
    ) * zoom;
  const hits = visible.nodes.filter((n) =>
    n.label.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const node = hits.find((n) => n.id === selected) ?? hits[0];
  const upstream = ancestors(node?.id, visible.edges);
  const supporting =
    node?.citations.filter((c) => !scoped || c.uploadId === scoped) ?? [];
  const ids = [...new Set(supporting.map((c) => c.sourceId))].slice(0, 50);
  const audio = lessons.filter((l) =>
    supporting.some((c) => c.uploadId === l.uploadId),
  );
  useEffect(() => {
    const view = viewport.current!;
    const observer = new ResizeObserver(() => {
      resize(view.clientWidth);
      setHeight(view.clientHeight);
    });
    observer.observe(view);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const point = layout.points.get(node?.id);
    if (!point) return;
    const view = viewport.current!;
    view.scrollTo({
      left: point.x * ratio - view.clientWidth / 2,
      top: point.y * ratio - view.clientHeight / 2,
      behavior: reduced ? "instant" : "smooth",
    });
  }, [layout, node?.id, ratio, reduced]);
  function choose(id: string) {
    find("");
    pick(id);
  }
  return (
    <>
      <div className="mapTools">
        <label>
          <Search />
          <input
            type="search"
            placeholder="Find a concept"
            aria-label="Search concepts"
            value={search}
            onChange={(e) => {
              find(e.target.value);
              pick("");
            }}
          />
        </label>
        <select
          aria-label="Graph source"
          value={scoped}
          onChange={(e) => {
            filter(e.target.value);
          }}
        >
          <option value="">All sources</option>
          {[...sources].map(([id, name]) => (
            <option value={id} key={id}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Connection type"
          value={kind}
          onChange={(e) => show(e.target.value)}
        >
          <option value="all">All connections</option>
          <option value="prerequisite">Prerequisites</option>
          <option value="related">Related</option>
        </select>
      </div>
      <div className="mapGrid">
        <div className="board">
          <div
            className="mapPort"
            tabIndex={0}
            aria-label="Concept graph. Drag or scroll to pan."
            ref={viewport}
            onPointerDown={(e) => {
              if (
                e.pointerType === "touch" ||
                (e.target as Element).closest("button")
              )
                return;
              const el = e.currentTarget;
              el.setPointerCapture(e.pointerId);
              drag.current = {
                x: e.clientX,
                y: e.clientY,
                left: el.scrollLeft,
                top: el.scrollTop,
              };
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d && e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.scrollLeft = d.left + d.x - e.clientX;
                e.currentTarget.scrollTop = d.top + d.y - e.clientY;
              }
            }}
            onLostPointerCapture={() => {
              drag.current = undefined;
            }}
          >
            <div
              className="mapExtent"
              style={{
                width: layout.width * ratio,
                height: layout.height * ratio,
              }}
            >
              <div
                className="mapPlane"
                style={{
                  width: layout.width,
                  height: layout.height,
                  transform: "scale(" + ratio + ")",
                }}
              >
                <svg
                  aria-hidden="true"
                  width={layout.width}
                  height={layout.height}
                >
                  <defs>
                    {["normal", "strong"].map((id) => (
                      <marker
                        key={id}
                        id={"head-" + id}
                        viewBox="0 0 10 10"
                        refX="9"
                        refY="5"
                        markerWidth="6"
                        markerHeight="6"
                        orient="auto"
                      >
                        <path
                          d="M0 0 L10 5 L0 10Z"
                          fill={
                            id === "strong" ? "var(--violet)" : "var(--sub)"
                          }
                        />
                      </marker>
                    ))}
                  </defs>
                  {visible.edges.map((e) => {
                    const a = layout.points.get(e.from),
                      b = layout.points.get(e.to);
                    if (!a || !b) return null;
                    const prereq = e.kind === "prerequisite";
                    const strong =
                      prereq &&
                      upstream.has(e.from) &&
                      (e.to === node?.id || upstream.has(e.to));
                    const mid = (a.y + b.y) / 2;
                    const d =
                      a.y === b.y
                        ? "M" +
                          a.x +
                          " " +
                          (a.y - 26) +
                          " Q" +
                          (a.x + b.x) / 2 +
                          " " +
                          (a.y - 78) +
                          " " +
                          b.x +
                          " " +
                          (b.y - 26)
                        : "M" +
                          a.x +
                          " " +
                          (a.y + 26) +
                          " C" +
                          a.x +
                          " " +
                          mid +
                          " " +
                          b.x +
                          " " +
                          mid +
                          " " +
                          b.x +
                          " " +
                          (b.y - 28);
                    return (
                      <motion.path
                        key={e.from + e.to + e.kind}
                        initial={reduced || !prereq ? false : { pathLength: 0 }}
                        animate={prereq ? { pathLength: 1 } : {}}
                        d={d}
                        fill="none"
                        stroke={strong ? "var(--violet)" : "var(--sub)"}
                        opacity={strong ? 1 : 0.52}
                        strokeWidth={strong ? 2.6 : 1.6}
                        strokeDasharray={prereq ? undefined : "4 5"}
                        markerEnd={
                          prereq
                            ? "url(#head-" +
                              (strong ? "strong" : "normal") +
                              ")"
                            : undefined
                        }
                      />
                    );
                  })}
                </svg>
                {visible.nodes.map((n) => {
                  const p = layout.points.get(n.id);
                  return (
                    <motion.button
                      key={n.id}
                      className={
                        "concept " + (upstream.has(n.id) ? "prior" : "")
                      }
                      aria-pressed={node?.id === n.id}
                      title={
                        n.mastery == null
                          ? n.label
                          : n.label +
                            " · Estimated mastery " +
                            Math.round(n.mastery * 100) +
                            "%"
                      }
                      initial={false}
                      animate={{
                        x: p.x - 73,
                        y: p.y - 26,
                        opacity:
                          hits.includes(n) || upstream.has(n.id) ? 1 : 0.4,
                      }}
                      onClick={() => choose(n.id)}
                    >
                      {n.label}
                      {n.mastery != null && (
                        <span className="graphEstimate">
                          {" "}
                          · {Math.round(n.mastery * 100)}% est.
                        </span>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="mapFoot between">
            <small>
              {visible.nodes.length} concepts · {visible.edges.length} links
            </small>
            <div className="row">
              <button
                aria-label="Zoom out"
                className="icon"
                disabled={zoom <= 0.75}
                onClick={() => scale(zoom - 0.25)}
              >
                <Minus />
              </button>
              <button
                className="icon"
                aria-label="Reset graph view"
                onClick={() => {
                  scale(1);
                  viewport.current?.scrollTo(0, 0);
                }}
              >
                <Maximize2 />
              </button>
              <button
                className="icon"
                aria-label="Zoom in"
                disabled={zoom >= 2}
                onClick={() => scale(zoom + 0.25)}
              >
                <Plus />
              </button>
            </div>
          </div>
        </div>
        {!node ? (
          <p role="status">No matching concepts.</p>
        ) : (
          <section className="conceptDetails" aria-label="Concept details">
            <small>Selected concept</small>
            <h2>{node.label}</h2>
            <small className="estimateText">
              {node.mastery == null
                ? "Mastery not yet estimated"
                : "Estimated mastery · " + Math.round(node.mastery * 100) + "%"}
            </small>
            <div className="mapActions">
              <button
                className="btn"
                onClick={() =>
                  ask(
                    "Explain " + node.label + " using the course sources.",
                    ids,
                  )
                }
              >
                Ask tutor <ArrowUpRight />
              </button>
              <button
                className="btn secondary"
                onClick={() =>
                  ask(
                    "Visualize " + node.label + " using the course sources.",
                    ids,
                  )
                }
              >
                Visualize
              </button>
            </div>
            {upstream.size > 0 && (
              <>
                <h3>Prerequisites</h3>
                {visible.nodes
                  .filter((n) => upstream.has(n.id))
                  .map((n) => (
                    <button
                      key={n.id}
                      className="link"
                      onClick={() => choose(n.id)}
                    >
                      {n.label}
                    </button>
                  ))}
              </>
            )}
            <h3>Source evidence</h3>
            {supporting.map((c, i) => (
              <details key={i} open={i === 0}>
                <summary>
                  <BookOpen /> {c.filename} · v{c.version}
                </summary>
                <small>
                  {c.location?.page != null && "Page " + c.location.page}{" "}
                  {c.location?.slide != null && "Slide " + c.location.slide}{" "}
                  {c.location?.section}{" "}
                  {c.location?.startMs != null &&
                    clock(c.location.startMs / 1000)}
                </small>
                <blockquote>{c.quote}</blockquote>
              </details>
            ))}
            {visible.edges
              .filter((e) => e.from === node.id || e.to === node.id)
              .map((e) => {
                const next = visible.nodes.find(
                  (n) => n.id === (e.from === node.id ? e.to : e.from),
                );
                return (
                  <details key={e.from + e.to + e.kind}>
                    <summary>
                      {e.kind === "related"
                        ? "Related to"
                        : e.from === node.id
                          ? "Prerequisite for"
                          : "Requires"}{" "}
                      {next?.label}
                    </summary>
                    {e.citations
                      .filter((c) => !scoped || c.uploadId === scoped)
                      .map((c, i) => (
                        <blockquote key={i}>
                          {c.quote}
                          <small>
                            {c.filename} · v{c.version}
                          </small>
                        </blockquote>
                      ))}
                    {next && (
                      <button className="link" onClick={() => choose(next.id)}>
                        Open {next.label}
                      </button>
                    )}
                  </details>
                );
              })}
            {audio.length > 0 && (
              <>
                <h3>Audio from these sources</h3>
                {audio.map((l) => (
                  <button
                    className="row link"
                    key={l.jobId}
                    onClick={() => listen(l)}
                  >
                    <Headphones />
                    {l.filename}
                  </button>
                ))}
              </>
            )}
          </section>
        )}
      </div>
      <small className="legend">
        Arrows point from prerequisites to dependent concepts. Dashed lines
        connect related topics.
      </small>
    </>
  );
}
