import { randomUUID } from "node:crypto";
import { Router, type Request, type Response } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "../db";
import { requireAuth } from "../middleware/auth";
import { ownedWrite } from "../lib/sources";
import { endpoint } from "./library";
import { Failure, snapshot, view } from "./graph";
import { GraphLimit } from "../graph/model";
import type { Fragment } from "../graph/contract";
import { reserve } from "../tutor/budget";
import { day, interval, rank, prior, updateMastery } from "../practice/model";
import {
  algorithm,
  exact,
  generate,
  grade,
  type Key,
} from "../practice/questions";
import type { Question, Outcome, Skill, Summary } from "../practice/contract";

const router = Router();
const base = "/courses/:course/practice";
const kinds = z.enum(["auto", "mcq", "short", "trace"]);
const generateInput = z.strictObject({ kind: kinds.default("auto") });
const submission = z.strictObject({
  answer: z.string().trim().min(1).max(1000),
});
type Stored = {
  id: string;
  version: number;
  body: Key;
  result: Outcome | null;
  busy: boolean;
};
function present({ id, version, body }: Stored): Question {
  const { conceptId, kind, difficulty, options, prompt } = body;
  return { id, version, conceptId, kind, difficulty, options, prompt };
}
function current(graph: Fragment, key: Key) {
  return graph.nodes.some(
    (n) =>
      n.id === key.conceptId &&
      n.citations.some(
        (c) =>
          c.chunkId === key.citation.chunkId &&
          c.uploadId === key.citation.uploadId &&
          c.quote === key.citation.quote,
      ),
  );
}
async function context(db: PoolClient, user: string, course: string) {
  const graph = view(await snapshot(db, user, course));
  const { rows } = await db.query<Skill & { concept_id: string }>(
    "SELECT concept_id,mastery,attempts,correct,streak,(EXTRACT(EPOCH FROM due)*1000)::float8 AS due FROM practice_mastery WHERE user_id=$1 AND course_id=$2",
    [user, course],
  );
  const skills: Record<string, Skill> = Object.fromEntries(
    rows.map((s) => [s.concept_id, s]),
  );
  const priorities = rank(graph, skills, Date.now());
  const previous = await db.query<Stored>(
    `SELECT q.id,q.body,q.version,a.result FROM practice_questions q LEFT JOIN practice_attempts a ON q.id=a.question_id
 WHERE q.user_id=$1 AND course_id=$2 ORDER BY version DESC LIMIT 1`,
    [user, course],
  );
  const last = previous.rows[0];
  const summary: Summary = {
    priorities,
    attempts: rows.reduce((n, s) => n + s.attempts, 0),
    correct: rows.reduce((n, s) => n + s.correct, 0),
    active:
      last && !last.result && current(graph, last.body)
        ? present(last)
        : undefined,
    canTrace: graph.nodes.some((n) => algorithm(n.label)),
    canChoose: graph.nodes.length >= 2,
  };
  return { graph, skills, summary, version: (last?.version ?? 0) + 1 };
}
async function issue(
  user: string,
  course: string,
  kind: z.infer<typeof kinds>,
  signal: AbortSignal,
) {
  const plan = await ownedWrite(user, async (db) => {
    const { summary, graph, version } = await context(db, user, course);
    const priority = summary.priorities.find(
      (p) => kind !== "trace" || algorithm(p.label),
    );
    if (!priority || (kind === "mcq" && !summary.canChoose))
      throw new Failure(
        422,
        "No eligible concepts for this format. Update the course graph first.",
      );
    const node = graph.nodes.find((n) => n.id === priority.id)!;
    const chosen =
      kind !== "auto"
        ? kind
        : algorithm(node.label) && priority.attempts % 3 === 1
          ? "trace"
          : summary.canChoose && priority.attempts % 2 === 0
            ? "mcq"
            : "short";
    if (!(await reserve(db, user)))
      throw new Failure(429, "Tutor and practice budget reached. Try later.");
    return { node, graph, version, difficulty: priority.difficulty, chosen };
  });
  const key = await generate(
    plan.node,
    plan.graph.nodes,
    plan.chosen,
    plan.difficulty,
    plan.version,
    signal,
  );
  return ownedWrite(user, async (db) => {
    const { graph, version } = await context(db, user, course);
    if (version !== plan.version || !current(graph, key))
      throw new Failure(409, "Course or question changed. Refresh practice.");
    signal.throwIfAborted();
    const stored = await db.query<Stored>(
      "INSERT INTO practice_questions(user_id,course_id,version,concept_id,body) VALUES($1,$2,$3,$4,$5) RETURNING id,version,body",
      [user, course, version, key.conceptId, key],
    );
    return present(stored.rows[0]);
  });
}
async function attempt(
  user: string,
  course: string,
  id: string,
  response: string,
  signal: AbortSignal,
) {
  const lease = randomUUID();
  const args = [user, course, id];
  const prepare = await ownedWrite(user, async (db) => {
    const graph = view(await snapshot(db, user, course));
    const { rows } = await db.query<Stored>(
      `SELECT q.id,q.version,q.body,q.grading_until>now() AS busy,a.result FROM practice_questions q LEFT JOIN practice_attempts a ON q.id=a.question_id WHERE q.user_id=$1 AND q.course_id=$2 AND q.id=$3`,
      args,
    );
    const q = rows[0];
    if (!q) throw new Failure(404, "Question unavailable");
    if (!current(graph, q.body))
      throw new Failure(409, "Source changed. Generate a new question.");
    if (q.result) return q;
    if (q.body.kind === "mcq" && !q.body.options?.includes(response))
      throw new Failure(400, "Select an available option.");
    if (q.body.kind === "short" && !exact(q.body, response)) {
      if (q.busy)
        throw new Failure(
          409,
          "Already grading this question. Refresh shortly.",
        );
      if (!(await reserve(db, user)))
        throw new Failure(429, "Grading budget reached. Try later.");
      await db.query(
        "UPDATE practice_questions SET grading_lease=$4,grading_until=now()+interval '45 seconds' WHERE user_id=$1 AND course_id=$2 AND id=$3",
        [...args, lease],
      );
    }
    return q;
  });
  if (prepare.result) return prepare.result;
  const key = prepare.body;
  const remote = key.kind === "short" && !exact(key, response);
  try {
    const gradeResult = await grade(key, response, signal);
    return await ownedWrite(user, async (db) => {
      const { skills, graph } = await context(db, user, course);
      if (!current(graph, key))
        throw new Failure(409, "Source changed. Generate a new question.");
      const duplicate = await db.query<{ result: Outcome }>(
        "SELECT result FROM practice_attempts WHERE question_id=$1",
        [id],
      );
      if (duplicate.rowCount) return duplicate.rows[0].result;
      if (remote) {
        const ok = await db.query(
          "UPDATE practice_questions SET grading_lease=NULL,grading_until=NULL WHERE id=$1 AND grading_lease=$2 AND grading_until>now()",
          [id, lease],
        );
        if (!ok.rowCount) throw new Failure(409, "Grading expired. Try again.");
      }
      signal.throwIfAborted();
      const old = skills[key.conceptId];
      const mastery = updateMastery(old?.mastery ?? prior, gradeResult.correct);
      const streak = gradeResult.correct ? (old?.streak ?? 0) + 1 : 0;
      const due = Date.now() + interval(streak) * day;
      const result: Outcome = {
        ...gradeResult,
        answer: key.answer,
        response,
        citation: key.citation,
        mastery,
        due,
      };
      await db.query(
        "INSERT INTO practice_attempts(question_id,response,correct,result) VALUES($1,$2,$3,$4)",
        [id, response, result.correct, result],
      );
      await db.query(
        `INSERT INTO practice_mastery(user_id,course_id,concept_id,mastery,attempts,correct,streak,due)
 VALUES($1,$2,$3,$4,1,$5,$6,$7)
 ON CONFLICT(user_id,course_id,concept_id) DO UPDATE SET mastery=excluded.mastery,attempts=practice_mastery.attempts+1,
 correct=practice_mastery.correct+excluded.correct,streak=excluded.streak,due=excluded.due,last_attempt=now()`,
        [
          user,
          course,
          key.conceptId,
          mastery,
          Number(result.correct),
          streak,
          new Date(due),
        ],
      );
      return result;
    });
  } catch (e) {
    if (remote)
      await pool.query(
        "UPDATE practice_questions SET grading_lease=NULL,grading_until=NULL WHERE id=$1 AND grading_lease=$2",
        [id, lease],
      );
    throw e;
  }
}
function route(
  work: (
    user: string,
    course: string,
    req: Request,
    signal: AbortSignal,
  ) => Promise<unknown>,
) {
  return endpoint(async (user, req, res: Response) => {
    const ctrl = new AbortController();
    res.on("close", () => ctrl.abort());
    res.set("Cache-Control", "no-store");
    try {
      const data = await work(
        user,
        String(req.params.course),
        req,
        ctrl.signal,
      );
      if (!res.destroyed) res.json(data);
    } catch (err) {
      if (res.destroyed) return;
      if (err instanceof Failure)
        res.status(err.status).json({ error: err.message });
      else if (err instanceof GraphLimit)
        res.status(422).json({ error: "Course exceeds graph limits." });
      else
        res.status(502).json({
          error: "Could not verify the exercise or grade. Please retry.",
        });
    }
  });
}
// Snapshot the current graph, attempts and mastery together without serializing learner reads.
export async function readContext(user: string, course: string) {
  const db = await pool.connect();
  let discard = false;
  try {
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await context(db, user, course);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => {
      discard = true;
    });
    throw error;
  } finally {
    db.release(discard);
  }
}
router.get(
  base,
  requireAuth,
  route(async (user, course) => (await readContext(user, course)).summary),
);
router.post(
  base + "/questions",
  requireAuth,
  route((user, course, req, signal) => {
    const parsed = generateInput.safeParse(req.body);
    if (!parsed.success) throw new Failure(400, "Invalid practice settings");
    return issue(user, course, parsed.data.kind, signal);
  }),
);
router.post(
  base + "/:question/attempts",
  requireAuth,
  route((user, course, req, signal) => {
    const parsed = submission.safeParse(req.body);
    if (!parsed.success)
      throw new Failure(400, "Answer required (1–1000 characters)");
    return attempt(
      user,
      course,
      String(req.params.question),
      parsed.data.answer,
      signal,
    );
  }),
);
export default router;
