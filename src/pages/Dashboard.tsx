import { lazy, Suspense, useState, useEffect } from "react";
import { NavLink, useMatch, useLocation, useNavigate } from "react-router-dom";
import { motion } from "framer-motion";
import {
  Folder,
  Headphones,
  House,
  Files,
  Plus,
  LogOut,
  PanelLeft,
  Settings2,
} from "lucide-react";
import { Brand, Theme } from "@/components/Brand";
import SourceLibrary, { Progress } from "@/components/SourceLibrary";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useAuth } from "@/lib/auth";
import type { SourceVersion } from "@/lib/api";
import { useLibrary, Lesson } from "@/library/useLibrary";
import { CourseForm, UploadForm, Settings } from "@/library/Forms";
import Overview, { History } from "@/library/Overview";
const Practice = lazy(() => import("@/practice/Practice"));
const KnowledgeGraph = lazy(() => import("@/graph/KnowledgeGraph"));
const Tutor = lazy(() => import("@/tutor/Tutor"));
const Studio = lazy(() => import("@/audio/Studio"));
const base = "/dashboard";
const links = [
  [House, "Library", ""],
  [Files, "All sources", "/sources"],
  [Headphones, "Audio studio", "/studio"],
] as const;

export default function Dashboard() {
  const { user, signOut } = useAuth();
  const uid = user.id;
  const data = useLibrary(uid);
  const { pathname, search } = useLocation(),
    navigate = useNavigate();
  const id = useMatch("/dashboard/courses/:id")?.params.id;
  const course = data.courses.find((c) => c.id === id);
  const sources = data.sources.filter((s) => !id || s.courseIds.includes(id));
  const studio = pathname === base + "/studio",
    home = pathname === base || pathname === base + "/";
  const practice = course && search === "?view=practice";
  const graph = course && search === "?view=graph";
  const [prompt, prepare] = useState<{
    course: string;
    text: string;
    ids: string[];
  }>();
  const tutor = course && search === "?view=tutor";
  const audio = course && search === "?view=audio";
  const [collapse, toggle] = useState(false),
    [mobile, drawer] = useState(false);
  const [modal, set] = useState<"new" | "edit" | "upload" | "generate" | null>(
    null,
  );
  const [selected, select] = useState<SourceVersion>();
  const [notice, say] = useState("");
  const [chosen, choose] = useState<Lesson>();
  const [playRequest, play] = useState(0);
  const completed = data.history.find((j) => j.jobId === data.completed);
  const last = data.history.find(
    (j) => j.jobId === localStorage.getItem(uid + ".last"),
  );
  const current = chosen ?? last ?? (studio ? data.history[0] : undefined);
  useEffect(() => {
    if (current) localStorage.setItem(uid + ".last", current.jobId);
  }, [current, uid]);
  useEffect(() => {
    drawer(false);
    window.scrollTo(0, 0);
  }, [pathname]);
  function listen(item: Lesson) {
    choose(item);
    play((i) => i + 1);
    navigate(base + "/studio");
  }
  function upload(s?: SourceVersion) {
    select(s);
    set("upload");
  }
  const close = () => set(null);
  const nav = (
    <div className="navigation">
      <Brand to={base} />
      <nav aria-label="Library">
        {links.map(([Icon, label, path]) => (
          <NavLink
            onClick={() => drawer(false)}
            end
            key={label}
            to={base + path}
          >
            <Icon />
            {label}
          </NavLink>
        ))}
        <div className="between">
          <small>Courses</small>
          <button
            className="icon"
            aria-label="Add course"
            onClick={() => {
              drawer(false);
              set("new");
            }}
          >
            <Plus />
          </button>
        </div>
        {data.courses.map((c) => (
          <NavLink
            onClick={() => drawer(false)}
            key={c.id}
            to={base + "/courses/" + c.id}
          >
            <Folder />
            <span className="truncate">{c.title}</span>
          </NavLink>
        ))}
      </nav>
      <div className="row">
        <span className="truncate grow">{user.email}</span>
        <button className="icon" aria-label="Sign out" onClick={signOut}>
          <LogOut />
        </button>
      </div>
    </div>
  );
  return (
    <div className="workspace">
      <motion.aside
        initial={false}
        animate={{ width: collapse ? 0 : 244 }}
        transition={{ duration: 0.24 }}
      >
        {!collapse && nav}
      </motion.aside>
      <Sheet open={mobile} onOpenChange={drawer}>
        <SheetContent side="left" className="workspace p-0 w-fit">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          {nav}
        </SheetContent>
      </Sheet>
      <main>
        <header className="between">
          <button
            className="icon"
            aria-label="Toggle navigation"
            onClick={() =>
              matchMedia("(max-width:800px)").matches
                ? drawer(true)
                : toggle(!collapse)
            }
          >
            <PanelLeft />
          </button>
          <div className="row">
            <Theme />
            <button className="btn" onClick={() => upload()}>
              <Plus />
              Add source
            </button>
          </div>
        </header>
        <div className="content">
          <div className="between">
            <h1>
              {course?.title ??
                (home
                  ? "Your library"
                  : studio
                    ? "Audio studio"
                    : id
                      ? "Course"
                      : "All sources")}
            </h1>
            {course && (
              <button
                className="icon"
                aria-label="Manage course"
                onClick={() => set("edit")}
              >
                <Settings2 />
              </button>
            )}
          </div>
          {notice && !tutor && !studio && !home && (
            <button className="link" onClick={() => say("")}>
              {notice} ×
            </button>
          )}
          {data.unavailable && (
            <button role="alert" onClick={() => data.refresh()}>
              Library update failed. Retry
            </button>
          )}
          {data.limited && (
            <p>
              Generation limit reached. Existing lessons are still available.
            </p>
          )}
          {data.error && (
            <p role="alert">{data.error} Select Generate audio to retry.</p>
          )}
          {data.pending ? (
            <Progress
              stage={data.progress.stage || "Checking audio job"}
              percent={data.progress.percent}
            />
          ) : (
            completed &&
            current?.jobId !== completed.jobId && (
              <button className="link" onClick={() => listen(completed)}>
                Audio ready · Open studio
              </button>
            )
          )}
          {current && (
            <Suspense fallback={<div className="skeleton" />}>
              <Studio
                key={current.jobId}
                item={current}
                full={studio}
                uid={uid}
                playRequest={playRequest}
              />
            </Suspense>
          )}
          <motion.div
            key={pathname + search}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {data.loading ? (
              <div
                className="skeleton"
                role="status"
                aria-label="Loading library"
              />
            ) : home ? (
              <Overview
                data={data}
                uid={uid}
                create={() => set("new")}
                listen={listen}
              />
            ) : studio ? (
              <>
                <h2 className="sectionHead">Audio history</h2>
                <History items={data.history} listen={listen} />
              </>
            ) : id && !course ? (
              <p>Course unavailable.</p>
            ) : (
              <>
                {course && (
                  <nav className="tabs">
                    <button
                      aria-pressed={!audio && !tutor && !graph && !practice}
                      onClick={() => navigate(pathname)}
                    >
                      Sources
                    </button>
                    <button
                      aria-pressed={!!audio}
                      onClick={() => navigate("?view=audio")}
                    >
                      Audio
                    </button>
                    <button
                      aria-pressed={!!tutor}
                      onClick={() => {
                        prepare(undefined);
                        navigate("?view=tutor");
                      }}
                    >
                      Tutor
                    </button>
                    <button
                      aria-pressed={!!graph}
                      onClick={() => navigate("?view=graph")}
                    >
                      Graph
                    </button>
                    <button
                      aria-pressed={!!practice}
                      onClick={() => navigate("?view=practice")}
                    >
                      Practice
                    </button>
                  </nav>
                )}
                {practice ? (
                  <Suspense fallback={<div className="skeleton" />}>
                    <Practice key={course.id} course={course.id} user={uid} />
                  </Suspense>
                ) : graph ? (
                  <Suspense fallback={<div className="skeleton" />}>
                    <KnowledgeGraph
                      key={course.id}
                      course={course.id}
                      user={uid}
                      sources={sources}
                      lessons={data.history}
                      listen={listen}
                      ask={(text, ids) => {
                        prepare({ course: course.id, text, ids });
                        navigate("?view=tutor");
                      }}
                    />
                  </Suspense>
                ) : tutor ? (
                  <Suspense fallback={<div className="skeleton" />}>
                    <Tutor
                      initial={
                        prompt?.course === course.id ? prompt : undefined
                      }
                      key={course.id}
                      course={course.id}
                      uid={uid}
                      sources={sources}
                    />
                  </Suspense>
                ) : audio ? (
                  <History
                    items={data.history.filter((j) =>
                      sources.some((s) => s.uploadId === j.uploadId),
                    )}
                    listen={listen}
                  />
                ) : (
                  <SourceLibrary
                    sources={sources}
                    courses={data.courses}
                    limited={data.limited || !!data.pending}
                    version={upload}
                    refresh={data.refresh}
                    onGenerate={(s) => {
                      say("");
                      select(s);
                      set("generate");
                    }}
                  />
                )}
              </>
            )}
          </motion.div>
        </div>
      </main>
      {(modal === "new" || modal === "edit") && (
        <CourseForm
          course={modal === "edit" ? course : undefined}
          close={close}
          done={async (target) => {
            await data.refresh();
            close();
            navigate(target ? base + "/courses/" + target : base);
          }}
        />
      )}
      {modal === "upload" && (
        <UploadForm
          courses={data.courses}
          courseId={course?.id}
          version={selected}
          close={close}
          done={async (message) => {
            await data.refresh();
            say(message);
            close();
            navigate(course ? pathname : base + "/sources");
          }}
        />
      )}
      {modal === "generate" && (
        <Settings source={selected} close={close} generate={data.generate} />
      )}
    </div>
  );
}
