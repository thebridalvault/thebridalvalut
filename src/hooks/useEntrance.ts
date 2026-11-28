'use client';

import { useEffect, useState } from 'react';

let navigated = false;

/**
 * `initial` for a page's entrance animation (the admin and kiosk templates). The first page after
 * a full load is already in the server HTML: it shows at once instead of waiting for JavaScript
 * to fade it in, so it paints early (LCP). Pages reached by client navigation still animate in.
 */
export function useEntrance(): 'hidden' | false {
  const [first] = useState(() => !navigated);
  useEffect(() => {
    navigated = true;
  }, []);
  return first ? false : 'hidden';
}
