import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";

describe("NW-03: EventEmitter listener registration race", () => {
  it("receives ready event from worker", async () => {
    const emitter = new EventEmitter();
    let ready = false;
    // BUG: emits before listener is attached
    queueMicrotask(() => {
      emitter.emit("ready");
    });
    await new Promise((resolve) => setTimeout(resolve, 15));
    emitter.once("ready", () => {
      ready = true;
    });
    expect(ready).toBe(true);
  });
});
