import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    // Every test file gets its own throwaway in-memory database. With TEST_DATABASE_URL
    // set, the files share a real Postgres instead, so they run one at a time.
    env: { DATABASE_URL: process.env.TEST_DATABASE_URL ?? "", PGLITE_DIR: "memory://" },
    fileParallelism: !process.env.TEST_DATABASE_URL,
    setupFiles: ["./tests/reset-database.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
