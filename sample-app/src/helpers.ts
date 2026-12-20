export interface CacheEntry<T> {
  value: T;
  updatedAt: number;
}

export class AsyncCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();

  async setDelayed(key: string, value: T, delayMs: number): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    this.store.set(key, { value, updatedAt: Date.now() });
  }

  get(key: string): T | undefined {
    return this.store.get(key)?.value;
  }
}

export class AsyncCounter {
  private value = 0;

  async increment(delayMs = 5): Promise<number> {
    const current = this.value;
    await new Promise((resolve) => setTimeout(resolve, delayMs));
    this.value = current + 1;
    return this.value;
  }

  getValue(): number {
    return this.value;
  }
}

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

export function computeBackoffMs(attempt: number, rng: () => number = Math.random): number {
  const base = Math.min(1000, 50 * Math.pow(2, attempt));
  const jitter = Math.floor(rng() * 50);
  return base + jitter;
}

export function pickItem<T>(items: readonly T[], rng: () => number = Math.random): T {
  const index = Math.floor(rng() * items.length);
  return items[index];
}

export function generateRequestId(prefix: string, rng: () => number = Math.random): string {
  const num = Math.floor(rng() * 10000);
  return `${prefix}-${String(num).padStart(4, "0")}`;
}
