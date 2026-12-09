/** "Is anyone at this tab?" Live polling pauses after IDLE_MS with no mouse, key or touch. */

export const IDLE_MS = 2 * 60_000;
const CHECK_MS = 10_000;
// no "scroll": pages scroll themselves (chain follows the ATM), which is not a person
const EVENTS = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const;

export type IdleStore = {
  /** Someone moved, typed or tapped. */
  touch: (now?: number) => void;
  /** Re-check the clock; returns true when the state changed. */
  check: (now?: number) => boolean;
  idle: () => boolean;
  subscribe: (fn: () => void) => () => void;
};

export function createIdleStore(timeoutMs = IDLE_MS, start = Date.now()): IdleStore {
  let last = start;
  let idle = false;
  const subs = new Set<() => void>();
  const emit = () => subs.forEach((fn) => fn());
  return {
    touch(now = Date.now()) {
      last = now;
      if (idle) {
        idle = false;
        emit();
      }
    },
    check(now = Date.now()) {
      const next = now - last >= timeoutMs;
      if (next === idle) return false;
      idle = next;
      emit();
      return true;
    },
    idle: () => idle,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
  };
}

let shared: IdleStore | null = null;

/** One store per page, wired to the window on first use (browser only). */
export function idleStore(): IdleStore {
  if (shared) return shared;
  const store = createIdleStore();
  shared = store;
  if (typeof window !== "undefined") {
    const touch = () => store.touch();
    for (const e of EVENTS) window.addEventListener(e, touch, { passive: true, capture: true });
    // coming back to a hidden tab counts as activity
    document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && store.touch());
    setInterval(() => store.check(), CHECK_MS);
  }
  return store;
}
