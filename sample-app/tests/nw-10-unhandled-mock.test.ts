import { describe, expect, it, vi } from "vitest";

describe("NW-10: Unhandled mock rejection", () => {
  it("handles transient mock rejection gracefully", async () => {
    const fetchUser = vi.fn().mockRejectedValueOnce(new Error("ECONNRESET"));
    // BUG: calls rejecting mock without catching or awaiting rejects matcher
    const result = await fetchUser();
    expect(result).toBeUndefined();
  });
});
