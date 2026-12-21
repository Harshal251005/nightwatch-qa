import { describe, expect, it } from "vitest";
import { AsyncCache } from "../src/helpers.js";

describe("NW-13: Async timeout race condition", () => {
  it("resolves async operation before timeout deadline", async () => {
    const cache = new AsyncCache<string>();
    // Fixed: await cache.setDelayed to ensure async write completes
    await cache.setDelayed("session:timeout", "tok_timeout_13", 10);
    expect(cache.get("session:timeout")).toBe("tok_timeout_13");
  });
});
