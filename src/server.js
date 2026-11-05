import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readCodex } from './codex.js';
import { timingSafeEqual } from 'node:crypto';

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const password = process.env.DASHBOARD_PASSWORD;
if (host !== '127.0.0.1' && host !== 'localhost' && !password) throw new Error('局域网访问必须设置 DASHBOARD_PASSWORD');
const files = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8']], ['/presentation.js', ['presentation.js', 'text/javascript; charset=utf-8']], ['/style.css', ['style.css', 'text/css; charset=utf-8']]]);

http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (password) {
    const expected = Buffer.from('Basic ' + Buffer.from('dashboard:' + password).toString('base64'));
    const received = Buffer.from(req.headers.authorization || '');
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Assistant Dashboard"' }).end(); return; }
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (req.url === '/api/overview') {
    try {
      const data = await readCodex();
      // Do not expose previews, prompts, working directories, or account credentials.
      const threads = (data[4]?.data || []).map(({ id, name, status, createdAt, updatedAt, modelProvider }) => ({ id, name, status, createdAt, updatedAt, modelProvider }));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ updatedAt: Date.now(), limits: data[2]?.rateLimits || null, usage: data[3] || null, threads, threadsAvailable: data[4] !== null, hasMoreThreads: Boolean(data[4]?.nextCursor) }));
    } catch (error) {
      res.writeHead(503, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify({ error: error.message }));
    }
    return;
  }
  const file = files.get(req.url);
  if (!file) { res.writeHead(404).end(); return; }
  try { res.writeHead(200, { 'Content-Type': file[1] }).end(await readFile(new URL('../public/' + file[0], import.meta.url))); }
  catch { res.writeHead(500).end(); }
}).listen(port, host, () => console.log(`Assistant Dashboard: http://${host}:${port}`));
