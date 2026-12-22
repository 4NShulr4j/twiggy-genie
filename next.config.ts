import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // PGlite loads its own WASM files at runtime, so it must not be bundled.
  serverExternalPackages: ["@electric-sql/pglite"],
  turbopack: { root: import.meta.dirname },
};

export default nextConfig;
