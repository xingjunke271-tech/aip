type DictationResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: DictationResult) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(track?: MediaStreamTrack): void;
  stop(): void;
  abort(): void;
};
type RecognitionConstructor = new () => SpeechRecognition;

/** 启动可选的浏览器听写，结束时短暂等待最终文字，失败时不影响录音。 */
export function startChatDictation(track: MediaStreamTrack | undefined, language: string, onText: (text: string) => void) {
  const browser = window as Window & { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor };
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  if (!Recognition) return;
  let latest = '';
  let ended = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let complete: (() => void) | undefined;
  try {
    const recognition = new Recognition();
    recognition.lang = language;
    recognition.continuous = true;
    recognition.interimResults = true;
    // 更新整段文字，让浏览器修正中间结果时不会重复追加。
    recognition.onresult = event => {
      const text = Array.from(event.results, result => result[0]?.transcript ?? '').join('').trim();
      if (text) latest = text;
      onText(latest);
    };
    // 停止监听并唤醒正在等待文字的录音会话。
    const end = () => {
      ended = true;
      clearTimeout(timer);
      recognition.onresult = recognition.onerror = recognition.onend = null;
      complete?.();
    };
    recognition.onerror = recognition.onend = end;
    if (track) {
      try { recognition.start(track); }
      catch { recognition.start(); }
    } else recognition.start();

    return {
      // 保留录音时等待最终文字，取消时丢弃本次听写。
      async finish(keep: boolean) {
        if (!ended) {
          if (!keep) {
            end();
            try { recognition.abort(); } catch { /* 听写可能已经结束。 */ }
          } else await new Promise<void>(resolve => {
            complete = resolve;
            timer = setTimeout(() => {
              end();
              try { recognition.abort(); } catch { /* 沿用已收到的文字。 */ }
            }, 1200);
            try { recognition.stop(); } catch { end(); }
          });
        }
        return keep ? latest : '';
      },
    };
  } catch { return; }
}
