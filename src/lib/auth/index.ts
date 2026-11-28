import { liveAuth } from './live';
import type { AuthClient } from './types';

/** The one auth client screens use: the B1/B2 auth routes. */
export const auth: AuthClient = liveAuth;

export * from './types';
export { ROLE_HOME, postLoginPath, roleCanAccess } from './redirect';
