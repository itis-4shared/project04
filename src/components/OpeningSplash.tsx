import { useEffect, useRef, useState } from 'react';

interface OpeningSplashProps {
  onFinish: () => void;
  holdMs?: number;
  fadeMs?: number;
}

/**
 * Full-screen warm-ivory opening splash screen that seamlessly bridges
 * the native PWA startup image into the main study screen.
 */
export function OpeningSplash({
  onFinish,
  holdMs = 2500,
  fadeMs = 500,
}: OpeningSplashProps) {
  const [phase, setPhase] = useState<'visible' | 'fading'>('visible');
  const [imageReady, setImageReady] = useState(false);
  const fadeStartedRef = useRef(false);
  const finishTimerRef = useRef<number | null>(null);

  const startFadeOut = () => {
    if (fadeStartedRef.current) return;
    fadeStartedRef.current = true;
    setPhase('fading');
    finishTimerRef.current = window.setTimeout(() => {
      onFinish();
    }, fadeMs);
  };

  useEffect(() => {
    // Safety fallback so slow/offline environments never keep splash stuck
    const fallbackStart = window.setTimeout(() => {
      setImageReady(true);
    }, 400);

    return () => {
      window.clearTimeout(fallbackStart);
      if (finishTimerRef.current !== null) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!imageReady) return;
    const holdTimer = window.setTimeout(() => {
      startFadeOut();
    }, holdMs);

    return () => {
      window.clearTimeout(holdTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [imageReady, holdMs]);

  return (
    <div
      role="presentation"
      onClick={startFadeOut}
      style={{ transitionDuration: `${fadeMs}ms` }}
      className={`fixed inset-0 z-50 flex items-center justify-center overflow-hidden bg-[#fdf9ed] transition-opacity ease-out ${
        phase === 'fading' ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <img
        src={`${import.meta.env.BASE_URL}images/opening-splash.png`}
        alt="JLPT Daily Study & Review"
        onLoad={() => setImageReady(true)}
        onError={() => setImageReady(true)}
        style={{ transitionDuration: `${fadeMs}ms` }}
        className={`h-full w-full -translate-y-[5%] object-cover object-center transition-transform ease-out ${
          phase === 'fading' ? 'scale-[1.02]' : 'scale-100'
        }`}
      />
    </div>
  );
}
