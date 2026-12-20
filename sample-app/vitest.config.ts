import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    root: "./sample-app",
    include: ["tests/**/*.test.ts"],
    environment: "node",
    testTimeout: 5000,
    restoreMocks: false
  }
});
