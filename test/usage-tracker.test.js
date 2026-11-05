import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, appendFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UsageTracker } from '../src/usage-tracker.js';

const event = (type, total, timestamp = '2026-11-05T07:00:00Z') => JSON.stringify({ type: 'event_msg', timestamp, payload: { type, info: { total_token_usage: { total_tokens: total } } } });

test('counts only observed growth after baseline and reads partial writes once', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-usage-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'sessions'));
  const path = join(root, 'sessions', 'sample.jsonl');
  await writeFile(path, event('token_count', 100) + '\n');
  const tracker = new UsageTracker(root);
  const threads = [{ id: 'a', name: 'Example', path }];
  await tracker.sample(threads);
  assert.equal(tracker.capturedTokens, 0);
  assert.equal(tracker.overview(threads)[0].totalTokens, 100);
  const line = event('token_count', 145);
  await appendFile(path, line.slice(0, 20));
  await tracker.sample(threads);
  assert.equal(tracker.capturedTokens, 0);
  await appendFile(path, line.slice(20) + '\n' + event('task_started') + '\n');
  await tracker.sample(threads);
  await tracker.sample(threads);
  assert.equal(tracker.capturedTokens, 45);
  assert.equal(tracker.overview(threads)[0].status.type, 'active');
  await appendFile(path, event('token_count', 10) + '\n' + event('token_count', 30) + '\n' + event('task_complete') + '\n');
  await tracker.sample(threads);
  assert.equal(tracker.capturedTokens, 65);
  assert.equal(tracker.overview(threads)[0].status.type, 'completed');
  const restarted = new UsageTracker(root);
  await restarted.sample(threads);
  assert.equal(restarted.capturedTokens, 0);
});

test('keeps only the latest three cards and rejects paths outside the session roots', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-usage-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const path = join(root, 'unrelated.jsonl');
  await writeFile(path, event('token_count', 200) + '\n');
  const tracker = new UsageTracker(root);
  await tracker.sample([{ id: 'outside', path }]);
  assert.equal(tracker.sessions.size, 0);
  const result = tracker.overview([1, 3, 2, 4].map(n => ({ id: String(n), name: 'Session', updatedAt: n })));
  assert.deepEqual(result.map(thread => thread.id), ['4', '3', '2']);
  assert.equal(result[0].totalTokens, null);
  assert.equal('path' in result[0], false);
});
test('official intervention and error states take priority over local completion', () => {
  const tracker = new UsageTracker();
  tracker.sessions.set('a', { state: 'completed', totalTokens: 100 });
  const status = { type: 'active', activeFlags: ['waitingOnApproval'] };
  assert.deepEqual(tracker.overview([{ id: 'a', status }])[0].status, status);
  assert.equal(tracker.overview([{ id: 'a', status: { type: 'systemError' } }])[0].status.type, 'systemError');
});
