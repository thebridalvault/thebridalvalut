/*
 * Screen states shared by the (server) pages and the (client) forms. Kept out of the
 * 'use client' files: a server component can't read plain values from a client module.
 */
export const LOGIN_REASONS = ['session-expired', 'signed-out', 'password-reset'] as const;
export type LoginReason = (typeof LOGIN_REASONS)[number];

/* Dev-only ?state= values (see DevStateSwitcher). */
export const LOGIN_DEV_STATES = ['error', 'locked', 'network', 'loading', 'success'] as const;
export const SETUP_DEV_STATES = ['token-invalid', 'loading', 'success'] as const;
export const ACCEPT_DEV_STATES = ['loading', 'success'] as const;
export const FORGOT_DEV_STATES = ['sent', 'locked', 'loading'] as const;
export const RESET_DEV_STATES = ['loading', 'success'] as const;

export type LoginDevState = (typeof LOGIN_DEV_STATES)[number];
export type SetupDevState = (typeof SETUP_DEV_STATES)[number];
export type AcceptDevState = (typeof ACCEPT_DEV_STATES)[number];
export type ForgotDevState = (typeof FORGOT_DEV_STATES)[number];
export type ResetDevState = (typeof RESET_DEV_STATES)[number];
