/** Same shape as @react-native-async-storage/async-storage (getItem/setItem), so you can pass it directly. */
export interface Storage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface Job<P = unknown> {
  id: string;
  type: string;
  payload: P;
  attempts: number;
  createdAt: number;
  /** Not retried before this time (ms epoch). */
  notBefore: number;
  lastError?: string;
}

export type Handler = (payload: any, job: Job) => Promise<void>;

export class PermanentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PermanentError";
  }
}

export interface QueueOptions {
  storage: Storage;
  handlers: Record<string, Handler>;
  key?: string;
  maxAttempts?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  now?: () => number;
  onDeadLetter?: (job: Job) => void;
  onChange?: (jobs: readonly Job[]) => void;
}

/**
 * Jobs are written to storage before `enqueue` resolves, so they survive the app being
 * killed. `flush()` runs due jobs in FIFO order; call it on startup and whenever
 * connectivity returns (e.g. from NetInfo). Job ids double as idempotency keys for your API.
 */
export class OfflineQueue {
  private jobs: Job[] = [];
  private loaded: Promise<void> | null = null;
  private flushing: Promise<{ done: number; failed: number }> | null = null;
  private readonly o: Required<Omit<QueueOptions, "onDeadLetter" | "onChange">> & Pick<QueueOptions, "onDeadLetter" | "onChange">;

  constructor(opts: QueueOptions) {
    this.o = { key: "offline-queue:v1", maxAttempts: 8, baseDelayMs: 2000, maxDelayMs: 5 * 60_000, now: Date.now, ...opts };
  }

  private load() {
    this.loaded ??= this.o.storage.getItem(this.o.key).then((raw) => {
      this.jobs = raw ? (JSON.parse(raw) as Job[]) : [];
    });
    return this.loaded;
  }

  private async save() {
    await this.o.storage.setItem(this.o.key, JSON.stringify(this.jobs));
    this.o.onChange?.(this.jobs);
  }

  async enqueue<P>(type: string, payload: P, id = `${this.o.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`): Promise<Job<P>> {
    if (!this.o.handlers[type]) throw new Error(`No handler for job type "${type}"`);
    await this.load();
    const existing = this.jobs.find((j) => j.id === id);
    if (existing) return existing as Job<P>; // idempotent enqueue
    const now = this.o.now();
    const job: Job<P> = { id, type, payload, attempts: 0, createdAt: now, notBefore: now };
    this.jobs.push(job);
    await this.save();
    return job;
  }

  async pending(): Promise<readonly Job[]> {
    await this.load();
    return this.jobs;
  }

  /** Runs every due job once, in order. Concurrent calls share one run. */
  flush(): Promise<{ done: number; failed: number }> {
    this.flushing ??= this.run().finally(() => {
      this.flushing = null;
    });
    return this.flushing;
  }

  private async run() {
    await this.load();
    let done = 0;
    let failed = 0;
    for (const job of [...this.jobs]) {
      if (job.notBefore > this.o.now()) continue;
      try {
        await this.o.handlers[job.type]!(job.payload, job);
        this.jobs = this.jobs.filter((j) => j.id !== job.id);
        done++;
      } catch (err) {
        failed++;
        job.attempts++;
        job.lastError = err instanceof Error ? err.message : String(err);
        if (err instanceof PermanentError || job.attempts >= this.o.maxAttempts) {
          this.jobs = this.jobs.filter((j) => j.id !== job.id);
          this.o.onDeadLetter?.(job);
        } else {
          const delay = Math.min(this.o.maxDelayMs, this.o.baseDelayMs * 2 ** (job.attempts - 1));
          job.notBefore = this.o.now() + delay;
        }
      }
      await this.save();
    }
    return { done, failed };
  }
}

/** In-memory Storage for tests and web previews. */
export const memoryStorage = (): Storage & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
};
