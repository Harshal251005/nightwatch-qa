import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";

describe("NW-03: EventEmitter listener registration race", () => {
  it("receives ready event from worker", async () => {
    const emitter = new EventEmitter();
    let ready = false;
    // BUG: emits before listener is attached
    const readyPromise = new Promise<void>((resolve) => {
      emitter.once("ready", () => {
        ready = true;
        resolve();
      });
    });
    queueMicrotask(() => {
      emitter.emit("ready");
    });
    await readyPromise;
    expect(ready).toBe(true);
  });
});
