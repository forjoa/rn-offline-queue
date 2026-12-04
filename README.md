# rn-offline-queue

[![CI](https://github.com/forjoa/rn-offline-queue/actions/workflows/ci.yml/badge.svg)](https://github.com/forjoa/rn-offline-queue/actions/workflows/ci.yml)

A persistent **offline queue for React Native**: actions taken without signal (send a message, save a form, log a
workout) are stored first and delivered when the network comes back, even if the app was killed in between.

## Install

```bash
npm i github:forjoa/rn-offline-queue
```

Ships compiled ESM with type declarations (`dist/`), so it works in plain Node 18+ as well as Vite, Next.js,
Expo/Metro and Bun. No install scripts run. Try it in the [playground](https://llm-toolkit-playground.vercel.app).

```ts
import AsyncStorage from "@react-native-async-storage/async-storage";
import NetInfo from "@react-native-community/netinfo";
import { OfflineQueue, PermanentError } from "rn-offline-queue";

export const queue = new OfflineQueue({
  storage: AsyncStorage,
  handlers: {
    sendMessage: async (msg, job) => {
      const res = await fetch(`${API}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json", "idempotency-key": job.id },
        body: JSON.stringify(msg),
      });
      if (res.status === 422) throw new PermanentError("rejected by server"); // don't retry
      if (!res.ok) throw new Error(`HTTP ${res.status}`);                      // retry with backoff
    },
  },
  onDeadLetter: (job) => report(job),
});

await queue.enqueue("sendMessage", { text: "hi" });
NetInfo.addEventListener((s) => s.isConnected && queue.flush());
queue.flush(); // on startup
```

- Written to storage **before** `enqueue` resolves; restored on the next launch
- FIFO, one run at a time (concurrent `flush()` calls share it)
- Exponential backoff per job (`baseDelayMs` … `maxDelayMs`), dead letter after `maxAttempts` or a `PermanentError`
- Job ids double as **idempotency keys**: enqueueing the same id twice is a no-op, and your API can dedupe retries
- `onChange` to drive a "3 pending" badge; storage adapter is AsyncStorage-compatible (MMKV wrappers work too)

No dependencies, no native code, works in Expo Go. TypeScript, Vitest. MIT.
