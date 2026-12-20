import { describe, expect, it } from "vitest";

function debounce(fn: () => void, waitMs: number): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(fn, waitMs);
  };
}

describe("NW-05: Debounce window timing flake", () => {
  it("fires debounced callback after 50ms", async () => {
    let calls = 0;
    const trigger = debounce(() => {
      calls += 1;
    }, 50);
    trigger();
    trigger();
    // BUG: checks before 50ms debounce window elapses
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(calls).toBe(1);
  });
});
