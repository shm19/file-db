import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Each test gets a fresh temp DB file, so tests are independent.
    globals: false,
  },
});
