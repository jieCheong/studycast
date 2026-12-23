import { it, expect } from "vitest";
import { readStream } from "@/tutor/client";
function chunks(text: string) {
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const byte of new TextEncoder().encode(text))
        c.enqueue(Uint8Array.of(byte));
      c.close();
    },
  });
}
it("decodes fragmented UTF-8 and requires a final committed turn", async () => {
  const events = [];
  const turn = await readStream(
    chunks(
      '{"type":"stage","stage":"Searching"}\n{"type":"done","turn":{"question":"에너지"}}\n',
    ),
    (e) => events.push(e),
  );
  expect(turn.question).toBe("에너지");
  expect(events).toHaveLength(1);
});
it("rejects EOF and provider errors instead of finalizing partial output", async () => {
  await expect(
    readStream(chunks('{"type":"delta"}\n'), () => {}),
  ).rejects.toThrow(/interrupted/);
  await expect(
    readStream(chunks('{"type":"error","message":"retry"}\n'), () => {}),
  ).rejects.toThrow("retry");
});
