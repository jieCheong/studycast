import { Moon, Sun } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
export function Brand({ to = "/" }: { to?: string }) {
  return (
    <Link className="brand" to={to}>
      <img width="34" height="34" src="/mark.svg" alt="" />
      StudyCast
    </Link>
  );
}
export function Theme() {
  const [dark, set] = useState(
    document.documentElement.classList.contains("dark"),
  );
  return (
    <button
      className="icon"
      aria-label={dark ? "Light mode" : "Dark mode"}
      onClick={() => {
        document.documentElement.classList.toggle("dark", !dark);
        localStorage.setItem("theme", dark ? "light" : "dark");
        set(!dark);
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}
