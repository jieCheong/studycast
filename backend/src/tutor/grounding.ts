import { z } from "zod";
import { openai } from "../lib/openai";
import { count } from "../lib/chunking";
import type { Passage } from "./contract";
import { instructions } from "./grounding.json";

const normalize = (s: string) =>
  s.normalize("NFC").trim().replace(/\s+/gu, " ");
export function support({ text, citation }: Passage, source: string) {
  const claim = normalize(text),
    quote = normalize(citation.quote);
  const offset = source.indexOf(citation.quote);
  const left = source.slice(0, offset).trimEnd(),
    right = source.slice(offset + citation.quote.length);
  // Reject clipped evidence such as "X causes Y" within "It is false that X causes Y".
  const complete =
    offset >= 0 &&
    (!left || /[.!?。！？]$/u.test(left)) &&
    (!right.trim() || /[.!?。！？]$/u.test(quote));
  if (complete && claim === quote) return "exact";
  const numbers = (s: string): string[] =>
    s.match(/[+-]?\d+(?:[.,]\d+)?%?/g) ?? [];
  if (numbers(claim).some((n) => !numbers(quote).includes(n))) return "reject";
  if (
    /\b(only|always|never|exclusively|solely)\b/i.test(claim) &&
    !/\b(only|always|never|exclusively|solely)\b/i.test(quote)
  )
    return "reject";
  return "verify";
}
export type Pair = { claim: string; quote: string; context: string };
export async function verifyClaims(
  pairs: Pair[],
  signal: AbortSignal,
  reserve?: () => Promise<boolean>,
) {
  if (!pairs.length) return true;
  const input = JSON.stringify(pairs);
  if (!reserve || pairs.length > 6 || count(input) + count(instructions) > 3600)
    return false;
  signal.throwIfAborted();
  if (!(await reserve())) return false;
  signal.throwIfAborted();
  try {
    const result = await openai.chat.completions.create(
      {
        model: "gpt-4o-mini",
        temperature: 0,
        max_tokens: 128,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: instructions },
          { role: "user", content: input },
        ],
      },
      { signal, timeout: 5000, maxRetries: 0 },
    );
    signal.throwIfAborted();
    const choice = result.choices[0];
    if (choice?.finish_reason !== "stop" || !choice.message.content)
      return false;
    const parsed = z
      .strictObject({ checks: z.array(z.boolean()).length(pairs.length) })
      .parse(JSON.parse(choice.message.content));
    return parsed.checks.every(Boolean);
  } catch {
    signal.throwIfAborted();
    return false;
  }
}
