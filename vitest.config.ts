import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "server-only": path.resolve(__dirname, "tests/server-only-stub.ts"), "@": path.resolve(__dirname) } },
  test: { include: ["tests/**/*.test.ts"], setupFiles: ["tests/setup-env.ts"], testTimeout: 300_000 },
});
