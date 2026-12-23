import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { request } from "@/lib/api";
import { client, type Turn } from "../tutor/client";
import { frameAt, interrupt } from "./timing";
import { clock } from "./signal";
import { run } from "../../backend/src/visual/engine";
import { renderers } from "../visual/registry";
import type { Spec } from "../../backend/src/visual/schema";
import "../visual/canvas.css";
import "./lesson.css";

function Scene({
  spec,
  time,
  duration,
}: {
  spec: Spec;
  time: number;
  duration: number;
}) {
  const frames = useMemo(() => run(spec), [spec]);
  const index = frameAt(time, duration, frames.length);
  const View = renderers[spec.kind];
  return (
    <div className="scene">
      <View
        spec={spec}
        frame={frames[index]}
        final={frames[frames.length - 1]}
        index={index}
      />
      <small>{frames[index].note}</small>
    </div>
  );
}
type Recognition = {
  start(): void;
  abort(): void;
  onresult: (e: { results: { 0: { 0: { transcript: string } } } }) => void;
  onerror: () => void;
  onend: () => void;
};
type SpeechWindow = {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};
const speech = window as SpeechWindow;
const Voice = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;

export default function Lesson({
  course,
  chat,
  turn,
  close,
}: {
  course: string;
  chat: string;
  turn: Turn;
  close: () => void;
}) {
  const cache = useQueryClient();
  const [audio, attach] = useState<HTMLAudioElement>(null);
  const resume = useRef<() => Promise<void>>(),
    mic = useRef<Recognition>(),
    pending = useRef<AbortController>();
  const [index, select] = useState(0),
    [retry, again] = useState(0),
    [error, fail] = useState(""),
    [time, tick] = useState(0),
    [duration, measure] = useState(0);
  const [asking, ask] = useState(false),
    [question, write] = useState(""),
    [reply, set] = useState<Turn>(),
    [status, report] = useState(""),
    [spoken, speak] = useState(false),
    [hint, note] = useState("");
  const blocks = turn.answer.kind === "grounded" ? turn.answer.blocks : [];
  const block = blocks[index];
  useEffect(() => {
    const controller = new AbortController(),
      a = audio;
    if (!a) return;
    document.querySelectorAll("audio").forEach((other) => {
      if (other !== a) other.pause();
    });
    fail("");
    measure(0);
    tick(0);
    request<{ audio: string }>(
      "/api/courses/" +
        course +
        "/conversations/" +
        chat +
        "/turns/" +
        turn.id +
        "/segments",
      {
        method: "POST",
        body: JSON.stringify({ index }),
        signal: controller.signal,
      },
    )
      .then(({ audio }) => {
        if (controller.signal.aborted) return;
        a.src = "data:audio/mpeg;base64," + audio;
        a.play().catch(() => {});
      })
      .catch((e) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => {
      controller.abort();
      a.pause();
      a.removeAttribute("src");
      a.load();
    };
  }, [audio, course, chat, turn.id, index, retry]);
  useEffect(
    () => () => {
      pending.current?.abort();
      mic.current?.abort();
      window.speechSynthesis?.cancel();
    },
    [],
  );
  function listen() {
    try {
      const input = new Voice();
      mic.current = input;
      input.onresult = (e) => write(e.results[0][0].transcript);
      input.onerror = () =>
        note("Voice unavailable. Type your question instead.");
      input.onend = () => {
        mic.current = undefined;
        note((v) => (v === "Listening…" ? "" : v));
      };
      input.start();
      note("Listening…");
    } catch {
      note("Voice unavailable. Type your question instead.");
    }
  }
  function back() {
    pending.current?.abort();
    mic.current?.abort();
    window.speechSynthesis?.cancel();
    ask(false);
    report("");
    note("");
    set(undefined);
    write("");
    resume.current?.().catch(() => note("Press play to resume."));
  }
  async function send() {
    const c = new AbortController();
    pending.current = c;
    mic.current?.abort();
    report("Connecting");
    set(undefined);
    note("");
    try {
      const t = await client(course).ask(
        chat,
        question.trim(),
        [block.citation.sourceId],
        c.signal,
        (e) => {
          if (e.type === "stage") report(e.stage);
        },
        undefined,
        { turnId: turn.id, index },
      );
      if (c.signal.aborted) return;
      set(t);
      void cache.invalidateQueries({ queryKey: ["tutor"] });
      if (spoken && t.answer.kind === "grounded" && window.speechSynthesis) {
        const voice = new SpeechSynthesisUtterance(
          t.answer.blocks.map((b) => b.text).join(" "),
        );
        voice.onerror = () => note("Read the answer below.");
        window.speechSynthesis.speak(voice);
      }
    } catch (e) {
      if (!c.signal.aborted)
        note(e instanceof Error ? e.message : "Try again.");
    } finally {
      if (!c.signal.aborted) report("");
    }
  }
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="lesson learning max-w-2xl w-[95vw] max-h-[92dvh] overflow-y-auto">
        <DialogTitle>Interactive lesson</DialogTitle>
        <DialogDescription>
          Segment {index + 1} of {blocks.length} · {block.citation.filename}
        </DialogDescription>
        {index === 0 &&
          turn.answer.kind === "grounded" &&
          turn.answer.visual && (
            <Scene spec={turn.answer.visual} time={time} duration={duration} />
          )}
        <audio
          ref={attach}
          controls
          hidden={asking}
          onTimeUpdate={(e) => tick(e.currentTarget.currentTime)}
          onLoadedMetadata={(e) => measure(e.currentTarget.duration)}
          onError={(e) => {
            if (e.currentTarget.hasAttribute("src"))
              fail("Could not play narration.");
          }}
          onEnded={() => {
            if (index + 1 < blocks.length) select(index + 1);
          }}
        />
        {error ? (
          <p role="alert">
            {error}{" "}
            <button className="link" onClick={() => again((n) => n + 1)}>
              Retry segment
            </button>
          </p>
        ) : !duration ? (
          <p role="status">Preparing narration…</p>
        ) : !asking ? (
          <button
            className="btn"
            onClick={() => {
              tick(audio.currentTime);
              resume.current = interrupt(audio);
              ask(true);
            }}
          >
            Pause and ask
          </button>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <strong>Paused at {clock(time)}</strong>
            <textarea
              aria-label="Lesson question"
              autoFocus
              placeholder="Ask about this passage…"
              maxLength={900}
              value={question}
              onChange={(e) => write(e.target.value)}
            />
            <div className="flex gap-3 flex-wrap">
              {Voice && (
                <button type="button" className="link" onClick={listen}>
                  Voice input
                </button>
              )}
              {window.speechSynthesis && (
                <label>
                  <input
                    type="checkbox"
                    checked={spoken}
                    onChange={(e) => speak(e.target.checked)}
                  />{" "}
                  Read answer aloud
                </label>
              )}
            </div>
            <div className="flex gap-3 flex-wrap">
              <button className="btn" disabled={!question.trim() || !!status}>
                {status || "Ask tutor"}
              </button>
              <button type="button" className="btn secondary" onClick={back}>
                {status ? "Cancel and resume" : "Resume lesson"}
              </button>
            </div>
            {reply?.answer.kind === "grounded"
              ? reply.answer.blocks.map((b, i) => (
                  <div key={i}>
                    {b.text}
                    <details>
                      <summary>{b.citation.filename}</summary>
                      {b.citation.quote}
                    </details>
                  </div>
                ))
              : reply?.answer.kind === "abstention" && reply.answer.message}
          </form>
        )}
        {hint && <small role="status">{hint}</small>}
        <strong>Transcript</strong>
        {blocks.map((b, i) => (
          <button
            disabled={asking}
            className="passage"
            key={i}
            aria-current={index === i}
            onClick={() => (i === index ? (audio.currentTime = 0) : select(i))}
          >
            <small>
              {i + 1} · {b.citation.filename}{" "}
              {i === index && duration > 0 && clock(duration)}
            </small>
            {b.text}
          </button>
        ))}
        <details>
          <summary>Source excerpt · v{block.citation.version}</summary>
          {block.citation.quote}
        </details>
      </DialogContent>
    </Dialog>
  );
}
