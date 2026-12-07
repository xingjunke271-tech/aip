import { spawn } from 'node:child_process';

const children = ['api/aip', 'webs/client'].map((directory) =>
  spawn(process.execPath, [process.env.npm_execpath, '--dir', directory, 'dev'], {
    cwd: new URL('../', import.meta.url), stdio: 'inherit', env: process.env,
  }),
);

// 结束开发服务及其子进程，释放占用的端口。
function stop() {
  for (const child of children) {
    if (child.exitCode !== null) continue;
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
    } else child.kill('SIGTERM');
  }
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) {
  child.on('error', (error) => { console.error(error.message); process.exitCode = 1; stop(); });
  child.on('exit', (code) => { if (code) process.exitCode = code; stop(); });
}
