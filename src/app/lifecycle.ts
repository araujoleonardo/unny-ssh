import type { DirtyBuffer } from "../ipc/lifecycle";
import type { VaultStatus } from "../ipc/contracts";
export interface LockParticipant {
  capture(): Promise<DirtyBuffer[]>;
}
export class LockCoordinator {
  private participants = new Set<LockParticipant>();
  private busy = false;
  constructor(
    private effects: {
      hide(): void;
      restore(): void;
      persist(buffers: DirtyBuffer[]): Promise<VaultStatus>;
      finish(status: VaultStatus): void;
      failed(error: unknown): void;
    },
  ) {}
  register(participant: LockParticipant) {
    this.participants.add(participant);
    return () => this.participants.delete(participant);
  }
  async lock() {
    if (this.busy) return;
    this.busy = true;
    let buffers: DirtyBuffer[] = [];
    this.effects.hide();
    try {
      for (const p of this.participants) buffers.push(...(await p.capture()));
      const status = await this.effects.persist(buffers);
      this.effects.finish(status);
    } catch (error) {
      this.effects.restore();
      this.effects.failed(error);
    } finally {
      for (const b of buffers) b.text = "";
      buffers = [];
      this.busy = false;
    }
  }
}
export class IdleLock {
  private lastActivity: number;
  private lastTick: number;
  constructor(
    private now: () => number,
    private minutes: () => number,
    private lock: (reason: "idle" | "resume") => void,
  ) {
    this.lastActivity = this.lastTick = now();
  }
  activity() {
    this.lastActivity = this.now();
  }
  reset() {
    this.lastActivity = this.lastTick = this.now();
  }
  tick() {
    const now = this.now(),
      gap = now - this.lastTick;
    this.lastTick = now;
    if (gap > 30_000 || gap < 0) {
      this.lock("resume");
      this.lastActivity = now;
    } else if (now - this.lastActivity >= this.minutes() * 60_000) {
      this.lock("idle");
      this.lastActivity = now;
    }
  }
}
export function lockMinutes() {
  const n = Number(localStorage.getItem("unny.lock-minutes") ?? 15);
  return Number.isInteger(n) && n >= 1 && n <= 240 ? n : 15;
}
export type HideLockPolicy = "off" | "delay" | "immediate";
export const HIDE_LOCK_DELAY_MS = 30_000;
const HIDE_LOCK_KEY = "unny.lock-on-hide";
export function lockOnHidePolicy(): HideLockPolicy {
  try {
    const value = localStorage.getItem(HIDE_LOCK_KEY);
    if (value === "off" || value === "delay" || value === "immediate")
      return value;
  } catch {
    /* Fall back to default policy when storage is unavailable. */
  }
  return "delay";
}
export function saveLockOnHidePolicy(policy: HideLockPolicy) {
  try {
    localStorage.setItem(HIDE_LOCK_KEY, policy);
  } catch {
    /* Policy stays active even without storage. */
  }
}
export class VisibilityLock {
  private timer: ReturnType<typeof setTimeout> | undefined;
  constructor(
    private policy: () => HideLockPolicy,
    private lock: () => void,
    private delayMs = HIDE_LOCK_DELAY_MS,
  ) {}
  update(hidden: boolean) {
    this.cancel();
    if (!hidden) return;
    const mode = this.policy();
    if (mode === "immediate") {
      this.lock();
    } else if (mode === "delay") {
      this.timer = setTimeout(() => {
        this.timer = undefined;
        this.lock();
      }, this.delayMs);
    }
  }
  cancel() {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }
}
