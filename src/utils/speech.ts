const RUBY_BRACKET_RE = /([\u4E00-\u9FFF\u3400-\u4DBF々ヶ〆〇]+)\[[^\[\]\n]+\]/g;

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Strips ruby reading brackets and underline tags so Web Speech reads natural Japanese.
 */
export function toSpeakableJapanese(text: string): string {
  return text
    .replace(/<\/?u>/g, '')
    .replace(RUBY_BRACKET_RE, '$1')
    .replace(/（\s*）/g, ' ')
    .trim();
}

export function stopSpeaking(): void {
  if (!isSpeechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore browser speech synthesis teardown errors
  }
}

export interface SpeakCallbacks {
  rate?: number;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}

export function speakJapanese(text: string, callbacks: SpeakCallbacks = {}): boolean {
  if (!isSpeechSupported()) {
    callbacks.onError?.('이 브라우저는 일본어 음성 재생을 지원하지 않습니다.');
    return false;
  }

  const speakable = toSpeakableJapanese(text);
  if (!speakable) return false;

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(speakable);
    utterance.lang = 'ja-JP';
    utterance.rate = callbacks.rate ?? 0.95;

    const voices = window.speechSynthesis.getVoices();
    const jpVoice =
      voices.find((v) => v.lang.toLowerCase() === 'ja-jp') ??
      voices.find((v) => v.lang.toLowerCase().startsWith('ja'));
    if (jpVoice) {
      utterance.voice = jpVoice;
    }

    utterance.onstart = () => callbacks.onStart?.();
    utterance.onend = () => callbacks.onEnd?.();
    utterance.onerror = () => callbacks.onError?.('음성 재생에 실패했습니다.');

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    callbacks.onError?.('음성 재생 중 오류가 발생했습니다.');
    return false;
  }
}
