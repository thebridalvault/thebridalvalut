import { liveAuth } from './live';
import { lazyService } from '@/services/lazy';
import type { AuthClient } from './types';

export const AUTH_MODE = process.env.NEXT_PUBLIC_API_MODE === 'live' ? 'live' : 'mock';

/** The one auth client screens use (D-29: NEXT_PUBLIC_API_MODE=mock|live, default mock). */
/* Mock auth loads on first use, so its validators and fixtures stay out of page bundles (D-92). */
export const auth: AuthClient = AUTH_MODE === 'live' ? liveAuth : lazyService(() => import('./mock').then((m) => m.mockAuth));

export * from './types';
export { ROLE_HOME, postLoginPath, roleCanAccess } from './redirect';
