import { defineConfig } from "vitest/config";
import { createRequire } from "node:module";

const { isolatedEnv } = createRequire(import.meta.url)("./baseline.cjs");
export default defineConfig({
  envDir: false,
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    setupFiles: ["./src/tests/setup.ts"],
    testTimeout: 15000,
    env: isolatedEnv(process.env),
  },
});
