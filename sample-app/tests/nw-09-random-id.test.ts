import { describe, expect, it } from "vitest";
import { generateRequestId } from "../src/helpers.js";

describe("NW-09: Unseeded random request ID", () => {
  it("generates reproducible request ID format for audit trace", () => {
    // BUG: unseeded Math.random() makes expected ID non-reproducible
    const id = generateRequestId("req", () => 0);
    expect(id).toBe("req-0000");
  });
});
