import { z } from "zod";
const order = [
  "graph",
  "mastery",
  "review",
  "practice",
  "retrieve",
  "visualize",
  "audio",
] as const;
export function parsePlan(raw: unknown) {
  const { tools } = z
    .strictObject({ tools: z.array(z.enum(order)).min(1).max(7) })
    .parse(raw);
  if (
    !tools.includes("retrieve") ||
    tools.some(
      (n, i) => i > 0 && order.indexOf(n) <= order.indexOf(tools[i - 1]),
    )
  )
    throw Error("Invalid order");
  return tools.map((name) => ({ name }));
}
