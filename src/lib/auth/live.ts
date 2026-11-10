import type { AuthClient } from './types';

/*
 * NEXT_PUBLIC_API_MODE=live. Replace each stub with the NextAuth / API call listed in
 * PROGRESS.md ("Mock auth functions the backend must replace").
 */
const notWired = (fn: string) => () => Promise.reject(new Error(`auth.${fn}: live auth is not wired yet (see PROGRESS.md).`));

export const liveAuth: AuthClient = {
  getSession: notWired('getSession'),
  signIn: notWired('signIn'),
  signOut: notWired('signOut'),
  getSetupStatus: notWired('getSetupStatus'),
  setup: notWired('setup'),
  getToken: notWired('getToken'),
  acceptInvite: notWired('acceptInvite'),
  requestReset: notWired('requestReset'),
  resetPassword: notWired('resetPassword'),
};
