import { describe, expect, it } from "vitest";
import { computeBackoffMs } from "../src/helpers.js";

describe("NW-07: Unseeded random backoff jitter", () => {
  it("produces deterministic jittered backoff for attempt 1", () => {
    // BUG: uses unseeded Math.random(), causing non-deterministic result
    const delay = computeBackoffMs(1, () => 0);
    expect(delay).toBe(100);
  });
});
