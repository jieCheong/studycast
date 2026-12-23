import { choose } from "../tutor/select";
import {
  execute,
  plan,
  guide,
  describe,
  segments,
  type Guide,
} from "../tutor/tools";
import { narrate } from "../tutor/narrate";
import type { Evidence } from "../tutor/retrieve";
import type { Answer } from "../tutor/contract";
import { reserve } from "../tutor/budget";
import { actionSchema } from "../visual/schema";
import { reference, wantsVisual } from "../tutor/visual";
import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { pool } from "../db";
import { requireAuth } from "../middleware/auth";
import { endpoint } from "./library";
import { limit, ownedWrite } from "../lib/sources";
import { generateEmbedding } from "../lib/openai";
import { count } from "../lib/chunking";
import { scope, retrieve, supported } from "../tutor/retrieve";
import { compose } from "../tutor/answer";
import type { Turn, TutorEvent } from "../tutor/contract";
const router = Router();
const base = "/courses/:course/conversations",
  detail = base + "/:chat";
const title = z.object({ title: z.string().trim().min(1).max(120) });
const input = z.object({
  action: actionSchema.optional(),
  lesson: z
    .strictObject({
      turnId: z.string().uuid(),
      index: z.number().int().min(0).max(5),
    })
    .optional(),
  question: z.string().trim().min(1).max(1800),
  sourceIds: z.array(z.string().uuid()).max(50).default([]),
});
const active =
  "user_id=$1 AND course_id=$2 AND id=$3 AND EXISTS(SELECT FROM courses WHERE id=$2 AND user_id=$1 AND archived_at IS NULL)";
