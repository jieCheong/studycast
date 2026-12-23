import type { Action } from "../../backend/src/visual/schema";
import { BASE_URL, request } from "@/lib/api";
import type {
  Conversation,
  Turn,
  TutorEvent,
} from "../../backend/src/tutor/contract";
export type {
  Conversation,
  Turn,
  TutorEvent,
  Citation,
  Passage,
} from "../../backend/src/tutor/contract";
export async function readStream(
  body: ReadableStream<Uint8Array>,
  report: (e: TutorEvent) => void,
) {
  const reader = body.getReader(),
    decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done)
        throw Error("Connection interrupted. Check history before retrying.");
      pending += decoder.decode(value, { stream: true });
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) {
        const event: TutorEvent = JSON.parse(line);
        if (event.type === "error") throw Error(event.message);
        if (event.type === "done") return event.turn;
        report(event);
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}
export function client(course: string) {
  const root = "/api/courses/" + course + "/conversations";
  return {
    list: () => request<{ conversations: Conversation[] }>(root),
    history: (id: string) => request<{ turns: Turn[] }>(root + "/" + id),
    save: (title: string, id?: string) =>
      request<Conversation>(root + (id ? "/" + id : ""), {
        method: id ? "PATCH" : "POST",
        body: JSON.stringify({ title }),
      }),
    remove: (id: string) => request(root + "/" + id, { method: "DELETE" }),
    async ask(
      id: string,
      question: string,
      sourceIds: string[],
      signal: AbortSignal,
      report: (event: TutorEvent) => void,
      action?: Action,
      lesson?: { turnId: string; index: number },
    ) {
      const response = await fetch(BASE_URL + root + "/" + id + "/turns", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + localStorage.getItem("authToken"),
        },
        body: JSON.stringify({ question, sourceIds, action, lesson }),
        signal,
      });
      if (!response.ok || !response.body)
        throw Error(
          (await response.json().catch(() => null))?.error ||
            "Unable to start tutor",
        );
      return readStream(response.body, report);
    },
  };
}
