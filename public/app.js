import { dayKey, recentDays, quotaTitle, remainingPercent, resetLabel } from './presentation.js';
const $ = id => document.getElementById(id);
const text = (tag, value, className) => { const el = document.createElement(tag); el.textContent = value; if (className) el.className = className; return el; };
const number = value => value == null ? '—' : Number(value).toLocaleString('zh-CN');
const compact = value => value >= 1e6 ? `${(value / 1e6).toFixed(2)}M` : value >= 1e3 ? `${(value / 1e3).toFixed(1)}k` : String(value);
const formatDate = seconds => seconds ? new Date(seconds * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : '未知';
let snapshot = null;
let range = 7;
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
  const today = days[days.length - 1];
  $('today').textContent = today.tokens == null ? '—' : compact(today.tokens);
  $('today').title = today.tokens == null ? '今日数据暂不可用' : number(today.tokens) + ' Token';
  $('today-date').textContent = today.date.replaceAll('-', '.');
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
  snapshot = data;
  const windows = [data.limits?.primary, data.limits?.secondary].filter(Boolean);
  const standard = [300, 10080].map(minutes => windowCard(windows.find(item => item.windowDurationMins === minutes), quotaTitle(minutes)));
  const extra = windows.filter(item => ![300, 10080].includes(item.windowDurationMins)).map(item => windowCard(item));
  $('limits').replaceChildren(...standard, ...extra);
  renderUsage();
  const threads = $('threads'); threads.replaceChildren();
  $('thread-summary').textContent = data.threadsAvailable ? `最近更新的 ${data.threads.length} 个会话` : '会话暂不可用';
  if (!data.threadsAvailable || !data.threads.length) threads.append(text('p', data.threadsAvailable ? '没有可显示的会话' : '会话数据暂不可用', 'card muted'));
  data.threads.forEach(thread => {
    const card = text('article', '', 'card');
    const top = text('div', '', 'thread-top');
    const states = { active: '活动中', idle: '空闲', notLoaded: '状态未知', systemError: '状态异常' };
    top.append(text('span', thread.modelProvider || 'Codex', 'small-badge'), text('span', states[thread.status?.type] || '状态未知', 'tag'));
    card.append(top, text('h3', thread.name || '未命名会话'), text('p', `更新于 ${formatDate(thread.updatedAt)}`, 'hint')); threads.append(card);
  });
  $('more').textContent = data.hasMoreThreads ? '当前显示最近 50 个会话，还有更多历史会话。' : '未加载的会话暂无法确认运行状态。';
  $('status').textContent = `${new Date(data.updatedAt).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} 更新`;
  $('connection-dot').className = 'dot connected';
}
async function refresh() {
  $('refresh').disabled = true; $('refresh').textContent = '读取中…';
  try { const response = await fetch('/api/overview'); if (!response.ok) { const data = await response.json(); throw new Error(data.error || '读取失败'); } render(await response.json()); }
  catch (error) { $('status').textContent = `连接失败：${error.message}${snapshot ? '。已有数据可能已过期' : ''}`; $('connection-dot').className = 'dot failed'; }
  finally { $('refresh').disabled = false; $('refresh').textContent = '刷新数据'; }
}
let theme = 'light'; try { theme = localStorage.getItem('theme') || 'light'; } catch {}
function setTheme(value) { theme = value; document.documentElement.dataset.theme = value; $('theme').textContent = value === 'light' ? '切换深色' : '切换浅色'; try { localStorage.setItem('theme', value); } catch {} }
$('theme').addEventListener('click', () => setTheme(theme === 'light' ? 'dark' : 'light'));
$('refresh').addEventListener('click', refresh);
document.querySelectorAll('[data-days]').forEach(button => button.addEventListener('click', () => { range = Number(button.dataset.days); document.querySelectorAll('[data-days]').forEach(item => item.setAttribute('aria-pressed', String(item === button))); renderUsage(); }));
setTheme(theme); refresh();
window.addEventListener('resize', () => { if (snapshot) renderUsage(); });
