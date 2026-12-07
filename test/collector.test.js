import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Collector, resetCardsFrom } from '../src/collector.js';

test('reset cards preserve authoritative count and distinguish missing from empty details', () => {
  assert.equal(resetCardsFrom(null), null);
  assert.deepEqual(resetCardsFrom({ availableCount: 2, credits: null }), { availableCount: 2, cards: null });
  assert.deepEqual(resetCardsFrom({ availableCount: 0, credits: [] }), { availableCount: 0, cards: [] });
  assert.deepEqual(resetCardsFrom({ availableCount: 3, credits: [{ title: '赠送重置卡', expiresAt: 1800000000, status: 'available', id: 'private' }] }), {
    availableCount: 3, cards: [{ name: '赠送重置卡', expiresAt: 1800000000000, status: 'available' }],
  });
});

test('shares concurrent reads and retains the last account snapshot on failure', async () => {
  let calls = 0;
  const tracker = { sample: async () => {}, overview: () => [], startedAt: 100, capturedTokens: 50 };
  const collector = new Collector(async () => { calls++; if (calls > 1) throw new Error('Offline'); return { 2: { rateLimits: { primary: {} }, rateLimitResetCredits: { availableCount: 2, credits: null } }, 3: null, 4: { data: [] } }; }, tracker);
  await Promise.all([collector.refresh(), collector.refresh()]);
  assert.equal(calls, 1);
  const first = await collector.overview();
  assert.equal(first.capturedTokens, 50);
  assert.deepEqual(first.resetCards, { availableCount: 2, cards: null });
  await assert.rejects(collector.refresh(), /Offline/);
  const second = await collector.overview();
  assert.deepEqual(second.limits, first.limits);
  assert.deepEqual(second.resetCards, first.resetCards);
  assert.equal(second.updatedAt, first.updatedAt);
  assert.equal(second.warning, 'Offline');
});
