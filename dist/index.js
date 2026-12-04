export class PermanentError extends Error {
    constructor(message) {
        super(message);
        this.name = "PermanentError";
    }
}
/**
 * Jobs are written to storage before `enqueue` resolves, so they survive the app being
 * killed. `flush()` runs due jobs in FIFO order; call it on startup and whenever
 * connectivity returns (e.g. from NetInfo). Job ids double as idempotency keys for your API.
 */
export class OfflineQueue {
    jobs = [];
    loaded = null;
    flushing = null;
    o;
    constructor(opts) {
        this.o = { key: "offline-queue:v1", maxAttempts: 8, baseDelayMs: 2000, maxDelayMs: 5 * 60_000, now: Date.now, ...opts };
    }
    load() {
        this.loaded ??= this.o.storage.getItem(this.o.key).then((raw) => {
            this.jobs = raw ? JSON.parse(raw) : [];
        });
        return this.loaded;
    }
    async save() {
        await this.o.storage.setItem(this.o.key, JSON.stringify(this.jobs));
        this.o.onChange?.(this.jobs);
    }
    async enqueue(type, payload, id = `${this.o.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`) {
        if (!this.o.handlers[type])
            throw new Error(`No handler for job type "${type}"`);
        await this.load();
        const existing = this.jobs.find((j) => j.id === id);
        if (existing)
            return existing; // idempotent enqueue
        const now = this.o.now();
        const job = { id, type, payload, attempts: 0, createdAt: now, notBefore: now };
        this.jobs.push(job);
        await this.save();
        return job;
    }
    async pending() {
        await this.load();
        return this.jobs;
    }
    /** Runs every due job once, in order. Concurrent calls share one run. */
    flush() {
        this.flushing ??= this.run().finally(() => {
            this.flushing = null;
        });
        return this.flushing;
    }
    async run() {
        await this.load();
        let done = 0;
        let failed = 0;
        for (const job of [...this.jobs]) {
            if (job.notBefore > this.o.now())
                continue;
            try {
                await this.o.handlers[job.type](job.payload, job);
                this.jobs = this.jobs.filter((j) => j.id !== job.id);
                done++;
            }
            catch (err) {
                failed++;
                job.attempts++;
                job.lastError = err instanceof Error ? err.message : String(err);
                if (err instanceof PermanentError || job.attempts >= this.o.maxAttempts) {
                    this.jobs = this.jobs.filter((j) => j.id !== job.id);
                    this.o.onDeadLetter?.(job);
                }
                else {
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
export const memoryStorage = () => {
    const data = new Map();
    return { data, getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => void data.set(k, v) };
};
//# sourceMappingURL=index.js.map