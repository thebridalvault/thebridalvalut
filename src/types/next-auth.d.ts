import type { UserRole } from '@/validators/user';

/* Auth.js type augmentation (security.md §9): what authorize() returns and the JWT carries. */

declare module '@auth/core/types' {
  interface User {
    role?: UserRole;
    /** Random 32-byte session id (base64url); the database keeps only its SHA-256. */
    sid?: string;
  }
  interface Session {
    user?: { id: string; role?: UserRole };
  }
}

declare module '@auth/core/jwt' {
  interface JWT {
    role?: UserRole;
    sid?: string;
  }
}
