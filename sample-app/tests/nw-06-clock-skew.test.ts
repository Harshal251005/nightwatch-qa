import { describe, expect, it } from "vitest";

describe("NW-06: Millisecond clock boundary assertion", () => {
  it("verifies token timestamp is strictly in the past", () => {
    const issuedAt = Date.now();
    const now = Date.now();
    // BUG: same-millisecond execution makes now > issuedAt false
    expect(now).toBeGreaterThan(issuedAt);
  });
});
