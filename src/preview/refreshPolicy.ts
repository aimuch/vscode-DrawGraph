/** Wait used while the render cost is unknown or too high to refresh on every edit. */
export const IDLE_DELAY_MS = 400;
/** Renders slower than this only run once typing pauses. */
const SLOW_RENDER_MS = 250;

export interface RefreshDecision {
  delay: number;
  /** `true` restarts a pending wait (refresh after a pause), `false` keeps it (refresh while typing). */
  restart: boolean;
}

/**
 * Decides when a live edit is rendered. Fast diagrams refresh while typing, but never more often
 * than half of the time is spent rendering; slow ones wait for a pause.
 */
export class RefreshPolicy {
  private cost: number | undefined;
  private lastStart = -Infinity;

  constructor(private readonly now: () => number = () => performance.now()) {}

  renderStarted(): void {
    this.lastStart = this.now();
  }

  /** Slow outliers (cold start, GC) are averaged in, a faster render counts at once. */
  renderFinished(ms: number): void {
    this.cost = this.cost === undefined || ms <= this.cost ? ms : (this.cost + ms) / 2;
  }

  /** Forgets the measured cost, e.g. for renders that must stay rare (remote server). */
  reset(): void {
    this.cost = undefined;
  }

  /** @param fixedDelay the user's own delay; always wins over the measured one */
  next(fixedDelay: number | undefined): RefreshDecision {
    if (fixedDelay !== undefined) {
      return { delay: fixedDelay, restart: true };
    }
    if (this.cost === undefined || this.cost > SLOW_RENDER_MS) {
      return { delay: IDLE_DELAY_MS, restart: true };
    }
    return { delay: Math.max(0, this.lastStart + this.cost * 2 - this.now()), restart: false };
  }
}
