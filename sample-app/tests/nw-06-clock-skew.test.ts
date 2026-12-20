import { describe, expect, it } from "vitest";

describe("NW-06: Millisecond clock boundary assertion", () => {
  it("verifies token timestamp is strictly in the past", async () => {
    const issuedAt = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 5));
    const now = Date.now();
    // BUG: same-millisecond execution makes now > issuedAt false
    expect(now).toBeGreaterThan(issuedAt);
  });
});
