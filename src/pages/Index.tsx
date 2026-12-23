import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  FileUp,
  Headphones,
  SlidersHorizontal,
} from "lucide-react";
import { motion } from "framer-motion";
import { Brand, Theme } from "@/components/Brand";
import Player from "@/audio/Player";
import { useAuth } from "@/lib/auth";
const steps = [
  [
    FileUp,
    "Explore the lesson",
    "Listen to a short lesson and follow a sample tutor conversation about the Himalayas.",
  ],
  [
    SlidersHorizontal,
    "See the connections",
    "Step through a simulation and explore the course knowledge graph.",
  ],
  [
    Headphones,
    "Practice and review",
    "Answer questions that adapt to your results in this session. No live AI calls.",
  ],
] as const;
export default function Index() {
  const [playing, set] = useState(false);
  const { user } = useAuth();
  const portfolio = import.meta.env.VITE_PORTFOLIO === "true";
  return (
    <div className="landing">
      <header>
        <Brand />
        <nav>
          <a href="#how">Explore the course</a>
          <a href="#demo">Listen to demo</a>
        </nav>
        <div className="row">
          <Theme />
          {!portfolio && (
            <Link to={user ? "/dashboard" : "/auth"}>
              {user ? "Library" : "Log in"}
            </Link>
          )}
          <Link className="btn" to="/demo">
            Try Demo <ArrowRight />
          </Link>
        </div>
      </header>
      <main>
        <section className="hero">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55 }}
          >
            <h1>
              One course,
              <br />
              many <em>ways</em> to learn.
            </h1>
            <p>
              Explore a concept with an AI tutor, see it in motion and test what
              you know. Try a sample course without signing in.
            </p>
            <div className="row">
              <Link className="btn" to="/demo">
                Try Demo
                <ArrowRight />
              </Link>
              <a
                href="#demo"
                onClick={() =>
                  document
                    .querySelector<HTMLAudioElement>("#demo audio")
                    ?.play()
                    .catch(() => {})
                }
              >
                <Headphones /> Listen to demo
              </a>
            </div>
          </motion.div>
          <motion.div
            id="demo"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6 }}
          >
            <div className="album" aria-hidden="true">
              <div className={"vinyl " + (playing ? "spinning" : "")}>
                <div />
              </div>
              <div className="sleeve">
                <span>EARTH SCIENCE</span>
                <strong>
                  Plate
                  <br />
                  Tectonics
                </strong>
                <img src="/mark.svg" alt="" />
              </div>
            </div>
            <div className="sample">
              <div className="between">
                <b>Plate Tectonics</b>
                <span>Prerecorded lesson</span>
              </div>
              <Player url="/tectonics.wav" onPlayChange={set} />
            </div>
          </motion.div>
        </section>
        <section id="how">
          <h2>Inside the demo</h2>
          <div>
            {steps.map(([Icon, title, copy], i) => (
              <motion.article
                key={title}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.08 }}
              >
                <Icon />
                <h3>{title}</h3>
                <p>{copy}</p>
              </motion.article>
            ))}
          </div>
        </section>
      </main>
      <footer>
        <Brand />
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </footer>
    </div>
  );
}
