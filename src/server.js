import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { Collector } from './collector.js';
import { timingSafeEqual } from 'node:crypto';

const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || '127.0.0.1';
const password = process.env.DASHBOARD_PASSWORD;
if (host !== '127.0.0.1' && host !== 'localhost' && !password) throw new Error('局域网访问必须设置 DASHBOARD_PASSWORD');
const files = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8']], ['/presentation.js', ['presentation.js', 'text/javascript; charset=utf-8']], ['/style.css', ['style.css', 'text/css; charset=utf-8']]]);
const collector = new Collector();
collector.refresh().catch(() => {});
setInterval(() => collector.refresh().catch(() => {}), 30000).unref();
setInterval(() => collector.sample().catch(() => {}), 5000).unref();

http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (password) {
    const expected = Buffer.from('Basic ' + Buffer.from('dashboard:' + password).toString('base64'));
    const received = Buffer.from(req.headers.authorization || '');
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) { res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Assistant Dashboard"' }).end(); return; }
  }
  if (req.method !== 'GET') { res.writeHead(405).end(); return; }
  if (req.url === '/api/overview' || req.url === '/api/overview?refresh=1') {
    try {
      if (req.url.endsWith('?refresh=1')) await collector.refresh();
      const data = await collector.overview();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(data));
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
