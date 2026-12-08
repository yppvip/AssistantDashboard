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

test('reads latest input context and model limit without treating lifetime usage as context', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-context-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'sessions'));
  const path = join(root, 'sessions', 'context.jsonl');
  const line = (input, limit) => JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { total_tokens: 900000 }, last_token_usage: { input_tokens: input, cached_input_tokens: input / 2, output_tokens: 400 }, model_context_window: limit } } }) + '\n';
  await writeFile(path, line(48000, 258400));
  const tracker = new UsageTracker(root);
  const threads = [{ id: 'context', path }];
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].contextTokens, 48000);
  assert.equal(tracker.overview(threads)[0].contextLimit, 258400);
  assert.equal(tracker.overview(threads)[0].totalTokens, 900000);
  await appendFile(path, line(12000, 258400));
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].contextTokens, 12000);
  await appendFile(path, line(null, null));
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].contextTokens, null);
  assert.equal(tracker.overview(threads)[0].contextLimit, null);
});

test('task boundaries survive restarts, reset on a new run, and freeze on interruption', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-timing-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'sessions'));
  const path = join(root, 'sessions', 'timing.jsonl');
  const threads = [{ id: 'timing', path }];
  const start = '2026-12-08T07:00:00Z', end = '2026-12-08T07:01:18Z';
  await writeFile(path, event('task_started', null, start) + '\n' + event('token_count', 50, '2026-12-08T07:00:20Z') + '\n' + event('task_complete', null, end) + '\n');
  let tracker = new UsageTracker(root);
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].taskStartedAt, Date.parse(start));
  assert.equal(tracker.overview(threads)[0].taskEndedAt, Date.parse(end));
  tracker = new UsageTracker(root);
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].taskEndedAt, Date.parse(end));
  await appendFile(path, event('task_started', null, end) + '\n');
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].taskStartedAt, Date.parse(end));
  assert.equal(tracker.overview(threads)[0].taskEndedAt, null);
  await appendFile(path, event('turn_aborted', null, '2026-12-08T07:02:00Z') + '\n');
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].status.type, 'interrupted');
  assert.equal(tracker.overview(threads)[0].taskEndedAt - tracker.overview(threads)[0].taskStartedAt, 42000);
});

test('recovers a start before the token tail and never fabricates a missing start', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-long-timing-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'sessions'));
  const path = join(root, 'sessions', 'long.jsonl');
  const threads = [{ id: 'long', path }];
  const noise = JSON.stringify({ type: 'response_item', payload: '测试'.repeat(70000) }) + '\n';
  await writeFile(path, event('task_started') + '\n' + noise + event('task_complete', null, '2026-11-05T07:02:34Z') + '\n');
  const tracker = new UsageTracker(root);
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].taskStartedAt, Date.parse('2026-11-05T07:00:00Z'));
  assert.equal(tracker.overview(threads)[0].taskEndedAt - tracker.overview(threads)[0].taskStartedAt, 154000);
  await writeFile(path, event('task_complete') + '\n');
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].taskStartedAt, null);
});

test('ignores terminal events belonging to an older turn and preserves invalid timestamps as unknown', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dashboard-turn-timing-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'sessions'));
  const path = join(root, 'sessions', 'turns.jsonl');
  const record = (type, turn_id, timestamp) => JSON.stringify({ type: 'event_msg', timestamp, payload: { type, turn_id } }) + '\n';
  await writeFile(path, record('task_started', 'new', '2026-12-08T07:00:00Z') + record('task_complete', 'old', '2026-12-08T07:01:00Z'));
  const tracker = new UsageTracker(root), threads = [{ id: 'turn', path }];
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].status.type, 'active');
  assert.equal(tracker.overview(threads)[0].taskEndedAt, null);
  await appendFile(path, record('task_complete', 'new', 'invalid'));
  await tracker.sample(threads);
  assert.equal(tracker.overview(threads)[0].status.type, 'completed');
  assert.equal(tracker.overview(threads)[0].taskEndedAt, null);
});
