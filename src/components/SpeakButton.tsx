import { useEffect, useState } from 'react';
import { isSpeechSupported, speakJapanese, stopSpeaking } from '../utils/speech';

interface SpeakButtonProps {
  text: string;
  label?: string;
  className?: string;
}

export function SpeakButton({
  text,
  label = '발음',
  className = '',
}: SpeakButtonProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const supported = isSpeechSupported();

  useEffect(() => {
    return () => {
      if (isSpeaking) stopSpeaking();
    };
  }, [isSpeaking]);

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setErrorMsg('');

    if (isSpeaking) {
      stopSpeaking();
      setIsSpeaking(false);
      return;
    }

    const started = speakJapanese(text, {
      onStart: () => setIsSpeaking(true),
      onEnd: () => setIsSpeaking(false),
      onError: (reason) => {
        setIsSpeaking(false);
        setErrorMsg(reason);
      },
    });
    if (!started && !errorMsg) {
      setIsSpeaking(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        onClick={handleClick}
        disabled={!supported}
        aria-label={`${label} 일본어 음성 ${isSpeaking ? '정지' : '재생'}`}
        aria-pressed={isSpeaking}
        className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1 rounded-xl border px-2.5 text-[0.78rem] font-bold transition-colors ${
          !supported
            ? 'cursor-not-allowed border-[var(--border)] bg-[#f1f5f9] text-[#94a3b8]'
            : isSpeaking
              ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
              : 'border-[#bfdbfe] bg-[var(--primary-light)] text-[var(--primary)] hover:bg-[#dbeafe]'
        } ${className}`.trim()}
      >
        {isSpeaking ? (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-4 w-4 shrink-0"
            fill="currentColor"
          >
            <rect x="6" y="6" width="12" height="12" rx="2" />
          </svg>
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-4 w-4 shrink-0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
        )}
        <span className="whitespace-nowrap">{isSpeaking ? '정지' : label}</span>
      </button>
      {errorMsg && (
        <span className="mt-0.5 text-[0.68rem] text-[var(--wrong-text)]">
          {errorMsg}
        </span>
      )}
    </span>
  );
}
