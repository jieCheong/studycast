import {lazy,Suspense} from "react"
import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

import "./studio.css";
document.documentElement.classList.toggle(
  "dark",
  localStorage.getItem("theme") === "dark",
);
const Demo=lazy(()=>import("./visual/Demo"))
createRoot(document.getElementById("root")!).render(location.pathname==="/demo/visuals"?<Suspense fallback={<p>Loading examples…</p>}><Demo/></Suspense>:<App />);
