import type { Fragment } from "../graph/contract";
import type { Skill, Priority, Difficulty } from "./contract";
export const prior = 0.2;
export function updateMastery(p: number, correct: boolean) {
  const known = p * (correct ? 0.9 : 0.1);
  const unknown = (1 - p) * (correct ? 0.2 : 0.8);
  const posterior = known / (known + unknown);
  return posterior + (1 - posterior) * 0.1;
}
export function interval(streak: number) {
  return [0, 1, 3, 7, 14, 30][Math.min(streak, 5)];
}
export const day = 86400000;
export function rank(
  graph: Fragment,
  skills: Record<string, Skill>,
  now: number,
): Priority[] {
  const ranked = graph.nodes.map(({ id, label }) => {
    const skill = skills[id] ?? {
      attempts: 0,
      correct: 0,
      streak: 0,
      mastery: null,
      due: null,
    };
    const p = skill.mastery ?? prior;
    const blocked = graph.edges
      .filter(
        (e) =>
          e.kind === "prerequisite" &&
          e.to === id &&
          (skills[e.from]?.mastery ?? prior) < 0.7,
      )
      .map((e) => e.from);
    const overdue = skill.due == null ? 0 : (now - skill.due) / day;
    const difficulty: Difficulty =
      p < 0.45 ? "easy" : p < 0.8 ? "medium" : "hard";
    const reason = blocked.length
      ? "Review prerequisites"
      : skill.due == null
        ? "New concept"
        : overdue >= 0
          ? "Review due"
          : "Extra practice";
    // Prerequisites first, then due/untested concepts. Weakness and lateness break ties.
    const score =
      (blocked.length ? -10 : 0) +
      (overdue >= 0 ? 2 : 0) +
      (1 - p) +
      Math.min(1, Math.max(-1, overdue / 14));
    return { score, item: { ...skill, id, label, reason, blocked, difficulty } };
  });
  return ranked
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    .map(({ item }) => item);
}
