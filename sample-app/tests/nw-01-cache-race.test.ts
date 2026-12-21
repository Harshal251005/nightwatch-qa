import { describe, expect, it } from "vitest";
import { AsyncCache } from "../src/helpers.js";

describe("NW-01: AsyncCache population race", () => {
  it("reads cached value after background write", async () => {
    const cache = new AsyncCache<string>();
    // BUG: fires async write without awaiting completion
    await cache.setDelayed("session:token", "tok_live_99", 25);
    expect(cache.get("session:token")).toBe("tok_live_99");
  });
});
