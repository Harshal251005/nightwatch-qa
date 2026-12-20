import { describe, expect, it } from "vitest";
import { AsyncCounter } from "../src/helpers.js";

describe("NW-02: Concurrent counter increment race", () => {
  it("increments counter accurately across 5 operations", async () => {
    const counter = new AsyncCounter();
    // BUG: concurrent read-modify-write loses updates
    await Promise.all([
      counter.increment(10),
      counter.increment(10),
      counter.increment(10),
      counter.increment(10),
      counter.increment(10)
    ]);
    expect(counter.getValue()).toBe(5);
  });
});
