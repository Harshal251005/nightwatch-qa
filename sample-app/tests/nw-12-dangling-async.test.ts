import { describe, expect, it, vi } from "vitest";

async function dispatchJob(notify: (status: string) => Promise<void>): Promise<string> {
  await notify("dispatched");
  return "ok";
}

describe("NW-12: Unhandled async mock callback", () => {
  it("propagates or handles async notifier mock cleanly", async () => {
    const notify = vi.fn(async (_status: string) => {
      throw new Error("Webhook timeout");
    });
    // BUG: does not assert rejection or mock resolved value
    const status = await dispatchJob(notify);
    expect(status).toBe("ok");
  });
});
