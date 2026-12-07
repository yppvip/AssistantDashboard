import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, recentDays, quotaTitle, remainingPercent, resetLabel, sessionStatus, contextUsage, resetCardSummary } from '../public/presentation.js';

test('context is independent of lifetime tokens and preserves unknown limits', () => {
  assert.deepEqual(contextUsage(0, 100), { used: 0, limit: 100, percent: 0 });
  assert.deepEqual(contextUsage(50, null), { used: 50, limit: null, percent: null });
  assert.equal(contextUsage(120, 100).percent, 120);
  assert.equal(contextUsage(NaN, 0).percent, null);
});

test('reset card counts remain authoritative when rows are capped or expiration is unknown', () => {
  const view = resetCardSummary({ availableCount: 4, cards: [{ expiresAt: 3000 }, { expiresAt: 1000 }, { expiresAt: null }] }, 2000);
  assert.equal(view.available, 4);
  assert.deepEqual(view.cards.map(card => card.expiresAt), [1000, 3000, null]);
  assert.equal(view.cards[0].expired, true);
  assert.equal(resetCardSummary(null).available, null);
  assert.equal(resetCardSummary({ availableCount: 0, cards: [] }).available, 0);
  assert.equal(resetCardSummary({ availableCount: 2, cards: null }).detailsKnown, false);
});

test('daily chart uses Beijing midnight and preserves missing days', () => {
  const now = new Date('2026-11-04T16:05:00Z');
  assert.equal(dayKey(now), '2026-11-05');
  const days = recentDays([{ startDate: '2026-11-03', tokens: 200 }, { startDate: '2026-11-05', tokens: 0 }], 3, now);
  assert.deepEqual(days, [{ date: '2026-11-03', tokens: 200 }, { date: '2026-11-04', tokens: null }, { date: '2026-11-05', tokens: 0 }]);
});
test('quota labels follow duration and handle missing percentages', () => {
  assert.equal(quotaTitle(300), '5 小时额度');
  assert.equal(quotaTitle(10080), '周额度');
  assert.equal(quotaTitle(60), '60 分钟额度');
  assert.equal(remainingPercent(23), 77);
  assert.equal(remainingPercent(null), null);
  assert.equal(remainingPercent(105), 0);
});
test('reset text is understandable across Beijing date boundaries', () => {
  const now = new Date('2026-11-05T15:30:00Z');
  const reset = resetLabel(Date.parse('2026-11-05T17:30:00Z') / 1000, now);
  assert.equal(reset.time, '明天 01:30 重置');
  assert.equal(reset.relative, '约 2 小时后');
  assert.equal(resetLabel(null, now).time, '重置时间未知');
  assert.equal(resetLabel(now.getTime() / 1000 - 1, now).relative, '等待刷新额度');
});
test('status lamps distinguish running, completion, intervention and unknown data', () => {
  assert.deepEqual(sessionStatus({ type: 'active' }), { tone: 'running', label: '执行中' });
  assert.deepEqual(sessionStatus({ type: 'completed' }), { tone: 'complete', label: '执行完毕' });
  assert.equal(sessionStatus({ type: 'idle' }).label, '无任务');
  assert.deepEqual(sessionStatus({ type: 'notLoaded' }), { tone: 'idle', label: '状态未知' });
  assert.equal(sessionStatus({ type: 'systemError' }).tone, 'error');
  assert.equal(sessionStatus({ type: 'active', activeFlags: ['waitingOnApproval'] }).label, '等待审批');
  assert.equal(sessionStatus({ type: 'active', activeFlags: ['waitingOnUserInput'] }).tone, 'error');
  assert.deepEqual(sessionStatus({ type: 'completed' }, true), { tone: 'error', label: '连接异常' });
});
