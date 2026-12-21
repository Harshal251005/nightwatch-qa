import { describe, expect, it, vi } from "vitest";

const configService = {
  getTimeoutMs: () => 3000
};

describe("NW-11: Missing spy cleanup and stub return", () => {
  it("returns mocked timeout without leaking spy state", () => {
    const spy = vi.spyOn(configService, "getTimeoutMs").mockReturnValue(1500);
    try {
      expect(configService.getTimeoutMs()).toBe(1500);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});
