import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowRight,
  BookOpen,
  ChartSpline,
  Headphones,
  MessagesSquare,
  Network,
  NotebookPen,
  Play,
} from "lucide-react";
import { Brand, Theme } from "@/components/Brand";
import Player from "@/audio/Player";
import { Explorer } from "@/graph/KnowledgeGraph";
import Practice from "@/practice/Practice";
import {
  audio,
  citation,
  session,
  simulations,
  topics,
  transcript,
} from "./course";
import "./demo.css";
const Canvas = lazy(() => import("@/visual/Canvas"));
const tabs = [
  ["tutor", "Tutor", MessagesSquare],
  ["simulations", "Simulations", ChartSpline],
  ["graph", "Graph", Network],
  ["practice", "Practice", NotebookPen],
  ["audio", "Audio", Headphones],
] as const;
function Mountains() {
  return (
    <svg viewBox="0 0 520 202" aria-hidden="true" className="terrain">
      <circle cx="348" cy="68" r="43" fill="#f9c772" />
      <path
        d="M0 147 88 97 118 112 228 49 280 98 357 84 418 102 468 73 520 106V202H0Z"
        fill="#b7a9ea"
      />
      <path
        d="M0 157 113 111 157 138 286 22 329 68 350 63 421 121 457 107 520 136V202H0Z"
        fill="#7861cd"
      />
      <path
        d="M286 22 329 68 350 63 389 96 346 82 329 93 305 68 294 72 270 50 226 86Z"
        fill="#fff"
      />
      <path d="M286 22 270 50 207 128 157 138Z" fill="#d8d2ff" />
      <path
        d="M0 166 83 143 138 154 200 132 263 124 292 94 360 128 392 119 437 144 520 125V202H0Z"
        fill="#503898"
      />
      <path d="M0 173 Q120 198 245 144T520 162V202H0Z" fill="#30215e" />
      {[0, 1, 2, 3].map((i) => (
        <path
          key={i}
          d="M0 178 Q120 203 245 149T520 167"
          fill="none"
          stroke="#a89de2"
          strokeWidth="1.4"
          transform={"translate(0 " + i * 8 + ")"}
        />
      ))}
    </svg>
  );
}
export default function Workspace() {
  const [params, change] = useSearchParams();
  const view = tabs.find(([key]) => key === params.get("view"))?.[0] ?? "tutor";
  const selected = Number(params.get("topic"));
  const i = Number.isInteger(selected) && topics[selected] ? selected : 0;
  const topic = topics[i];
  const [example, open] = useState<number>();
  const scene = simulations[example];
  function ask(text: string) {
    const index = topics.findIndex((t) =>
      text.startsWith("Explain " + t.label + " "),
    );
    if (index >= 0) change({ view: "tutor", topic: String(index) });
    else open(0);
  }
  return (
    <div className="portfolio">
      <header className="between">
        <Brand />
        <div className="row">
          <span>Offline demo</span>
          <Theme />
        </div>
      </header>
      <main>
        <section className="courseCover">
          <div>
            <small>Earth science · Sample course</small>
            <h1>Plate tectonics</h1>
            <p>
              How a few centimeters of movement each year can build the
              Himalayas.
            </p>
          </div>
          <Mountains />
        </section>
        <nav aria-label="Course workspace">
          {tabs.map(([key, label, Icon]) => (
            <Link
              key={key}
              to={"?view=" + key}
              aria-current={view === key ? "page" : undefined}
            >
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
        {view === "tutor" && (
          <div className="tutorSample">
            <section>
              <h2>Sample tutor</h2>
              <p className="muted">
                Choose a question to see a prerecorded example. Live AI is off.
              </p>
              <div className="prompts">
                {topics.map((t, j) => (
                  <button
                    key={j}
                    aria-pressed={i === j}
                    onClick={() => change({ view: "tutor", topic: String(j) })}
                  >
                    {t.question}
                    <ArrowRight />
                  </button>
                ))}
              </div>
            </section>
            <article key={i}>
              <p className="asked">{topic.question}</p>
              <h3>
                <img alt="" width="24" src="/mark.svg" />
                StudyCast tutor
              </h3>
              <p>{topic.answer}</p>
              <details>
                <summary>
                  <BookOpen />
                  Lesson excerpt
                </summary>
                <blockquote>{topic.quote}</blockquote>
              </details>
              <div className="row flex-wrap">
                <button className="btn" onClick={() => open(0)}>
                  <Play />
                  Simulate collision
                </button>
                <Link className="btn secondary" to="?view=audio">
                  <Headphones />
                  Listen
                </Link>
              </div>
            </article>
          </div>
        )}
        {view === "simulations" && (
          <section className="examples">
            <h2>Interactive simulations</h2>
            <p className="muted">
              Explore the lesson with step controls and illustrative data.
            </p>
            {simulations.map((s, j) => (
              <button key={j} onClick={() => open(j)}>
                <span>0{j + 1}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.description}</p>
                </div>
                <Play />
              </button>
            ))}
          </section>
        )}
        {view === "graph" && (
          <section className="knowledge">
            <h2>Knowledge graph</h2>
            <p className="muted">
              Select a concept to explore its prerequisites and lesson notes.
            </p>
            <Explorer
              graph={session.graph()}
              ask={ask}
              lessons={[
                {
                  jobId: "demo",
                  uploadId: "earth",
                  filename: "Plate tectonics",
                  createdAt: "",
                  audioUrl: audio,
                },
              ]}
              listen={() => change({ view: "audio" })}
            />
          </section>
        )}
        {view === "practice" && (
          <Practice course="tectonics" user="offline" local={session} />
        )}
        {view === "audio" && (
          <section className="demoSound">
            <small>Prerecorded lesson</small>
            <h2>How mountains rise</h2>
            <Player url={audio} storageKey="demo.tectonics.time" />
            <h3>Transcript</h3>
            <p>{transcript}</p>
            <Link className="link" to="?view=practice">
              Practice this lesson →
            </Link>
          </section>
        )}
      </main>
      <footer>
        Sample course · No live AI or account needed. Practice resets on reload.
      </footer>
      {scene && (
        <Suspense fallback={<p role="status">Opening simulation…</p>}>
          <Canvas
            demo
            initial={scene.spec}
            citation={{
              ...citation(0),
              filename: scene.title,
              quote: scene.quote,
            }}
            close={() => open(undefined)}
            busy={false}
            follow={() => {}}
          />
        </Suspense>
      )}
    </div>
  );
}
