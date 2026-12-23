import { it, expect, vi } from "vitest";
import tasks from "./tasks.json";
import { compose, validateLine } from "../tutor/answer";
import { validate } from "../graph/model";
import { specSchema } from "../visual/schema";
import { grade, type Key } from "../practice/questions";
import { openai } from "../lib/openai";
const evidence = (content: string) => ({
  chunkId: "chunk",
  uploadId: "upload",
  filename: "notes",
  sourceId: "source",
  version: 1,
  chunkIndex: 0,
  location: null,
  distance: 0,
  content,
});
const rows = (category: string) =>
  tasks.checks.filter((t) => t[0] === category);
it.each(rows("entailment"))(
  "validates before streaming %s %s",
  async (_, input, entailed) => {
    const [quote, text] = String(input).slice(7).split(" Claim: ");
    const block = validateLine(JSON.stringify({ id: 1, quote, text }), [
      evidence(quote),
    ]);
    expect(block?.citation.quote).toBe(quote);

    const create = vi.mocked(openai.chat.completions.create);
    create.mockReset();
    create.mockResolvedValueOnce(
      (async function* () {
        yield {
          choices: [
            {
              delta: { content: JSON.stringify({ text, id: 1, quote }) + "\n" },
              finish_reason: "stop",
            },
          ],
        };
      })() as never,
    );
    if (entailed)
      create.mockResolvedValueOnce({
        choices: [
          { finish_reason: "stop", message: { content: '{"checks":[true]}' } },
        ],
      } as never);
    const emit = vi.fn();
    const result = await compose(
      "Explain",
      [],
      [evidence(quote)],
      new AbortController().signal,
      emit,
      false,
      undefined,
      undefined,
      async () => true,
    );
    expect(result.kind).toBe(entailed ? "grounded" : "abstention");
    expect(emit).toHaveBeenCalledTimes(entailed ? 1 : 0);
    expect(create).toHaveBeenCalledTimes(entailed ? 2 : 1);
  },
);
it("checks visualization validity on labeled simulation cases", () => {
  const cases = [
    { kind: "merge", values: [5, 1, 3] },
    { kind: "binary", target: 1, values: [3, 1, 2] },
    {
      kind: "dijkstra",
      size: 3,
      start: 0,
      edges: [
        [0, 1, 1],
        [1, 2, -3],
      ],
    },
    {
      kind: "bfs",
      size: 3,
      start: 0,
      edges: [
        [0, 1, 1],
        [1, 2, 1],
      ],
    },
  ];
  expect(
    cases.map((s) => specSchema.safeParse({ version: 1, ...s }).success),
  ).toEqual(rows("visual").map((r) => r[2]));
});
it.each(rows("graph").map((row, i) => [i, ...row] as const))(
  "validates prerequisite direction %i",
  (i, _, text, expected) => {
    const pairs = [
      ["functions", "recursion"],
      ["iteration analysis", "loops"],
      ["DNA", "RNA"],
      ["Addition", "multiplication"],
    ];

    const quote = String(text).slice(10).split(" Edge:")[0];
    const [from, to] = pairs[i];
    const [part] = validate(
      "course",
      {
        concepts: [from, to].map((name) => ({ id: 1, name, quote })),
        relationships: [{ from, to, id: 1, quote, kind: "prerequisite" }],
      },
      [evidence(quote)],
    );
    expect(part.edges.length).toBe(expected ? 1 : 0);
    expect(part.nodes).toHaveLength(2);
  },
);
it("replays structured rubric successes and misses against labeled answers", async () => {
  const keys = [["ATP"], ["oxygen", "water"], ["FIFO"], ["FIFO"]];
  const excerpts = [["ATP"], ["Oxygen", ""], [""], ["First in, first out"]];
  for (const [i, [, text, expected]] of rows("rubric").entries()) {
    const [prompt, response] = String(text).split(" Answer: ");
    const answer = keys[i].join(" and ");
    const key: Key = {
      conceptId: "term",
      kind: "short",
      difficulty: "easy",
      answer,
      prompt,
      rubric: keys[i],
      citation: { ...evidence(answer), location: undefined, quote: answer },
    };
    const checks = excerpts[i].map((excerpt) => ({ met: !!excerpt, excerpt }));
    vi.mocked(openai.chat.completions.create).mockResolvedValueOnce({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ checks }) },
        },
      ],
    } as never);
    expect(
      (await grade(key, response, new AbortController().signal)).correct,
    ).toBe(expected);
  }
});

