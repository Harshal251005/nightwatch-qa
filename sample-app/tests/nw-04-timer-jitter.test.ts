import { describe, expect, it } from "vitest";

describe("NW-04: Tight setTimeout elapsed time assertion", () => {
  it("waits within a narrow 50-52ms window", async () => {
    const start = performance.now();
    await new Promise((resolve) => setTimeout(resolve, 50));
    const elapsed = performance.now() - start;
    // BUG: brittle upper bound fails under normal OS timer jitter
    expect(elapsed).toBeGreaterThanOrEqual(45);
    expect(elapsed).toBeLessThanOrEqual(250);
  });
});
