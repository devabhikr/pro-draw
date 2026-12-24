import { useEffect, useState } from 'react';

/** Phone-size screen (portrait phones and small landscape phones). */
export const MOBILE_QUERY = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)';

export function useIsMobile(): boolean {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia?.(MOBILE_QUERY).matches;
  const [mobile, setMobile] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(MOBILE_QUERY);
    const on = () => setMobile(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return mobile;
}

/** What to call this device in messages. */
export const useDeviceName = () => (useIsMobile() ? 'phone' : 'computer');
