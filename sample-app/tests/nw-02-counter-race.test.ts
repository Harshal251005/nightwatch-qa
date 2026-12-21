import { describe, expect, it } from "vitest";
import { AsyncCounter } from "../src/helpers.js";

describe("NW-02: Concurrent counter increment race", () => {
  it("increments counter accurately across 5 operations", async () => {
    const counter = new AsyncCounter();
    // BUG: concurrent read-modify-write loses updates
    for (let i = 0; i < 5; i += 1) {
      await counter.increment(10);
    }
    expect(counter.getValue()).toBe(5);
  });
});
