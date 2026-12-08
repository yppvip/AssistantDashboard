export function dayKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function recentDays(buckets, count, now = new Date()) {
  const values = new Map((Array.isArray(buckets) ? buckets : []).map(item => [item.startDate, typeof item.tokens === 'number' && Number.isFinite(item.tokens) && item.tokens >= 0 ? item.tokens : null]));
  const end = Date.parse(dayKey(now) + 'T00:00:00Z');
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(end - (count - 1 - index) * 86400000).toISOString().slice(0, 10);
    return { date, tokens: values.get(date) ?? null };
  });
}
export function quotaTitle(minutes) {
  if (minutes === 300) return '5 小时额度';
  if (minutes === 10080) return '周额度';
  return minutes > 0 ? `${minutes} 分钟额度` : '额度窗口';
}
export function remainingPercent(used) {
  return typeof used === 'number' && Number.isFinite(used) ? Math.max(0, Math.min(100, 100 - used)) : null;
}
export function contextUsage(used, limit) {
  const validUsed = Number.isSafeInteger(used) && used >= 0;
  const validLimit = Number.isSafeInteger(limit) && limit > 0;
  return {
    used: validUsed ? used : null,
    limit: validLimit ? limit : null,
    percent: validUsed && validLimit ? used / limit * 100 : null,
  };
}
export function resetCardSummary(source, now = Date.now()) {
  if (!source || !Number.isSafeInteger(source.availableCount) || source.availableCount < 0) return { available: null, cards: [], detailsKnown: false };
  const rows = (Array.isArray(source.cards) ? source.cards : []).map((card, index) => {
    const expiresAt = Number.isSafeInteger(card.expiresAt) && card.expiresAt > 0 ? card.expiresAt : null;
    return { name: typeof card.name === 'string' && card.name ? card.name : `重置卡 ${index + 1}`, expiresAt, expired: expiresAt != null && expiresAt <= now, status: card.status };
  }).sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
  return { available: source.availableCount, cards: rows, detailsKnown: Array.isArray(source.cards) };
}
export function sessionStatus(status, disconnected = false) {
  if (disconnected) return { tone: 'error', label: '连接异常' };
  if (status?.type === 'systemError') return { tone: 'error', label: '状态异常' };
  if (status?.type === 'active' && status.activeFlags?.includes('waitingOnApproval')) return { tone: 'error', label: '等待审批' };
  if (status?.type === 'active' && status.activeFlags?.includes('waitingOnUserInput')) return { tone: 'error', label: '等待人工操作' };
  const states = {
    active: { tone: 'running', label: '执行中' },
    completed: { tone: 'complete', label: '执行完毕' },
    interrupted: { tone: 'error', label: '已中断' },
    idle: { tone: 'idle', label: '无任务' },
  };
  return states[status?.type] || { tone: 'idle', label: '状态未知' };
}
export function taskDuration(thread, now = Date.now()) {
  const state = thread.status?.type;
  const running = state === 'active';
  const ended = state === 'completed' || state === 'interrupted';
  const label = running ? '已运行' : state === 'interrupted' ? '中断前耗时' : ended ? '总耗时' : '耗时';
  const start = thread.taskStartedAt;
  const end = running ? now : thread.taskEndedAt;
  if ((!running && !ended) || !Number.isFinite(start) || !Number.isFinite(end) || end < start) return { label, value: '—', seconds: null };
  const seconds = Math.floor((end - start) / 1000);
  const pad = value => String(value).padStart(2, '0');
  const value = seconds < 3600 ? `${pad(Math.floor(seconds / 60))}:${pad(seconds % 60)}` : `${pad(Math.floor(seconds / 3600))}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
  return { label, value, seconds };
}
export function resetLabel(seconds, now = new Date()) {
  if (!Number.isFinite(seconds) || seconds <= 0) return { time: '重置时间未知', relative: '' };
  const date = new Date(seconds * 1000);
  const key = dayKey(date);
  const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(date);
  const prefix = key === dayKey(now) ? '今天' : key === dayKey(new Date(now.getTime() + 86400000)) ? '明天' : `${Number(key.slice(5, 7))} 月 ${Number(key.slice(8))} 日`;
  const minutes = Math.ceil((date.getTime() - now.getTime()) / 60000);
  const relative = minutes <= 0 ? '等待刷新额度' : minutes < 60 ? `约 ${minutes} 分钟后` : minutes < 1440 ? `约 ${Math.floor(minutes / 60)} 小时${minutes % 60 ? ` ${minutes % 60} 分钟` : ''}后` : `约 ${Math.ceil(minutes / 1440)} 天后`;
  return { time: `${prefix} ${clock} 重置`, relative };
}