const fields = 'id,question,source_ids AS "sourceIds",answer';
router.use(base, requireAuth, (req, res, next) =>
  endpoint(async (user, req, res) => {
    const course = await pool.query(
      "SELECT FROM courses WHERE user_id=$1 AND id=$2 AND archived_at IS NULL",
      [user, req.params.course],
    );
    if (!course.rowCount) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.set("Cache-Control", "no-store");
    // Next middleware runs only after the course ownership check.
    next();
  })(req, res),
);
router.get(
  base,
  endpoint(async (user, req, res) => {
    const rows = await pool.query(
      "SELECT id,title FROM tutor_conversations WHERE user_id=$1 AND course_id=$2 ORDER BY updated_at DESC",
      [user, req.params.course],
    );
    res.json({ conversations: rows.rows });
  }),
);
router.post(
  base,
  endpoint(async (user, req, res) => {
    const result = await pool.query(
      "INSERT INTO tutor_conversations(user_id,course_id,title) VALUES($1,$2,$3) RETURNING id,title",
      [user, req.params.course, title.parse(req.body).title],
    );
    res.status(201).json(result.rows[0]);
  }),
);
router.get(
  detail,
  endpoint(async (user, req, res) => {
    const chat = await pool.query(
      "SELECT id FROM tutor_conversations WHERE " + active,
      [user, req.params.course, req.params.chat],
    );
    if (!chat.rowCount) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const turns = await pool.query(
      "SELECT " +
        fields +
        " FROM tutor_turns WHERE conversation_id=$1 ORDER BY created_at DESC LIMIT 100",
      [req.params.chat],
    );
    res.json({ turns: turns.rows.reverse() });
  }),
);
router.patch(
  detail,
  endpoint(async (user, req, res) => {
    const result = await pool.query(
      "UPDATE tutor_conversations SET title=$4,updated_at=now() WHERE " +
        active +
        " RETURNING id,title",
      [user, req.params.course, req.params.chat, title.parse(req.body).title],
    );
    if (!result.rowCount) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    res.json(result.rows[0]);
  }),
);
router.delete(
  detail,
  endpoint(async (user, req, res) => {
    const result = await pool.query(
      "DELETE FROM tutor_conversations WHERE " + active,
      [user, req.params.course, req.params.chat],
    );
    if (result.rowCount) res.status(204).end();
    else res.status(404).json({ error: "Not found" });
  }),
);
router.post(detail + "/turns/:turn/segments", endpoint(narrate));
router.post(
  detail + "/turns",
  endpoint(async (user, req, res) => {
    const course = String(req.params.course),
      chat = String(req.params.chat);
    const { question, sourceIds, action, lesson } = input.parse(req.body);
    const ids = [...new Set(sourceIds)].sort();
    if (count(question) > 480) {
      res.status(413).json({ error: "Question exceeds 480 tokens" });
      return;
    }
    const lease = randomUUID();
    const key = [user, course, chat];
    const controller = new AbortController(),
      { signal } = controller;
    res.on("close", () => controller.abort());
    const timer = setTimeout(
      () => controller.abort(),
      Math.min(45000, limit("TUTOR_TIMEOUT_MS", 45000)),
    );
    const send = (event: TutorEvent) => {
      if (!res.destroyed && !res.writableEnded)
        res.write(JSON.stringify(event) + "\n");
    };
    let held = false;
    try {
      const reservation = await ownedWrite(user, async (db) => {
        const chatRow = await db.query(
          "SELECT expires_at>now() AS busy FROM tutor_conversations WHERE " +
            active +
            " FOR UPDATE",
          key,
        );
        if (!chatRow.rowCount) return 404;
        if (chatRow.rows[0].busy) return 409;
        const allowed = await scope(db, user, course, ids);
        if (ids.length && allowed.length !== ids.length) return 404;
        let ref;
        if (action && lesson) return 404;
        if (action || lesson) {
          const prior = await db.query<Turn>(
            "SELECT " +
              fields +
              " FROM tutor_turns WHERE conversation_id=$1 AND id=$2",
            [chat, action?.turnId ?? lesson!.turnId],
          );
          const answer = prior.rows[0]?.answer;
          if (
            !answer ||
            answer.kind !== "grounded" ||
            (!lesson &&
              !answer.blocks.every((b) =>
                allowed.some((a) => a.id === b.citation.uploadId),
              ))
          )
            return 404;
          if (lesson) {
            const passage = answer.blocks[lesson.index];
            if (
              !passage ||
              !allowed.some((a) => a.id === passage.citation.uploadId)
            )
              return 404;
            ref = {
              quote: passage.citation.quote,
              original: undefined,
              frame: undefined,
            };
          } else ref = reference(action!, answer);
          if (!ref) return 404;
        }
        if (!(await reserve(db, user))) return 429;
        const selectModel =
          process.env.TUTOR_ROUTING === "model" &&
          !action &&
          !lesson &&
          (await reserve(db, user, 1000));
        await db.query(
          "UPDATE tutor_conversations SET lease=$4,expires_at=now()+interval '60 seconds' WHERE " +
            active,
          [...key, lease],
        );
        const recent = await db.query<Turn>(
          "SELECT " +
            fields +
            " FROM tutor_turns WHERE conversation_id=$1 AND source_ids=$2 ORDER BY created_at DESC LIMIT 4",
          [chat, ids],
        );
        return {
          allowed,
          selectModel,
          ref,
          history: recent.rows
            .reverse()
            .filter(
              (t) =>
                t.answer.kind === "grounded" &&
                t.answer.blocks.every((b) =>
                  allowed.some((a) => a.id === b.citation.uploadId),
                ),
            ),
        };
      });
      if (typeof reservation === "number") {
        res.status(reservation).json({
          error:
            reservation === 429
              ? "Tutor budget reached"
              : reservation === 409
                ? "Conversation busy"
                : "Course or source unavailable",
        });
        return;
      }
      held = true;
      signal.throwIfAborted();
      res.set({
        "Content-Type": "application/x-ndjson",
        "X-Accel-Buffering": "no",
        "Cache-Control": "no-store, no-transform",
      });
      const started = Date.now();
      const { allowed, history, ref } = reservation;
      const requested = action
        ? action.intent !== "explain"
        : wantsVisual(question);
      const direct = plan(question, requested);
      if (reservation.selectModel)
        send({ type: "stage", stage: "Selecting tools" });
      const selection = reservation.selectModel
        ? await choose(question, direct, signal)
        : { mode: "rules", calls: direct };
      const visual = selection.calls.some((c) => c.name === "visualize");
      const followUp =
        /\b(it|that|those|they|them|this|these|its|their|more|above|previous|example)\b/i.test(
          question,
        ) || question.split(/\s+/).length < 4;
      const query = [
        question,
        ref?.quote || (followUp && history[history.length - 1]?.question),
      ]
        .filter(Boolean)
        .join("\n");
      let evidence: Evidence[] = [];
      let answer: Answer | undefined;
      let verificationReserved = false;
      const cards: Guide[] = [];
      let data: Awaited<ReturnType<typeof guide>> | undefined;
      let search = query;
      const verify = async () => {
        const latest = await scope(pool, user, course, ids);
        if (
          [
            ...evidence.map((r) => r.uploadId),
            ...history.flatMap((t) =>
              t.answer.kind === "grounded"
                ? t.answer.blocks.map((b) => b.citation.uploadId)
                : [],
            ),
          ].some((id) => !latest.some((a) => a.id === id))
        )
          throw Error("Source changed");
        signal.throwIfAborted();
      };
      const tools = await execute(selection.calls, signal, async ({ name }) => {
        if (name === "audio") {
          if (answer?.kind === "grounded") {
            send({ type: "stage", stage: "Preparing narration" });
            answer.lesson = segments(answer);
          }
          return;
        }
        if (name !== "retrieve" && name !== "visualize") {
          send({
            type: "stage",
            stage: (
              {
                review: "Ranking reviews",
                mastery: "Checking mastery",
                practice: "Checking practice",
                graph: "Reading course graph",
              } as const
            )[name],
          });
          try {
            data ??= await guide(
              user,
              course,
              allowed.map((a) => a.id),
              question,
              !!ids.length,
            );
            cards.push(describe(name, data));
            if (data.focus)
              search = (data.focus.label + " " + query).slice(0, 1800);
          } catch {
            signal.throwIfAborted();
            cards.push({
              name,
              text: "Course guidance unavailable.",
              target: "practice",
            });
          }
          return;
        }
        if (name === "retrieve") {
          send({ type: "stage", stage: "Searching" });
          evidence = allowed.length
            ? supported(
                await retrieve(
                  user,
                  course,
                  allowed.map((a) => a.source_id),
                  search,
                  await generateEmbedding(search, signal),
                ),
                search,
              )
            : [];
          signal.throwIfAborted();

          if (visual) return;
        }
        send({
          type: "stage",
          stage: visual ? "Designing simulation" : "Composing",
        });
        await verify();
        answer = await compose(
          question,
          history,
          evidence,
          signal,
          async (block) => {
            await verify();
            send({ type: "delta", block });
          },
          visual,
          ref,
          () => send({ type: "stage", stage: "Validating simulation" }),
          async () => {
            await verify();
            verificationReserved = await ownedWrite(user, (db) =>
              reserve(db, user, 1000),
            );
            if (verificationReserved)
              send({ type: "stage", stage: "Checking evidence" });
            return verificationReserved;
          },
        );
        signal.throwIfAborted();
      });
      const finalAnswer = answer as Answer | undefined;
      if (!finalAnswer) throw Error("Incomplete plan");
      if (cards.length) finalAnswer.guides = cards;
      const execution = {
        tools,
        latencyMs: Date.now() - started,
        questionTokens: count(question),
        evidenceCount: evidence.length,
        outputTokens: count(JSON.stringify(finalAnswer)),
        routing: selection.mode,
        reservationMicros:
          (verificationReserved
            ? Math.max(1000, limit("TUTOR_RESERVE_MICROS", 4000))
            : 0) +
          limit("TUTOR_RESERVE_MICROS", 4000) +
          (reservation.selectModel
            ? Math.max(1000, limit("TUTOR_RESERVE_MICROS", 4000))
            : 0),
      };
      const turn = await ownedWrite(user, async (db) => {
        const current = await scope(db, user, course, ids);
        if (evidence.some((row) => !current.some((a) => a.id === row.uploadId)))
          throw Error("Source changed");
        const ok = await db.query(
          "UPDATE tutor_conversations SET lease=NULL,expires_at=NULL,updated_at=now() WHERE " +
            active +
            " AND lease=$4 AND expires_at>now()",
          [...key, lease],
        );
        if (!ok.rowCount) throw Error("Lease expired");
        signal.throwIfAborted();
        const result = await db.query<Turn>(
          "INSERT INTO tutor_turns(conversation_id,question,source_ids,answer,visual_upload_id,execution) VALUES($1,$2,$3,$4,$5,$6) RETURNING " +
            fields,
          [
            chat,
            question,
            ids,
            finalAnswer,
            finalAnswer.kind === "grounded" && finalAnswer.visual
              ? finalAnswer.blocks[0].citation.uploadId
              : null,
            execution,
          ],
        );
        signal.throwIfAborted();
        return result.rows[0];
      });
      held = false;
      send({ type: "done", turn });
    } catch {
      if (res.headersSent)
        send({ type: "error", message: "Answer interrupted. Please retry." });
      else if (!res.destroyed)
        res.status(503).json({ error: "Tutor unavailable" });
    } finally {
      clearTimeout(timer);
      if (held)
        await pool
          .query(
            "UPDATE tutor_conversations SET lease=NULL,expires_at=NULL WHERE id=$1 AND lease=$2",
            [chat, lease],
          )
          .catch(() => {});
      if (!res.writableEnded) res.end();
    }
  }),
);
export default router;
