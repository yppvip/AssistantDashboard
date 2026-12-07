import { readCodex } from './codex.js';
import { UsageTracker } from './usage-tracker.js';

export function resetCardsFrom(source) {
  if (!source || !Number.isSafeInteger(source.availableCount) || source.availableCount < 0) return null;
  return {
    availableCount: source.availableCount,
    cards: Array.isArray(source.credits) ? source.credits.map(card => ({
      name: typeof card.title === 'string' && card.title ? card.title : '额度重置卡',
      expiresAt: Number.isSafeInteger(card.expiresAt) && card.expiresAt > 0 && card.expiresAt <= 8640000000000 ? card.expiresAt * 1000 : null,
      status: typeof card.status === 'string' ? card.status : null,
    })) : null,
  };
}

export class Collector {
  constructor(read = readCodex, tracker = new UsageTracker()) {
    this.read = read;
    this.tracker = tracker;
    this.data = null;
    this.threads = [];
    this.error = null;
  }

  sample() {
    if (!this.sampling) this.sampling = this.tracker.sample(this.threads).then(() => { this.sampledAt = Date.now(); }).finally(() => { this.sampling = null; });
    return this.sampling;
  }

  refresh() {
    if (!this.refreshing) this.refreshing = (async () => {
      try {
        const data = await this.read();
        if (data[4]) this.threads = data[4].data || [];
        await this.sample();
        this.data = data;
        this.updatedAt = Date.now();
        this.error = null;
      } catch (error) { this.error = error.message; throw error; }
      finally { this.refreshing = null; }
    })();
    return this.refreshing;
  }

  async overview() {
    if (!this.data) await this.refresh();
    return {
      updatedAt: this.updatedAt,
      sampledAt: this.sampledAt,
      limits: this.data[2]?.rateLimits || null,
      usage: this.data[3] || null,
      resetCards: resetCardsFrom(this.data[2]?.rateLimitResetCredits),
      threads: this.tracker.overview(this.threads),
      threadsAvailable: this.data[4] != null,
      capturedTokens: this.tracker.capturedTokens,
      startedAt: this.tracker.startedAt,
      warning: this.error,
    };
  }
}
