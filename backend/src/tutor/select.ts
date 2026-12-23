import { parsePlan } from "./planSchema";
export { parsePlan };
import { openai } from "../lib/openai";
import { plan } from "./tools";
import { prompt } from "./selection.json";
export async function choose(
  question: string,
  direct: ReturnType<typeof plan>,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  try {
    const result = await openai.chat.completions.create(
      {
        model: "gpt-4o-mini",
        temperature: 0,
        max_tokens: 128,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: prompt },
          { role: "user", content: JSON.stringify({ question }) },
        ],
      },
      { signal, timeout: 2500, maxRetries: 0 },
    );
    signal.throwIfAborted();
    const c = result.choices[0];
    if (
      c?.finish_reason !== "stop" ||
      !c.message.content ||
      c.message.content.length > 1024
    )
      throw Error();
    const calls = parsePlan(JSON.parse(c.message.content));
    return { mode: "model", calls };
  } catch {
    signal.throwIfAborted();
    return { mode: "fallback", calls: direct };
  }
}
