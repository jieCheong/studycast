import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient, useMutation } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  RotateCcw,
  ChartNoAxesColumn,
  NotebookPen,
} from "lucide-react";
import { request } from "@/lib/api";
import { clock } from "@/audio/signal";
import type {
  Outcome,
  Question,
  Summary,
  Priority,
  Kind,
} from "../../backend/src/practice/contract";
import "./practice.css";

const formats = {
  auto: "Adaptive mix",
  mcq: "Multiple choice",
  short: "Short answer",
  trace: "Algorithm trace",
};
function percent(value: number) {
  return Math.round(value * 100) + "%";
}
function when(value: number | null) {
  if (value == null) return "Not started";
  if (value <= Date.now()) return "Due now";
  return new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}
function Stats({ data }: { data: Summary }) {
  const { attempts, correct, priorities } = data;
  const due = priorities.filter(
    (p) => p.due != null && p.due <= Date.now(),
  ).length;
  return (
    <div className="practiceStats">
      <div>
        <small>Measured accuracy</small>
        <strong>{attempts ? percent(correct / attempts) : "—"}</strong>
        <small>
          {attempts
            ? correct + " correct out of " + attempts
            : "No answers yet"}
        </small>
      </div>
      <div>
        <small>Concepts practiced</small>
        <strong>
          {priorities.filter((p) => p.attempts).length} / {priorities.length}
        </strong>
        <small>Current graph</small>
      </div>
      <div>
        <small>Due for review</small>
        <strong>{due}</strong>
        <small>Scheduled concepts</small>
      </div>
    </div>
  );
}
function PriorityList({
  items,
  full = false,
}: {
  items: Priority[];
  full?: boolean;
}) {
  return (
    <section className="priorityList">
      <h3>Review priorities</h3>
      {items.slice(0, full ? items.length : 4).map((p) => (
        <div className="priority" key={p.id}>
          <div>
            <b>{p.label}</b>
            <small>
              {p.blocked.length
                ? "First review " +
                  p.blocked
                    .map((id) => items.find((n) => n.id === id)?.label)
                    .join(", ")
                : p.reason + " · " + p.difficulty}
            </small>
          </div>
          <div>
            <small>Estimated mastery</small>
            {p.mastery == null ? (
              <span>Not estimated</span>
            ) : (
              <div className="row">
                <div className="rail">
                  <motion.div
                    initial={false}
                    animate={{ width: percent(p.mastery) }}
                  />
                </div>
                <b>{percent(p.mastery)}</b>
              </div>
            )}
          </div>
          {full && (
            <>
              <div>
                <small>Measured accuracy</small>
                <b>
                  {p.attempts
                    ? percent(p.correct / p.attempts) +
                      " (" +
                      p.correct +
                      "/" +
                      p.attempts +
                      ")"
                    : "—"}
                </b>
              </div>
              <div>
                <small>Next review</small>
                <b>{when(p.due)}</b>
              </div>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
function Feedback({ outcome }: { outcome: Outcome }) {
  const { citation: c, correct, criteria } = outcome;
  return (
    <div className="feedback" role="status">
      <h3>
        {correct ? <CheckCircle2 /> : <RotateCcw />}
        {correct ? "Correct" : "Review this answer"}
      </h3>
      <small>
        {outcome.method === "exact"
          ? "Deterministic grading"
          : "AI rubric grading"}
      </small>
      <p>
        <b>Your answer</b> · {outcome.response}
      </p>
      <p>
        <b>Reference answer</b> · {outcome.answer}
      </p>
      {criteria?.map((c) => (
        <p key={c.text}>
          {c.met ? "Met" : "Missing"} · {c.text}
        </p>
      ))}
      <blockquote>
        {c.quote}
        <small>
          <BookOpen /> {c.filename} · v{c.version}
          {c.location?.page != null && " · Page " + c.location.page}
          {c.location?.slide != null && " · Slide " + c.location.slide}
          {c.location?.startMs != null &&
            " · " + clock(c.location.startMs / 1000)}{" "}
          {c.location?.section}
        </small>
      </blockquote>
      <p>
        Estimated mastery · {percent(outcome.mastery)}
        <br />
        Next review · {when(outcome.due)}
      </p>
    </div>
  );
}
export default function Practice({
  course,
  user,
  local,
}: {
  local?: ReturnType<typeof import("../demo/course").makeCourse>;
  course: string;
  user: string;
}) {
  const root = "/api/courses/" + course + "/practice",
    key = ["practice", user, course];
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      local
        ? Promise.resolve(local.summary())
        : request<Summary>(root, { signal }),
    retry: false,
  });
  const [analytics, show] = useState(false),
    [kind, choose] = useState<Kind | "auto">("auto");
  const [answer, write] = useState(""),
    [done, set] = useState<{ question: Question; outcome: Outcome }>();
  const next = useMutation({
    mutationFn: () =>
      local
        ? Promise.resolve(local.next())
        : request<Question>(root + "/questions", {
            method: "POST",
            body: JSON.stringify({ kind }),
          }),
    onSuccess: async (q) => {
      await cache.cancelQueries({ queryKey: key });
      cache.setQueryData<Summary>(key, (s) => ({ ...s, active: q }));
      set(undefined);
      write("");
      submit.reset();
    },
  });
  const submit = useMutation({
    mutationFn: ({ q, text }: { q: Question; text: string }) =>
      local
        ? Promise.resolve(local.grade(q, text))
        : request<Outcome>(root + "/" + q.id + "/attempts", {
            method: "POST",
            body: JSON.stringify({ answer: text }),
          }),
    onSuccess: (outcome, { q }) => {
      set({ question: q, outcome });
      cache.invalidateQueries({ queryKey: key });
      cache.invalidateQueries({ queryKey: ["graph", user, course] });
    },
  });
  const busy = next.isPending || submit.isPending;
  const data = query.data;
  const question = done?.question ?? data?.active;
  const error = next.error ?? submit.error;
  if (query.isPending)
    return (
      <div role="status" aria-label="Loading practice" className="skeleton" />
    );
  if (!data)
    return (
      <button className="link" onClick={() => query.refetch()}>
        Practice unavailable · Retry
      </button>
    );
  return (
    <section className="practice">
      <div className="between practiceHead">
        <h2>{analytics ? "Learning analytics" : "Practice"}</h2>
        <button className="btn secondary" onClick={() => show(!analytics)}>
          {analytics ? <NotebookPen /> : <ChartNoAxesColumn />}
          {analytics ? "Practice" : "Analytics"}
        </button>
      </div>
      {analytics && <Stats data={data} />}
      {!data.priorities.length ? (
        <div className="empty">
          <BookOpen />
          <h3>Start with your course graph</h3>
          <p>Practice uses concepts and evidence from your indexed sources.</p>
          <Link className="btn" to="?view=graph">
            Open graph
          </Link>
        </div>
      ) : analytics ? (
        <>
          <PriorityList full items={data.priorities} />
          <details className="method">
            <summary>How these numbers work</summary>
            <p>
              Accuracy counts correct answers across recorded attempts. Mastery
              is a Bayesian estimate for each current concept. It accounts for
              lucky guesses, slips and learning after practice. Unpracticed
              concepts have no displayed estimate.
            </p>
            <p>
              A missed question is due immediately. Correct streaks schedule
              reviews after 1, 3, 7, 14 and then 30 days. Prerequisites below
              70% estimated mastery are prioritized.
            </p>
          </details>
        </>
      ) : (
        <div className="practiceGrid">
          <section className="exercise">
            {question ? (
              <motion.div
                key={question.id}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
              >
                <small>
                  {formats[question.kind]} · {question.difficulty} · Version{" "}
                  {question.version}
                </small>
                <h3 className="questionText">{question.prompt}</h3>
                {done ? (
                  <Feedback outcome={done.outcome} />
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (answer.trim() && !busy)
                        submit.mutate({ q: question, text: answer.trim() });
                    }}
                  >
                    {question.options ? (
                      <fieldset disabled={busy}>
                        <legend className="sr-only">Choose one answer</legend>
                        {question.options.map((value, i) => (
                          <label className="choice" key={value}>
                            <input
                              type="radio"
                              name="choice"
                              checked={answer === value}
                              onChange={() => write(value)}
                            />
                            <span>{String.fromCharCode(65 + i)}</span>
                            {value}
                          </label>
                        ))}
                      </fieldset>
                    ) : (
                      <textarea
                        aria-label="Your answer"
                        disabled={busy}
                        value={answer}
                        onChange={(e) => write(e.target.value)}
                        maxLength={1000}
                        rows={4}
                        placeholder={
                          question.kind === "trace"
                            ? "Enter the values separated by commas"
                            : "Write your answer in your own words"
                        }
                      />
                    )}
                    <button className="btn" disabled={!answer.trim() || busy}>
                      {submit.isPending ? "Checking…" : "Check answer"}
                      <ArrowRight />
                    </button>
                  </form>
                )}
              </motion.div>
            ) : (
              <>
                <small>Suggested starting point</small>
                <h2>{data.priorities[0].label}</h2>
                <p>
                  Practice one question at a time. Each answer updates your
                  review schedule.
                </p>
              </>
            )}
            {(!question || done) && (
              <div className="newExercise">
                {local ? (
                  <small>Adaptive multiple choice · This session only</small>
                ) : (
                  <label>
                    Question format
                    <select
                      value={kind}
                      disabled={busy}
                      onChange={(e) => choose(e.target.value as typeof kind)}
                    >
                      {Object.entries(formats).map(([k, label]) => (
                        <option
                          key={k}
                          value={k}
                          disabled={
                            (k === "trace" && !data.canTrace) ||
                            (k === "mcq" && !data.canChoose)
                          }
                        >
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  className="btn"
                  disabled={busy}
                  onClick={() => next.mutate()}
                >
                  {next.isPending
                    ? "Preparing…"
                    : done
                      ? "Next question"
                      : "Start practice"}
                  <ArrowRight />
                </button>
              </div>
            )}
            {error && (
              <p role="alert">
                {error.message}{" "}
                <button
                  className="link"
                  onClick={() => {
                    next.reset();
                    submit.reset();
                    query.refetch();
                  }}
                >
                  Refresh
                </button>
              </p>
            )}
          </section>
          <PriorityList items={data.priorities} />
        </div>
      )}
    </section>
  );
}
