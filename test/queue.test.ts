import { describe, expect, it, vi } from "vitest";
import { memoryStorage, OfflineQueue, PermanentError } from "../src/index.js";

const setup = (handler: (p: any) => Promise<void>, extra = {}) => {
  let t = 1000;
  const storage = memoryStorage();
  const make = () => new OfflineQueue({ storage, handlers: { send: handler }, now: () => t, baseDelayMs: 100, ...extra });
  return { storage, make, advance: (ms: number) => (t += ms) };
};

describe("OfflineQueue", () => {
  it("persists jobs and processes them in order after a restart", async () => {
    const seen: number[] = [];
    const { make } = setup(async (p) => void seen.push(p.n));
    const q1 = make();
    await q1.enqueue("send", { n: 1 });
    await q1.enqueue("send", { n: 2 });

    const q2 = make(); // app restarted
    expect(await q2.flush()).toEqual({ done: 2, failed: 0 });
    expect(seen).toEqual([1, 2]);
    expect(await q2.pending()).toHaveLength(0);
  });

  it("is idempotent by job id", async () => {
    const { make } = setup(async () => {});
    const q = make();
    await q.enqueue("send", { n: 1 }, "msg-42");
    await q.enqueue("send", { n: 1 }, "msg-42");
    expect(await q.pending()).toHaveLength(1);
  });

  it("backs off after a failure and retries when due", async () => {
    const handler = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    const { make, advance } = setup(handler);
    const q = make();
    await q.enqueue("send", {});
    expect(await q.flush()).toEqual({ done: 0, failed: 1 });
    expect((await q.pending())[0]).toMatchObject({ attempts: 1, lastError: "offline", notBefore: 1100 });

    expect(await q.flush()).toEqual({ done: 0, failed: 0 }); // not due yet
    advance(100);
    expect(await q.flush()).toEqual({ done: 1, failed: 0 });
  });

  it("dead-letters permanent errors and jobs out of attempts", async () => {
    const dead: string[] = [];
    const { make, advance } = setup(
      async (p) => {
        if (p.bad) throw new PermanentError("422 invalid");
        throw new Error("500");
      },
      { maxAttempts: 2, onDeadLetter: (j: { lastError?: string }) => dead.push(j.lastError!) },
    );
    const q = make();
    await q.enqueue("send", { bad: true });
    await q.enqueue("send", { bad: false });
    await q.flush();
    advance(1000);
    await q.flush();
    expect(dead).toEqual(["422 invalid", "500"]);
    expect(await q.pending()).toHaveLength(0);
  });

  it("shares one run between concurrent flushes and rejects unknown types", async () => {
    const handler = vi.fn(async () => {});
    const { make } = setup(handler);
    const q = make();
    await q.enqueue("send", {});
    await Promise.all([q.flush(), q.flush()]);
    expect(handler).toHaveBeenCalledTimes(1);
    await expect(q.enqueue("nope", {})).rejects.toThrow(/No handler/);
  });
});
