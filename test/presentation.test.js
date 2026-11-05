import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey, recentDays, quotaTitle, remainingPercent, resetLabel } from '../public/presentation.js';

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
