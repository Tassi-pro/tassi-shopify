import { defineConfig } from "vitest/config";

/** Integration tests: call the real Tassi sandbox. Skipped when TASSI_API_KEY is not set. */
export default defineConfig({
  test: {
    include: ["tests/integration/**/*.test.ts"],
    environment: "node",
    testTimeout: 30_000,
    // One sandbox account: the tests run one after the other.
    fileParallelism: false,
  },
});
