import { onScopeDispose, ref } from 'vue';

type ScheduledBubble = { text: string; offsetMs: number };

/** 按服务端给出的累计时间展示文字气泡，组件卸载时取消未展示项。 */
export function useReplyPlayback(append: (text: string) => void) {
  const playing = ref(false);
  let timer: number | undefined;

  // 清理当前播放，避免离开会话后还有消息被写入。
  function stop() {
    window.clearTimeout(timer);
    timer = undefined;
    playing.value = false;
  }

  // 首条立即展示，后续等待到各自的发送时间。
  function play(replies: readonly ScheduledBubble[]) {
    stop();
    if (!replies.length) return;
    const startedAt = performance.now();
    playing.value = true;
    let index = 0;

    function next() {
      const reply = replies[index];
      if (!reply) { stop(); return; }
      const remaining = reply.offsetMs - (performance.now() - startedAt);
      if (remaining > 0) {
        timer = window.setTimeout(next, Math.ceil(remaining));
        return;
      }
      append(reply.text);
      index++;
      next();
    }

    next();
  }

  onScopeDispose(stop);
  return { playing, play };
}
