import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';

/** One automatic retry per visit. Never schedule writes or keep retrying a hidden tab. */
export function useReadRetry(failed: boolean, read: () => Promise<void>) {
  const attempted = useRef(false);
  const running = useRef(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const retry = useCallback(() => {
    if (running.current) return;
    attempted.current = true;
    running.current = true;
    setSeconds(null);
    setBusy(true);
    void read().finally(() => {
      running.current = false;
      setBusy(false);
    });
  }, [read]);

  useFocusEffect(useCallback(() => {
    attempted.current = false;
  }, []));
  useFocusEffect(useCallback(() => {
    if (!failed || attempted.current || busy) return;
    const until = Date.now() + 5000;
    setSeconds(5);
    const timer = setInterval(() => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left > 0) setSeconds(left);
      else {
        clearInterval(timer);
        retry();
      }
    }, 1000);
    return () => {
      clearInterval(timer);
      setSeconds(null);
    };
  }, [busy, failed, retry]));

  return { retry, busy, countdown: seconds ? ' Retrying in ' + seconds + 's.' : '' };
}
