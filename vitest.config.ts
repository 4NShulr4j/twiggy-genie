import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    // Every test file gets its own throwaway in-memory database.
    env: { DATABASE_URL: "", PGLITE_DIR: "memory://" },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
