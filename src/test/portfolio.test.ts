import { it, expect } from "vitest";
import { makeCourse } from "../demo/course";
it("runs local adaptive practice, counts a question once and updates the graph", () => {
  const course = makeCourse();
  const q = course.next();
  expect(course.summary().attempts).toBe(0);
  const wrong = q.options!.find((x) => x !== "Plate tectonics")!;
  const first = course.grade(q, wrong);
  expect(first.correct).toBe(false);
  expect(course.grade(q, wrong)).toEqual(first);
  expect(course.summary().attempts).toBe(1);
  expect(course.graph().nodes.find((n) => n.id === q.conceptId)?.mastery).toBe(
    first.mastery,
  );
  const retry = course.next();
  expect(retry.conceptId).toBe(q.conceptId);
  expect(retry.prompt).not.toBe(q.prompt);
  expect(makeCourse().summary().active).toBeUndefined();
});
it("links every example to its course passage and unlocks dependent topics", () => {
  const course = makeCourse();
  const q = course.next();
  const grade = course.grade(q, "Plate tectonics");
  expect(grade.correct).toBe(true);
  expect(grade.citation.quote).toContain("plates");
  expect(course.graph().nodes.every((n) => n.citations.length)).toBe(true);
  expect(course.summary().correct).toBe(1);
  const next = course.next();
  expect(next.difficulty).toBe("medium");
});
