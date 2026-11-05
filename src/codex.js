import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

export async function codexCommand() {
  if (process.env.CODEX_COMMAND) return process.env.CODEX_COMMAND;
  if (process.platform !== 'win32' || !process.env.LOCALAPPDATA) return 'codex';
  const root = join(process.env.LOCALAPPDATA, 'OpenAI', 'Codex', 'bin');
  try {
    const directories = await readdir(root, { withFileTypes: true });
    const candidates = await Promise.all(directories.filter(entry => entry.isDirectory()).map(async entry => {
      const path = join(root, entry.name, 'codex.exe');
      try { return { path, modified: (await stat(path)).mtimeMs }; } catch { return null; }
    }));
    const found = candidates.filter(Boolean).sort((a, b) => b.modified - a.modified)[0];
    return found ? found.path : 'codex';
  } catch { return 'codex'; }
}

// Each request uses a separate, short-lived connection and never resumes a thread.
export async function readCodex(command) {
  command ||= await codexCommand();
  return new Promise((resolve, reject) => {
    const child = spawn(command, ['app-server'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const responses = {};
    let finished = false;
    const timeout = setTimeout(() => finish(new Error('Codex App Server 请求超时')), 15000);
    function finish(error) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      child.kill();
      if (error) reject(error); else resolve(responses);
    }
    function send(message) { child.stdin.write(JSON.stringify(message) + '\n'); }
    child.on('error', () => finish(new Error('无法启动 Codex App Server')));
    child.stdin.on('error', () => finish(new Error('Codex App Server 通道已关闭')));
    child.on('exit', () => finish(new Error('Codex App Server 已退出')));
    createInterface({ input: child.stdout }).on('line', line => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      if (message.id === 1) {
        if (message.error) return finish(new Error('Codex App Server 初始化失败'));
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read' });
        send({ id: 3, method: 'account/usage/read' });
        send({ id: 4, method: 'thread/list', params: { limit: 50, sortKey: 'updated_at', sourceKinds: ['cli', 'vscode', 'appServer'] } });
      } else if (message.id >= 2 && message.id <= 4) {
        responses[message.id] = message.error ? null : message.result;
        if (Object.keys(responses).length === 3) finish();
      }
    });
    send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'assistant_dashboard', title: 'Assistant Dashboard', version: '0.1.0' } } });
  });
}
