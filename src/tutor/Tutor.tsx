import { Link } from "react-router-dom";
const Lesson = lazy(() => import("../audio/Lesson"));
import type { Action } from "../../backend/src/visual/schema";
import { lazy, Suspense } from "react";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUp,
  BookOpen,
  Copy,
  MessageCircle,
  Pencil,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import { motion } from "framer-motion";
import { Modal } from "@/library/Forms";
import type { SourceVersion } from "@/lib/api";
import { clock } from "@/audio/signal";
import { client, type Citation, type Passage, type Turn } from "./client";
import "./tutor.css";

const Canvas = lazy(() => import("../visual/Canvas"));
function Blocks({
  blocks,
  open,
}: {
  blocks: Passage[];
  open: (c: Citation) => void;
}) {
  return (
    <>
      {blocks.map(({ text, citation }, i) => (
        <motion.p key={i} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {text}{" "}
          <button
            className="ref"
            aria-label={"Citation " + (i + 1) + " · " + citation.filename}
            onClick={() => open(citation)}
          >
            {i + 1}
          </button>
        </motion.p>
      ))}
    </>
  );
}
function Reply({
  listen,
  turn,
  open,
  launch,
  visualize,
  busy,
}: {
  listen: () => void;
  launch: () => void;
  visualize: () => void;
  busy: boolean;
  turn: Turn;
  open: (c: Citation) => void;
}) {
  const [label, set] = useState("Copy");
  const answer = turn.answer;
  async function copy() {
    const value =
      answer.kind === "grounded"
        ? answer.blocks
            .map(
              (b) =>
                b.text +
                " (" +
                b.citation.filename +
                ", v" +
                b.citation.version +
                ")",
            )
            .join("\n")
        : answer.message;
    try {
      await navigator.clipboard.writeText(value);
      set("Copied");
    } catch {
      set("Select text to copy");
    }
  }
  return (
    <article>
      <div className="question">{turn.question}</div>
      {answer.kind === "grounded" ? (
        <Blocks blocks={answer.blocks} open={open} />
      ) : (
        <p>{answer.message}</p>
      )}
      <div>
        {answer.guides?.map((g) => (
          <p key={g.name}>
            <strong className="capitalize">{g.name}</strong> · {g.text}{" "}
            <Link className="link" to={"?view=" + g.target}>
              Open {g.target}
            </Link>
          </p>
        ))}
      </div>
      <div className="row flex-wrap">
        {answer.kind === "grounded" && (
          <button className="link" disabled={busy} onClick={listen}>
            {answer.lesson ? "Play lesson" : "Listen"}
          </button>
        )}
        {answer.kind === "grounded" &&
          (answer.visual ? (
            <button className="btn secondary" onClick={launch}>
              Open visualization
            </button>
          ) : (
            <button className="link" disabled={busy} onClick={visualize}>
              Visualize this
            </button>
          ))}
        <button className="row copy" onClick={copy}>
          <Copy />
          {label}
        </button>
      </div>
    </article>
  );
}
export default function Tutor({
  initial,
  course,
  uid,
  sources,
}: {
  initial?: { text: string; ids: string[] };
  course: string;
  uid: string;
  sources: SourceVersion[];
}) {
  const [lesson, listen] = useState<Turn>();
  const api = client(course),
    cache = useQueryClient(),
    key = ["tutor", uid, course],
    storage = key.join(".");
  const list = useQuery({ queryKey: key, queryFn: api.list });
  const chats = list.data?.conversations ?? [];
  const [selected, select] = useState(() => localStorage.getItem(storage));
  const chat = chats.find((c) => c.id === selected) ?? chats[0];
  const historyKey = [...key, chat?.id];
  const history = useQuery({
    queryKey: historyKey,
    enabled: !!chat,
    queryFn: () => api.history(chat.id),
  });
  const [draft, write] = useState(initial?.text ?? ""),
    [filters, filter] = useState<string[]>(initial?.ids ?? []),
    [citation, open] = useState<Citation>(),
    [error, fail] = useState("");
  const [stage, setStage] = useState(""),
    [question, ask] = useState(""),
    [partial, show] = useState<Passage[]>([]);
  const [editing, edit] = useState<"new" | "rename" | "delete">(),
    [title, name] = useState(""),
    [saving, save] = useState(false);
  const control = useRef<AbortController>(),
    log = useRef<HTMLDivElement>();
  const ready = sources.filter(
    (s) =>
      s.status === "ready" &&
      !sources.some((v) => v.sourceId === s.sourceId && v.version > s.version),
  );
  const busy = !!stage || saving;
  useEffect(() => () => control.current?.abort(), []);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [history.data, partial, stage]);
  function choose(id: string) {
    select(id);
    localStorage.setItem(storage, id);
    write("");
    fail("");
    filter([]);
  }
  async function manage() {
    save(true);
    fail("");
    try {
      if (editing === "delete") {
        await api.remove(chat.id);
        choose("");
        cache.removeQueries({ queryKey: historyKey });
      } else
        choose(
          (
            await api.save(
              title.trim(),
              editing === "rename" ? chat.id : undefined,
            )
          ).id,
        );
      await list.refetch();
      edit(undefined);
    } catch {
      fail("Could not update conversation. Try again.");
      edit(undefined);
    } finally {
      save(false);
    }
  }
  const [canvas, launch] = useState<Turn>();
  const retry = useRef<Action>();
  async function send(action?: Action) {
    const text = action
      ? {
          visualize: "Visualize this",
          example: "Show a different example",
          explain: "Explain this step",
        }[action.intent]
      : draft.trim();
    if (!text || busy || control.current) return;
    const ctrl = new AbortController();
    control.current = ctrl;
    retry.current = action;
    const timeout = setTimeout(() => ctrl.abort("timeout"), 55000);
    setStage("Starting");
    ask(text);
    show([]);
    fail("");
    write("");
    let id = chat?.id;
    try {
      if (!id) {
        id = (await api.save(text.slice(0, 80))).id;
        select(id);
        localStorage.setItem(storage, id);
        await list.refetch();
      }
      ctrl.signal.throwIfAborted();
      const turn = await api.ask(
        id,
        text,
        filters,
        ctrl.signal,
        (e) => {
          if (e.type === "stage") setStage(e.stage);
          if (e.type === "delta") show((old) => [...old, e.block]);
        },
        action,
      );
      cache.setQueryData<{ turns: Turn[] }>([...key, id], (old) => ({
        turns: [
          ...(old?.turns ?? []).filter((t) => t.id !== turn.id),
          turn,
        ].slice(-100),
      }));
      list.refetch();
    } catch (e) {
      write(text);
      fail(
        ctrl.signal.aborted
          ? ctrl.signal.reason === "timeout"
            ? "Request timed out."
            : "Generation stopped."
          : e instanceof Error
            ? e.message
            : "Unable to answer.",
      );
      if (id) await cache.invalidateQueries({ queryKey: [...key, id] });
    } finally {
      clearTimeout(timeout);
      control.current = undefined;
      setStage("");
      show([]);
    }
  }
  const loc = citation?.location;
  const disabled =
    !ready.length ||
    !!filters.find((id) => !ready.some((s) => s.sourceId === id)) ||
    history.isError ||
    list.isError ||
    list.isPending ||
    (!!chat && history.isPending);
  return (
    <section className="tutor" aria-label="Course tutor">
      {lesson && chat && (
        <Suspense fallback={<p>Opening lesson…</p>}>
          <Lesson
            course={course}
            chat={chat.id}
            turn={lesson}
            close={() => listen(undefined)}
          />
        </Suspense>
      )}
      {canvas?.answer.kind === "grounded" && canvas.answer.visual && (
        <Suspense fallback={<p role="status">Opening visualization…</p>}>
          <Canvas
            initial={canvas.answer.visual}
            citation={canvas.answer.blocks[0].citation}
            close={() => launch(undefined)}
            follow={(args) => {
              launch(undefined);
              send({ ...args, turnId: canvas.id });
            }}
            busy={busy}
          />
        </Suspense>
      )}
      <div className="row chatbar">
        <MessageCircle />
        <select
          aria-label="Conversation history"
          disabled={busy || !chat}
          value={chat?.id ?? ""}
          onChange={(e) => choose(e.target.value)}
        >
          {!chat && <option value="">New conversation</option>}
          {chats.map((c) => (
            <option value={c.id} key={c.id}>
              {c.title}
            </option>
          ))}
        </select>
        <button
          className="icon"
          aria-label="New conversation"
          disabled={busy}
          onClick={() => {
            name("");
            edit("new");
          }}
        >
          <Plus />
        </button>
        <button
          className="icon"
          aria-label="Rename conversation"
          disabled={!chat || busy}
          onClick={() => {
            name(chat.title);
            edit("rename");
          }}
        >
          <Pencil />
        </button>
        <button
          className="icon"
          aria-label="Delete conversation"
          disabled={!chat || busy}
          onClick={() => edit("delete")}
        >
          <Trash2 />
        </button>
      </div>
      <div ref={log} className="chatlog" tabIndex={0} aria-label="Messages">
        {list.isError || history.isError ? (
          <button
            className="link"
            onClick={() => cache.invalidateQueries({ queryKey: key })}
          >
            History unavailable · Retry
          </button>
        ) : list.isPending || (chat && history.isPending) ? (
          <div className="skeleton" />
        ) : (
          !history.data?.turns.length &&
          !stage && (
            <div className="welcome">
              <BookOpen />
              <h3>
                {ready.length
                  ? "Ask about this course"
                  : "Add a ready source first"}
              </h3>
              <p>
                {ready.length
                  ? "Answers cite passages from the sources you choose."
                  : "Open Sources to check indexing or retry a failed upload."}
              </p>
            </div>
          )
        )}
        {history.data?.turns.map((turn) => (
          <Reply
            listen={() => listen(turn)}
            busy={busy}
            launch={() => launch(turn)}
            visualize={() => send({ intent: "visualize", turnId: turn.id })}
            key={turn.id}
            turn={turn}
            open={open}
          />
        ))}
        {stage && (
          <article>
            <div className="question">{question}</div>
            <Blocks blocks={partial} open={open} />
            <span role="status" className="thinking">
              {stage}…
            </span>
          </article>
        )}
      </div>
      {error && (
        <div role="alert">
          {error}{" "}
          {draft && (
            <button
              className="link"
              disabled={disabled || busy}
              onClick={() => send(retry.current)}
            >
              Retry
            </button>
          )}
        </div>
      )}
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        <details>
          <summary>
            <BookOpen />
            {filters.length
              ? filters.length + " selected"
              : "All ready sources (" + ready.length + ")"}
          </summary>
          <fieldset disabled={busy}>
            <button className="link" type="button" onClick={() => filter([])}>
              Use all ready sources
            </button>
            {ready.map((s) => (
              <label key={s.sourceId}>
                <input
                  type="checkbox"
                  checked={filters.includes(s.sourceId)}
                  onChange={(e) =>
                    filter(
                      e.target.checked
                        ? [...filters, s.sourceId]
                        : filters.filter((id) => id !== s.sourceId),
                    )
                  }
                />
                {s.filename} · v{s.version}
              </label>
            ))}
          </fieldset>
        </details>
        {filters.some((id) => !ready.some((s) => s.sourceId === id)) && (
          <small>Selected source unavailable. Update your filters.</small>
        )}
        <div className="row">
          <textarea
            disabled={busy || disabled}
            aria-label="Question"
            rows={2}
            maxLength={1800}
            placeholder="Ask a question…"
            value={draft}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                send();
              }
            }}
          />
          {stage ? (
            <button
              type="button"
              className="play"
              aria-label="Stop generation"
              onClick={() => control.current?.abort()}
            >
              <Square />
            </button>
          ) : (
            <button
              className="play"
              aria-label="Send question"
              disabled={busy || disabled || !draft.trim()}
            >
              <ArrowUp />
            </button>
          )}
        </div>
      </form>
      {editing && (
        <Modal
          title={
            editing === "delete"
              ? "Delete conversation?"
              : editing === "new"
                ? "New conversation"
                : "Rename conversation"
          }
          close={() => edit(undefined)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              manage();
            }}
          >
            {editing === "delete" ? (
              <p>
                This permanently removes this conversation and its messages.
              </p>
            ) : (
              <label>
                Title
                <input
                  value={title}
                  onChange={(e) => name(e.target.value)}
                  required
                  maxLength={120}
                />
              </label>
            )}
            <button
              className="btn"
              disabled={saving || (editing !== "delete" && !title.trim())}
            >
              {editing === "delete" ? "Delete" : "Save"}
            </button>
          </form>
        </Modal>
      )}
      {citation && (
        <Modal close={() => open(undefined)} title={citation.filename}>
          <small>
            Version {citation.version}
            {loc?.page != null && " · Page " + loc.page}
            {loc?.slide != null && " · Slide " + loc.slide}
            {loc?.section && " · " + loc.section}
            {loc?.startMs != null && " · " + clock(loc.startMs / 1000)}
          </small>
          <blockquote className="whitespace-pre-wrap border-l-2 pl-4">
            {citation.quote}
          </blockquote>
        </Modal>
      )}
    </section>
  );
}
