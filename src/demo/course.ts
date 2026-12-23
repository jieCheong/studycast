import type { CourseGraph } from "../../backend/src/graph/contract";
import type {
  Question,
  Outcome,
  Summary,
  Skill,
} from "../../backend/src/practice/contract";
import {
  rank,
  updateMastery,
  prior,
  interval,
  day,
} from "../../backend/src/practice/model";
import type { Spec } from "../../backend/src/visual/schema";

export const audio = "/tectonics.wav";
export const transcript =
  "Look at a mountain range and you're looking at a record of motion. Earth's outer shell is broken into enormous plates. They move only a few centimeters a year, about as fast as your fingernails grow. When two continental plates meet, neither sinks easily. Instead, rock folds and thickens, lifting the surface. That's how the Himalayas began, and why they're still rising today.";
export const topics = [
  {
    label: "Plate tectonics",
    question: "What makes a mountain range a record of motion?",
    answer:
      "Earth’s outer shell is broken into plates. They move just centimeters each year, but over millions of years that motion can reshape a continent. A mountain range is one visible record of that movement.",
    quote:
      "Earth's outer shell is broken into enormous plates. They move only a few centimeters a year, about as fast as your fingernails grow.",
    quiz: [
      [
        "Which theory describes the motion of Earth’s outer shell?",
        "Plate tectonics",
        "The water cycle",
        "Orbital mechanics",
      ],
      [
        "Roughly how far does a plate move in one year?",
        "A few centimeters",
        "Several kilometers",
        "A few meters",
      ],
      [
        "At 3 cm per year, how far would a plate move in a million years?",
        "30 km",
        "3 km",
        "300 km",
      ],
    ],
  },
  {
    label: "Continental collision",
    question: "Why don’t the two continents simply sink?",
    answer:
      "Continental crust is relatively buoyant. When two continents converge, neither slips easily beneath the other. Compression shortens and thickens the crust.",
    quote: "When two continental plates meet, neither sinks easily.",
    quiz: [
      [
        "What happens when two continental plates converge?",
        "They push together",
        "They drift apart",
        "Both melt completely",
      ],
      [
        "Which property helps continental crust resist sinking?",
        "Buoyancy",
        "Magnetism",
        "Color",
      ],
      [
        "Which motion produces compression?",
        "Convergence",
        "Divergence",
        "Parallel motion at equal speed",
      ],
    ],
  },
  {
    label: "Crustal folding",
    question: "How can sideways pressure lift rock?",
    answer:
      "Imagine pushing the ends of a rug together. The rug buckles as it shortens. Rock layers can also fold under compression. As crust thickens, the land surface can rise.",
    quote: "Instead, rock folds and thickens, lifting the surface.",
    quiz: [
      [
        "Which force folds the layers in this example?",
        "Compression",
        "Tension",
        "Wind",
      ],
      [
        "What happens to crust as it shortens in this collision?",
        "It thickens",
        "It disappears",
        "It becomes weightless",
      ],
      [
        "Which model best illustrates folding?",
        "Pushing both ends of a rug together",
        "Stretching a rope",
        "Spinning a wheel",
      ],
    ],
  },
  {
    label: "Uplift",
    question: "Why does the surface rise?",
    answer:
      "A collision stacks and folds rock into a thicker crust. The rise in land elevation is called uplift. Erosion can remove material at the same time.",
    quote: "Instead, rock folds and thickens, lifting the surface.",
    quiz: [
      [
        "What is a rise in land elevation called?",
        "Uplift",
        "Erosion",
        "Subsidence",
      ],
      [
        "What can offset the height gained from uplift?",
        "Erosion",
        "Crustal thickening",
        "Continental collision",
      ],
      [
        "If uplift is 4 mm and erosion removes 3 mm in a year, what is the net gain?",
        "1 mm",
        "7 mm",
        "12 mm",
      ],
    ],
  },
  {
    label: "Himalayas",
    question: "Are the Himalayas still rising?",
    answer:
      "Yes. The Indian and Eurasian plates are still converging. Some parts of the range continue to rise, although erosion and local differences in movement affect the height of individual peaks.",
    quote:
      "That's how the Himalayas began, and why they're still rising today.",
    quiz: [
      [
        "Which range illustrates ongoing continental collision?",
        "Himalayas",
        "Mid-Atlantic Ridge",
        "Hawaiian Islands",
      ],
      [
        "Why can the Himalayas continue to rise?",
        "Convergence continues",
        "Plate motion has stopped",
        "Erosion has stopped",
      ],
      [
        "Does regional uplift mean every peak gains the same height?",
        "No, local erosion and movement vary",
        "Yes, always",
        "Only in winter",
      ],
    ],
  },
];
export function citation(i: number) {
  const t = topics[i];
  return {
    chunkId: String(i),
    sourceId: "earth",
    uploadId: "earth",
    version: 1,
    filename: "Plate tectonics · Lesson notes",
    quote: t.quote + " " + t.answer,
  };
}
export const simulations: {
  title: string;
  description: string;
  spec: Spec;
  quote: string;
}[] = [
  {
    title: "Building the Himalayas",
    description:
      "Step through a continental collision, from moving plates to mountain uplift.",
    spec: {
      kind: "process",
      version: 1,
      labels: [
        "Plates converge",
        "Continents collide",
        "Rock layers fold",
        "Crust thickens",
        "Surface rises",
      ],
    },
    quote:
      "When two continental plates meet, neither sinks easily. Instead, rock folds and thickens, lifting the surface.",
  },
  {
    title: "A million years of motion",
    description:
      "Adjust the rate of plate motion and see how distance accumulates over time.",
    spec: {
      kind: "plot",
      version: 1,
      fn: "linear",
      a: 3,
      b: 0,
      c: 0,
      range: 10,
    },
    quote:
      "Illustrative model: x is time in millions of years, y is displacement in tens of kilometers. A slope of 3 represents 3 cm per year. Negative x represents the past.",
  },
  {
    title: "Sort the field readings",
    description:
      "Trace merge sort on eight synthetic plate speeds measured in millimeters per year.",
    spec: {
      kind: "merge",
      version: 1,
      values: [38, 12, 54, 21, 72, 46, 29, 63],
    },
    quote:
      "Field exercise · Sort these illustrative speeds from slowest to fastest: 38, 12, 54, 21, 72, 46, 29 and 63 mm/year.",
  },
];
export function makeCourse() {
  const skills: Record<string, Skill> = {};
  let active: Question | undefined,
    version = 0,
    last: { id: string; result: Outcome } | undefined,
    answer = "";
  const graph = (): CourseGraph => ({
    total: topics.length,
    pending: 0,
    nodes: topics.map((t, i) => ({
      id: String(i),
      label: t.label,
      mastery: skills[i]?.mastery ?? null,
      citations: [citation(i)],
    })),
    edges: topics
      .slice(1)
      .map((_, i) => ({
        from: String(i),
        to: String(i + 1),
        kind: "prerequisite",
        citations: [
          {
            ...citation(i + 1),
            quote:
              "Study " +
              topics[i].label +
              " before " +
              topics[i + 1].label +
              " in this sample course.",
          },
        ],
      })),
  });
  function summary(): Summary {
    const stats = Object.values(skills);
    return {
      attempts: stats.reduce((n, s) => n + s.attempts, 0),
      correct: stats.reduce((n, s) => n + s.correct, 0),
      active,
      priorities: rank(graph(), skills, Date.now()),
      canChoose: true,
      canTrace: false,
    };
  }
  function next(): Question {
    if (active) return active;
    const p = summary().priorities[0];
    const quiz = topics[Number(p.id)].quiz;
    const [prompt, key, ...others] = quiz[p.attempts % quiz.length];
    answer = key;
    version++;
    const options = [...others];
    options.splice(version % 3, 0, key);
    active = {
      id: String(version),
      version,
      conceptId: p.id,
      difficulty: p.difficulty,
      kind: "mcq",
      prompt,
      options,
    };
    return active;
  }
  function grade(q: Question, response: string): Outcome {
    if (last?.id === q.id) return last.result;
    if (!active || q.id !== active.id || !active.options?.includes(response))
      throw Error("Choose an answer to continue.");
    const id = active.conceptId,
      old = skills[id],
      correct = response === answer;
    const mastery = updateMastery(old?.mastery ?? prior, correct),
      streak = correct ? (old?.streak ?? 0) + 1 : 0,
      due = Date.now() + interval(streak) * day;
    skills[id] = {
      attempts: (old?.attempts ?? 0) + 1,
      correct: (old?.correct ?? 0) + Number(correct),
      streak,
      mastery,
      due,
    };
    last = {
      id: q.id,
      result: {
        correct,
        answer,
        response,
        citation: citation(Number(id)),
        mastery,
        due,
        method: "exact",
      },
    };
    active = undefined;
    return last.result;
  }
  return { graph, summary, next, grade };
}
export const session = makeCourse();
