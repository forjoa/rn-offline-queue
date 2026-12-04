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
export declare class PermanentError extends Error {
    constructor(message: string);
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
export declare class OfflineQueue {
    private jobs;
    private loaded;
    private flushing;
    private readonly o;
    constructor(opts: QueueOptions);
    private load;
    private save;
    enqueue<P>(type: string, payload: P, id?: string): Promise<Job<P>>;
    pending(): Promise<readonly Job[]>;
    /** Runs every due job once, in order. Concurrent calls share one run. */
    flush(): Promise<{
        done: number;
        failed: number;
    }>;
    private run;
}
/** In-memory Storage for tests and web previews. */
export declare const memoryStorage: () => Storage & {
    data: Map<string, string>;
};
