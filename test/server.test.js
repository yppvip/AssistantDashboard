import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('serves the dashboard and protects LAN-style access', async () => {
  const port = 25000 + Math.floor(Math.random() * 20000);
  const child = spawn(process.execPath, ['src/server.js'], { env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), DASHBOARD_PASSWORD: 'test-password', CODEX_COMMAND: 'missing-codex-command' }, stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await once(child.stdout, 'data');
    const url = `http://127.0.0.1:${port}`;
    assert.equal((await fetch(url)).status, 401);
    const headers = { Authorization: 'Basic ' + Buffer.from('dashboard:test-password').toString('base64') };
    assert.equal((await fetch(url, { headers })).status, 200);
    for (const path of ['/app.js', '/presentation.js', '/style.css']) {
      assert.equal((await fetch(url + path, { headers })).status, 200);
    }
    assert.equal((await fetch(url + '/api/overview', { headers })).status, 503);
    assert.equal((await fetch(url + '/unknown', { headers })).status, 404);
  } finally { child.kill(); }
});
