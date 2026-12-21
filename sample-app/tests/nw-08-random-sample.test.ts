import { describe, expect, it } from "vitest";
import { pickItem } from "../src/helpers.js";

describe("NW-08: Unseeded random winner selection", () => {
  it("selects deterministic canary node from pool", () => {
    const nodes = ["node-a", "node-b", "node-c", "node-d"] as const;
    // BUG: unseeded Math.random() picks different nodes across runs
    const chosen = pickItem(nodes, () => 0);
    expect(chosen).toBe("node-a");
  });
});
