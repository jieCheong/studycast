import { vi } from "vitest";
import "@testing-library/jest-dom";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => {},
  }),
});

vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("External test request blocked"); }));
vi.stubGlobal("XMLHttpRequest", class { constructor() { throw new Error("External test request blocked"); } });
