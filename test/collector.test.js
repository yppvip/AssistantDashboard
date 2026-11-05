import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collector } from '../src/collector.js';

test('shares concurrent reads and retains the last account snapshot on failure', async () => {
  let calls = 0;
  const tracker = { sample: async () => {}, overview: () => [], startedAt: 100, capturedTokens: 50 };
  const collector = new Collector(async () => { calls++; if (calls > 1) throw new Error('Offline'); return { 2: { rateLimits: { primary: {} } }, 3: null, 4: { data: [] } }; }, tracker);
  await Promise.all([collector.refresh(), collector.refresh()]);
  assert.equal(calls, 1);
  const first = await collector.overview();
  assert.equal(first.capturedTokens, 50);
  await assert.rejects(collector.refresh(), /Offline/);
  const second = await collector.overview();
  assert.deepEqual(second.limits, first.limits);
  assert.equal(second.updatedAt, first.updatedAt);
  assert.equal(second.warning, 'Offline');
});
