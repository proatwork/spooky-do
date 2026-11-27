/** Clock port, so tests can move time (lockout windows, expiry, stale guards). */
export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

let current: Clock = systemClock;

export function clock(): Clock {
  return current;
}

/** Test-only: replace the clock. Returns a function that restores the previous one. */
export function setClock(next: Clock): () => void {
  const previous = current;
  current = next;
  return () => {
    current = previous;
  };
}
