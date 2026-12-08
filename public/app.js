import { recentDays, quotaTitle, remainingPercent, resetLabel, sessionStatus, contextUsage, resetCardSummary, taskDuration } from './presentation.js';
const $ = id => document.getElementById(id);
const text = (tag, value, className) => { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; };
const number = value => value == null ? '—' : Number(value).toLocaleString('zh-CN');
const compact = value => value >= 1e6 ? `${(value / 1e6).toFixed(2)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value);
const formatDate = seconds => seconds ? new Date(seconds * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '未知';
let snapshot = null;
let range = 7;
let timingStale = false;
function updateTaskTimers() {
  if (!snapshot) return;
  document.querySelectorAll('[data-task-timing]').forEach(element => {
    const thread = snapshot.threads.find(item => item.id === element.dataset.taskTiming);
    if (!thread) return;
    const view = taskDuration(thread, timingStale ? snapshot.sampledAt : Date.now());
    element.querySelector('.task-timing-label').textContent = `${view.label}${timingStale && thread.status?.type === 'active' ? '（截至采样）' : ''}`;
    const timer = element.querySelector('time');
    timer.textContent = view.value;
    if (view.seconds == null) { timer.removeAttribute('datetime'); element.title = '未读取到完整的任务起止时间'; }
    else { timer.setAttribute('datetime', `PT${view.seconds}S`); element.title = '本次任务耗时 · 分:秒，超过一小时显示时:分:秒'; }
  });
}
function rollingNumber(element, previous, next) {
  const value = number(next);
  const accessible = text('span', value, 'sr-only');
  const visual = text('span', '', 'rolling-number');
  visual.setAttribute('aria-hidden', 'true');
  if (previous == null || next == null || previous === next || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    visual.textContent = value;
  } else {
    const before = number(previous).padStart(value.length, ' ').slice(-value.length);
    Array.from(value).forEach((digit, index) => {
      if (digit === before[index] || !/\d/.test(digit)) { visual.append(text('span', digit)); return; }
      const cell = text('span', '', 'number-cell');
      const reel = text('span', '', 'number-reel');
      reel.append(text('span', before[index]), text('span', digit));
      cell.append(reel); visual.append(cell);
    });
  }
  element.replaceChildren(accessible, visual);
}
function paintStatus(element, status, disconnected = false) {
  const view = sessionStatus(status, disconnected);
  element.className = `session-status status-${view.tone}`;
  const lamp = text('span', '', 'status-lamp');
  lamp.setAttribute('aria-hidden', 'true');
  element.replaceChildren(lamp, text('span', view.label));
}
function windowCard(item, fallback) {
  const card = text('article', '', 'card');
  const remaining = remainingPercent(item?.usedPercent);
  card.append(text('h2', item ? quotaTitle(item.windowDurationMins) : fallback));
  const metric = text('div', remaining == null ? '—' : `${Number(remaining.toFixed(1))}%`, 'metric');
  metric.append(text('span', remaining == null ? '暂不可用' : '剩余', 'metric-unit'));
  card.append(metric);
  const bar = text('div', '', 'bar');
  if (remaining != null) {
    const fill = text('div', '', 'fill'); fill.style.width = remaining + '%'; bar.append(fill);
    bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', `${item ? quotaTitle(item.windowDurationMins) : fallback}剩余`);
    bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(remaining));
    if (remaining <= 20) card.classList.add('low-quota');
  }
  card.append(bar);
  const reset = resetLabel(item?.resetsAt);
  card.append(text('p', reset.time, 'reset-time'), text('p', reset.relative, 'reset-relative'));
  return card;
}
function svgNode(tag, attributes, value) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.entries(attributes).forEach(([key, val]) => node.setAttribute(key, val));
  if (value != null) node.textContent = value;
  return node;
}
function renderUsage() {
  const days = recentDays(snapshot?.usage?.dailyUsageBuckets, range);
  const known = days.filter(day => day.tokens != null);
  $('range-summary').textContent = `${range === 7 ? '近 7 天' : '近 30 天'} · 每日消耗${known.length < range ? ` · ${known.length}/${range} 天有记录` : ''}`;
  $('daily-rows').replaceChildren(...days.slice().reverse().map(day => { const row = text('tr', ''); row.append(text('td', day.date), text('td', day.tokens == null ? '暂无记录' : number(day.tokens))); return row; }));
  $('chart-selection').textContent = known.length ? '每日 Token · 选择数据点查看数值' : '等待每日用量数据';
  const host = $('usage'); host.replaceChildren();
  if (!known.length) { host.append(text('p', '这段时间暂未返回每日用量', 'empty-state')); return; }
  const width = Math.max(240, host.clientWidth || 900), height = 255, left = 54, right = 20, top = 18, bottom = 38;
  const maximum = Math.max(1, ...known.map(day => day.tokens));
  const ceiling = maximum * 1.15;
  const x = index => left + index / (range - 1) * (width - left - right);
  const y = value => height - bottom - value / ceiling * (height - top - bottom);
  const svg = svgNode('svg', { viewBox: `0 0 ${width} ${height}`, class: 'chart', role: 'group', 'aria-label': `近 ${range} 天每日 Token 趋势，完整数值见下方每日明细` });
  for (let index = 0; index <= 3; index++) {
    const value = ceiling * index / 3;
    svg.append(svgNode('line', { x1: left, y1: y(value), x2: width - right, y2: y(value), class: 'chart-grid' }));
    svg.append(svgNode('text', { x: left - 12, y: y(value) + 4, 'text-anchor': 'end', class: 'chart-label' }, compact(Math.round(value))));
  }
  let path = '', connected = false;
  days.forEach((day, index) => {
    if (day.tokens == null) { connected = false; return; }
    path += `${connected ? 'L' : 'M'}${x(index)},${y(day.tokens)} `; connected = true;
  });
  svg.append(svgNode('path', { d: path, class: 'chart-line' }));
  days.forEach((day, index) => {
    const labelEvery = range === 7 && width > 500 ? 1 : Math.ceil((range - 1) / 3);
    if (index % labelEvery === 0 || index === range - 1) svg.append(svgNode('text', { x: x(index), y: height - 10, 'text-anchor': 'middle', class: 'chart-label' }, `${Number(day.date.slice(5, 7))}/${Number(day.date.slice(8))}`));
    if (day.tokens == null) return;
    const point = svgNode('circle', { cx: x(index), cy: y(day.tokens), r: 5, class: 'chart-point', tabindex: '0', role: 'button', 'aria-label': `${day.date}：${number(day.tokens)} Token` });
    point.append(svgNode('title', {}, `${day.date}：${number(day.tokens)} Token`));
    const select = () => { $('chart-selection').textContent = `${day.date} · ${number(day.tokens)} Token`; };
    point.addEventListener('click', select); point.addEventListener('focus', select);
    point.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(); } });
    svg.append(point);
  });
  svg.addEventListener('click', event => {
    const localX = (event.clientX - svg.getBoundingClientRect().left) / svg.getBoundingClientRect().width * width;
    const index = Math.max(0, Math.min(range - 1, Math.round((localX - left) / (width - left - right) * (range - 1))));
    const day = days[index];
    $('chart-selection').textContent = `${day.date} · ${day.tokens == null ? '暂无记录' : number(day.tokens) + ' Token'}`;
  });
  host.append(svg);
}
function render(data) {
  const previous = snapshot;
  snapshot = data;
  timingStale = Boolean(data.warning);
  rollingNumber($('today'), previous?.startedAt === data.startedAt ? previous?.capturedTokens : null, data.capturedTokens ?? 0);
  $('today').title = `${number(data.capturedTokens ?? 0)} Token`;
  $('today-date').textContent = `开始于 ${formatDate(data.startedAt / 1000)}`;
  const windows = [data.limits?.primary, data.limits?.secondary].filter(Boolean);
  const standard = [300, 10080].map(minutes => windowCard(windows.find(item => item.windowDurationMins === minutes), quotaTitle(minutes)));
  const extra = windows.filter(item => ![300, 10080].includes(item.windowDurationMins)).map(item => windowCard(item));
  $('limits').replaceChildren(...standard, ...extra);
  renderResetCards(data.resetCards);
  renderUsage();
  const threads = $('threads'); threads.replaceChildren();
  $('thread-summary').textContent = data.threadsAvailable ? '最近活动的三个会话' : '会话暂不可用';
  if (!data.threadsAvailable || !data.threads.length) {
    const card = text('article', '', 'card session-card');
    const status = text('p', ''); status.dataset.threadStatus = '';
    paintStatus(status, { type: 'idle' }, !data.threadsAvailable || Boolean(data.warning));
    card.append(text('h3', data.threadsAvailable ? '暂无会话' : '会话数据暂不可用'), status);
    threads.append(card);
  }
  data.threads.forEach(thread => {
    const card = text('article', '', 'card session-card');
    const tokens = text('p', '', 'thread-tokens');
    rollingNumber(tokens, previous?.threads.find(item => item.id === thread.id)?.totalTokens, thread.totalTokens);
    tokens.append(text('span', 'Token', 'metric-unit'));
    const status = text('p', '');
    status.dataset.threadStatus = thread.id;
    paintStatus(status, thread.status, Boolean(data.warning));
    const heading = text('div', '', 'task-heading');
    heading.append(text('h3', thread.name || '未命名会话'), status);
    const timing = text('p', '', 'task-timing');
    timing.dataset.taskTiming = thread.id;
    const clock = svgNode('svg', { viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'aria-hidden': 'true' });
    clock.append(svgNode('circle', { cx: 12, cy: 12, r: 9 }), svgNode('path', { d: 'M12 7v5l3 2' }));
    timing.append(clock, text('span', '', 'task-timing-label'), text('time', '', 'task-timing-value'));
    const context = contextUsage(thread.contextTokens, thread.contextLimit);
    const values = text('div', '', 'context-values');
    values.append(text('span', number(context.used), 'context-used'), text('span', `/ ${number(context.limit)}`, 'context-limit'), text('span', 'Token', 'metric-unit'));
    const labels = text('div', '', 'context-labels');
    labels.append(text('span', '已占上下文 / 允许上下文'), text('span', context.percent == null ? '待获取' : `${Number(context.percent.toFixed(1))}%`));
    const bar = text('div', '', 'bar context-bar');
    if (context.percent != null) {
      const fill = text('div', '', 'fill'); fill.style.width = `${Math.min(100, context.percent)}%`; bar.append(fill);
      bar.setAttribute('role', 'progressbar'); bar.setAttribute('aria-label', '上下文占用');
      bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100'); bar.setAttribute('aria-valuenow', String(Math.min(100, context.percent)));
      if (context.percent >= 80) card.classList.add('low-quota');
    }
    const cumulative = text('div', '', 'task-footer'); cumulative.append(text('span', '会话累计', 'muted'), tokens);
    card.append(heading, timing, values, labels, bar, cumulative); threads.append(card);
  });
  updateTaskTimers();
  $('more').textContent = '上下文为最近请求的输入 Token，可能随压缩降低；会话累计单独统计。未读取到的数据以 — 显示。';
  $('connection').hidden = !data.warning;
  $('status').textContent = data.warning ? '账号数据读取失败，保留上次结果' : '';
  $('connection-dot').className = data.warning ? 'dot failed' : 'dot connected';
}
function renderResetCards(cards) {
  const view = resetCardSummary(cards);
  $('reset-count').textContent = number(view.available);
  $('reset-summary').textContent = view.available == null ? '重置卡数据暂不可用' : `官方可用数量 · 已返回 ${view.cards.length} 张卡片明细`;
  const host = $('reset-cards'); host.replaceChildren();
  if (!view.cards.length) {
    const empty = text('div', '', 'reset-empty');
    const title = view.available == null ? '暂未获取重置卡' : view.available === 0 ? '暂无可用重置卡' : '逐卡有效期暂不可用';
    empty.append(text('span', '↺', 'empty-symbol'), text('p', title), text('p', view.available == null ? '等待官方接口返回数量与有效期' : view.available > 0 ? '官方已返回数量，尚未返回卡片明细' : '有可用卡片时将在这里显示有效期', 'muted'));
    host.append(empty); return;
  }
  view.cards.forEach((card, index) => {
    const row = text('article', '', `reset-row${card.expired ? ' expired' : ''}`);
    const heading = text('div', '', 'reset-row-heading');
    heading.append(text('h3', `${String(index + 1).padStart(2, '0')} · ${card.name}`), text('span', card.expired ? '已过期' : card.status === 'available' ? '可用' : '状态未知', 'card-state'));
    row.append(heading, text('p', card.expiresAt == null ? '过期时间未知' : `${formatDate(card.expiresAt / 1000)} 到期`, 'muted'));
    host.append(row);
  });
}
let refreshing = false;
let refreshTimer;
async function refresh(force = false) {
  if (refreshing) return;
  refreshing = true;
  clearTimeout(refreshTimer);
  $('refresh').disabled = true; $('refresh').setAttribute('aria-busy', 'true');
  try { const response = await fetch(force ? '/api/overview?refresh=1' : '/api/overview'); if (!response.ok) { const data = await response.json(); throw new Error(data.error || '读取失败'); } render(await response.json()); }
  catch (error) {
    timingStale = true;
    updateTaskTimers();
    $('connection').hidden = false;
    $('status').textContent = `连接失败：${error.message}${snapshot ? '。已有数据可能已过期' : ''}`;
    $('connection-dot').className = 'dot failed';
    if (!snapshot) {
      renderResetCards(null);
      const card = text('article', '', 'card session-card');
      const status = text('p', ''); status.dataset.threadStatus = '';
      paintStatus(status, null, true);
      card.append(text('h3', '会话数据暂不可用'), status);
      $('threads').replaceChildren(card);
    }
    document.querySelectorAll('[data-thread-status]').forEach(element => paintStatus(element, null, true));
  }
  finally { refreshing = false; $('refresh').disabled = false; $('refresh').setAttribute('aria-busy', 'false'); if (!document.hidden) refreshTimer = setTimeout(refresh, 10000); }
}
let theme = 'light'; try { theme = localStorage.getItem('theme') || 'light'; } catch {}
function setTheme(value) {
  theme = value === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  const button = $('theme');
  const label = theme === 'light' ? '切换深色' : '切换浅色';
  button.setAttribute('aria-label', label); button.setAttribute('title', label); button.setAttribute('aria-pressed', String(theme === 'dark'));
  const icon = svgNode('svg', { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
  if (theme === 'light') icon.append(svgNode('circle', { cx: 12, cy: 12, r: 4 }), svgNode('path', { d: 'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5' }));
  else icon.append(svgNode('path', { d: 'M20.8 13A9 9 0 0 1 11 3.2 9 9 0 1 0 20.8 13Z' }));
  button.replaceChildren(icon);
  try { localStorage.setItem('theme', theme); } catch {}
}
$('theme').addEventListener('click', () => setTheme(theme === 'light' ? 'dark' : 'light'));
$('refresh').addEventListener('click', () => refresh(true));
document.querySelectorAll('[data-days]').forEach(button => button.addEventListener('click', () => { range = Number(button.dataset.days); document.querySelectorAll('[data-days]').forEach(item => item.setAttribute('aria-pressed', String(item === button))); renderUsage(); }));
setTheme(theme); refresh();
setInterval(() => { if (!document.hidden) updateTaskTimers(); }, 1000);
window.addEventListener('resize', () => { if (snapshot) renderUsage(); });
document.addEventListener('visibilitychange', () => { clearTimeout(refreshTimer); if (!document.hidden) refresh(); });
