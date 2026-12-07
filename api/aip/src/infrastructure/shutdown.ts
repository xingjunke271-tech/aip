// 注册有时间上限的退出流程，防止容器无限等待。
export function registerShutdown(close: () => Promise<void>, timeoutMs: number) {
  let closing = false;
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      if (closing) return;
      closing = true;
      console.log(JSON.stringify({ event: 'shutdown_started', signal }));
      const timeout = setTimeout(() => {
        console.error(JSON.stringify({ event: 'shutdown_timeout' }));
        process.exit(1);
      }, timeoutMs);
      void close().then(() => {
        clearTimeout(timeout);
        console.log(JSON.stringify({ event: 'shutdown_completed' }));
      }).catch(() => {
        clearTimeout(timeout);
        console.error(JSON.stringify({ event: 'shutdown_failed' }));
        process.exit(1);
      });
    });
  }
}