it.each([false, true])(
  "gates paraphrases together with one reservation, supported %s",
  async (supported) => {
    const pairs = [
      ["They produce ATP.", "Mitochondria produce ATP."],
      [
        "Merge sort splits and merges.",
        "Merge sort recursively splits the array and merges sorted halves.",
      ],
    ];
    const rows = pairs.map(([, quote], i) => ({
      ...evidence(quote),
      chunkId: String(i),
    }));
    const content = pairs
      .map(([text, quote], i) => JSON.stringify({ text, quote, id: i + 1 }))
      .join("\n");
    const create = vi.mocked(openai.chat.completions.create);
    create.mockReset();
    const emit = vi.fn();
    create.mockResolvedValueOnce(
      (async function* () {
        yield { choices: [{ delta: { content }, finish_reason: "stop" }] };
      })() as never,
    );
    create.mockResolvedValueOnce({
      choices: [
        {
          finish_reason: "stop",
          message: { content: JSON.stringify({ checks: [true, supported] }) },
        },
      ],
    } as never);
    const reserve = vi.fn(async () => {
      expect(emit).not.toHaveBeenCalled();
      return true;
    });
    const result = await compose(
      "Explain",
      [],
      rows,
      new AbortController().signal,
      emit,
      false,
      undefined,
      undefined,
      reserve,
    );
    expect(result.kind).toBe(supported ? "grounded" : "abstention");
    expect(emit).toHaveBeenCalledTimes(supported ? 2 : 0);
    expect(reserve).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledTimes(2);
  },
);
it("fails closed when verification is unavailable or malformed", async () => {
  const { verifyClaims } = await import("../tutor/grounding");
  const check = [
    {
      claim: "A causes B",
      quote: "A and B are correlated",
      context: "A and B are correlated",
    },
  ];
  const signal = new AbortController().signal,
    create = vi.mocked(openai.chat.completions.create);
  create.mockReset();
  expect(await verifyClaims(check, signal, async () => false)).toBe(false);
  expect(create).not.toHaveBeenCalled();
  create.mockResolvedValueOnce({
    choices: [
      { finish_reason: "stop", message: { content: '{"checks":["true"]}' } },
    ],
  } as never);
  expect(await verifyClaims(check, signal, async () => true)).toBe(false);
  create.mockRejectedValueOnce(Error("timeout"));
  expect(await verifyClaims(check, signal, async () => true)).toBe(false);
});
it("rejects clipped negations and inverted requirements from cached fragments", async () => {
  const { required, supportedEdges } = await import("../graph/prerequisite");
  expect(required("algebra", "geometry", "Geometry requires algebra.")).toBe(
    true,
  );
  expect(required("geometry", "algebra", "Geometry requires algebra.")).toBe(
    false,
  );
  const quote = "Algebra is required for geometry.";
  const nodes = ["Algebra", "geometry"].map((label) => ({
    id: label,
    label,
    mastery: null,
    citations: [],
  }));
  const edge = {
    from: "Algebra",
    to: "geometry",
    kind: "prerequisite" as const,
    citations: [{ ...evidence(quote), location: undefined, quote }],
  };
  expect(
    supportedEdges({ nodes, edges: [edge] }, "It is false that " + quote).edges,
  ).toHaveLength(0);
});
