import { open, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';

const taskStates = { task_started: 'active', task_complete: 'completed', turn_aborted: 'interrupted' };
function recordTask(session, record) {
  const payload = record.payload;
  const state = taskStates[payload?.type];
  if (!state) return;
  if (payload.type !== 'task_started' && session.taskTurnId && payload.turn_id && session.taskTurnId !== payload.turn_id) return;
  const timestamp = Date.parse(record.timestamp);
  const at = Number.isFinite(timestamp) ? timestamp : null;
  session.state = state;
  if (payload.type === 'task_started') {
    session.taskStartedAt = at;
    session.taskEndedAt = null;
    session.taskTurnId = payload.turn_id ?? null;
  } else {
    session.taskEndedAt = at;
  }
}

// Recover the latest task boundary when it lies before the bounded token tail.
async function previousTask(file, end) {
  let remainder = Buffer.alloc(0);
  const events = [];
  while (end > 0) {
    const start = Math.max(0, end - 64 * 1024);
    const buffer = Buffer.alloc(end - start);
    await file.read(buffer, 0, buffer.length, start);
    const chunk = Buffer.concat([buffer, remainder]);
    const boundary = start > 0 ? chunk.indexOf(10) : -1;
    remainder = boundary >= 0 ? chunk.subarray(0, boundary + 1) : start > 0 ? chunk : Buffer.alloc(0);
    const lines = start > 0 && boundary < 0 ? [] : chunk.subarray(boundary + 1).toString('utf8').split('\n');
    for (const line of lines.reverse()) {
      if (!line.includes('"event_msg"')) continue;
      let record;
      try { record = JSON.parse(line); } catch { continue; }
      if (record.type !== 'event_msg' || !taskStates[record.payload?.type]) continue;
      events.push(record);
      if (record.payload.type === 'task_started') {
        const session = {};
        events.reverse().forEach(event => recordTask(session, event));
        return session;
      }
    }
    end = start;
  }
  const session = {};
  events.reverse().forEach(event => recordTask(session, event));
  return session;
}

// Read only complete JSONL records. Keep no prompts, responses or raw lines.
export class UsageTracker {
  constructor(root = process.env.CODEX_HOME || join(homedir(), '.codex')) {
    this.root = root;
    this.sessions = new Map();
    this.capturedTokens = 0;
    this.startedAt = Date.now();
  }

  async sample(threads) {
    for (const thread of threads) {
      if (!thread.id || !thread.path) continue;
      try { await this.read(thread); } catch { /* An unavailable file must not stop the other sessions. */ }
    }
  }

  async read(thread) {
    const root = await realpath(this.root);
    const path = await realpath(thread.path);
    const inside = relative(root, path);
    if (isAbsolute(inside) || inside.startsWith('..') || !/^(sessions|archived_sessions)[\\/].*\.jsonl$/i.test(inside)) return;
    const previous = this.sessions.get(thread.id);
    const file = await open(path, 'r');
    try {
      const { size } = await file.stat();
      const reset = !previous || previous.path !== path || size < previous.offset;
      const start = reset ? Math.max(0, size - 256 * 1024) : previous.offset;
      // A bounded initial tail avoids loading an entire long-running conversation.
      const buffer = Buffer.alloc(Math.min(size - start, 1024 * 1024));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, start);
      const chunk = buffer.subarray(0, bytesRead);
      const end = chunk.lastIndexOf(10);
      if (end < 0) return;
      let lines = chunk.subarray(0, end).toString('utf8').split('\n');
      if (reset && start > 0) lines.shift();
      const session = reset ? { path, totalTokens: null, capturedTokens: previous?.capturedTokens || 0, state: null, activityAt: null } : { ...previous };
      if (reset && start > 0) Object.assign(session, await previousTask(file, start + chunk.indexOf(10) + 1));
      for (const line of lines) {
        // Fast-filter before parsing so unrelated transcript payloads are discarded.
        if (!line.includes('"event_msg"')) continue;
        let record;
        try { record = JSON.parse(line); } catch { continue; }
        if (record.type !== 'event_msg') continue;
        const payload = record.payload;
        if (payload?.type === 'token_count' && payload.info) {
          // Last request input is the latest observed context, not lifetime usage.
          const used = payload.info.last_token_usage?.input_tokens;
          const limit = payload.info.model_context_window;
          session.contextTokens = Number.isSafeInteger(used) && used >= 0 ? used : null;
          session.contextLimit = Number.isSafeInteger(limit) && limit > 0 ? limit : null;
        }
        const total = payload?.type === 'token_count' ? payload.info?.total_token_usage?.total_tokens : null;
        if (Number.isSafeInteger(total) && total >= 0) {
          if (!reset && session.totalTokens != null) {
            const delta = Math.max(0, total - session.totalTokens);
            session.capturedTokens += delta;
            this.capturedTokens += delta;
          }
          session.totalTokens = total;
        }
        recordTask(session, record);
        if (total != null || taskStates[payload?.type]) {
          const timestamp = Date.parse(record.timestamp);
          if (Number.isFinite(timestamp)) session.activityAt = timestamp;
        }
      }
      session.offset = start + end + 1;
      this.sessions.set(thread.id, session);
    } finally { await file.close(); }
  }

  overview(threads) {
    return threads.map(({ id, name, status, updatedAt }) => {
      const session = this.sessions.get(id);
      const needsAttention = status?.type === 'systemError' || status?.activeFlags?.some(flag => ['waitingOnApproval', 'waitingOnUserInput'].includes(flag));
      const currentStatus = needsAttention ? status : session?.state ? { type: session.state } : status;
      return { id, name, status: currentStatus, taskStartedAt: session?.taskStartedAt ?? null, taskEndedAt: session?.taskEndedAt ?? null, totalTokens: session?.totalTokens ?? null, contextTokens: session?.contextTokens ?? null, contextLimit: session?.contextLimit ?? null, activityAt: Math.max(session?.activityAt || 0, (updatedAt || 0) * 1000) };
    }).sort((a, b) => b.activityAt - a.activityAt).slice(0, 3);
  }
}
