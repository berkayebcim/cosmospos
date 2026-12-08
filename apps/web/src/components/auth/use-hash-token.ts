'use client';

import { useEffect, useRef, useState } from 'react';
import { tokenFromHash } from '../../lib/auth-utils';

/**
 * Reads the one-time token from the URL fragment, then removes it from the
 * address bar and history so it is not left behind on shared devices.
 * The ref keeps the first read: effects run twice in development (Strict
 * Mode), and the second run would otherwise see the already-cleared hash.
 */
export function useHashToken(): { token: string | null; ready: boolean } {
  const captured = useRef<string | null | undefined>(undefined);
  const [state, setState] = useState<{ token: string | null; ready: boolean }>({
    token: null,
    ready: false,
  });
  useEffect(() => {
    if (captured.current === undefined) {
      captured.current = tokenFromHash(window.location.hash);
      if (window.location.hash) {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      }
    }
    setState({ token: captured.current, ready: true });
  }, []);
  return state;
}
