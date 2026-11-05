import { readCodex } from './codex.js';
import { UsageTracker } from './usage-tracker.js';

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
      threads: this.tracker.overview(this.threads),
      threadsAvailable: this.data[4] != null,
      capturedTokens: this.tracker.capturedTokens,
      startedAt: this.tracker.startedAt,
      warning: this.error,
    };
  }
}
