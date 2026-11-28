import 'server-only';

/* Server code imports permissions from here; the matrix itself is client-safe (src/lib/auth/permissions.ts). */
export * from '@/lib/auth/permissions';
