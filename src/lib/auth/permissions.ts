/*
 * The only place roles turn into permissions (docs/backend/permissions.md §1–§2, D-234).
 * Every route declares one with apiRoute({ permission }), every protected page with
 * requirePageAuth(). Capability permissions (marked cap) are checked inside handlers when
 * the input asks for more (a backdated date, a discount over the staff cap).
 *
 * Client-safe (no server imports): screens may use can() to hide actions, but the server
 * decides; src/server/permissions.ts re-exports this for server code.
 */

export const PERMISSIONS = [
  'public',
  'session:self',
  'admin:access',
  'users:read_directory',
  'users:manage',
  'settings:read_pos',
  'settings:read',
  'settings:write',
  'categories:read',
  'categories:write',
  'products:read',
  'products:read_cost', // cap
  'products:write',
  'products:delete',
  'products:set_out_of_service',
  'uploads:create',
  'uploads:product_image',
  'uploads:booking_photo',
  'customers:read',
  'customers:write',
  'customers:read_pii',
  'customers:id_proof_upload',
  'customers:id_proof_view',
  'customers:id_proof_delete',
  'customers:merge',
  'customers:delete',
  'availability:check',
  'orders:create',
  'orders:discount_any', // cap
  'orders:read',
  'orders:payment',
  'orders:refund',
  'orders:void',
  'orders:email',
  'orders:invoice_pdf',
  'bookings:read',
  'bookings:notes',
  'bookings:pickup',
  'bookings:return',
  'bookings:extend',
  'bookings:cancel',
  'bookings:complete',
  'bookings:edit_dates',
  'bookings:backdate', // cap
  'bookings:override_balance', // cap
  'bookings:override_late_fee', // cap
  'bookings:cancel_after_start', // cap
  'bookings:edit_dates_backward', // cap
  'dashboard:read',
  'dashboard:read_money', // cap
  'reports:read',
  'emails:test',
  'audit:read',
  'devices:manage',
  'wishlists:handle',
  'kiosk:read',
  'kiosk:wishlist_create',
  'kiosk:exit',
  'cron:run',
  // Customer WhatsApp (docs/whatsapp): the message log and booking timeline, a resend, the admin's test message.
  'notifications:read',
  'notifications:resend',
  'notifications:test',
  // Meta's webhook, proven by its X-Hub-Signature-256 (apiRoute auth: 'webhook').
  'webhooks:whatsapp',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** Who can hold permissions. `anonymous` holds only `public`. */
export type Principal = 'admin' | 'staff' | 'device' | 'cron' | 'webhook' | 'anonymous';

const STAFF: Permission[] = [
  'session:self',
  'users:read_directory',
  'settings:read_pos',
  'categories:read',
  'products:read',
  'products:set_out_of_service',
  // The upload routes' own permission; the handler then needs the one for the upload's kind.
  'uploads:create',
  'uploads:booking_photo',
  'customers:read',
  'customers:write',
  // Full phone, email and address (B4: responses mask them; every reveal is audited, D-293).
  'customers:read_pii',
  'customers:id_proof_upload',
  'customers:id_proof_view',
  'availability:check',
  'orders:create',
  'orders:read',
  'orders:payment',
  'orders:email',
  'orders:invoice_pdf',
  'bookings:read',
  'bookings:notes',
  'bookings:pickup',
  'bookings:return',
  'bookings:extend',
  'bookings:complete',
  'bookings:edit_dates',
  'dashboard:read',
  'wishlists:handle',
  'notifications:read',
  'notifications:resend',
];

const ADMIN_ONLY: Permission[] = [
  'admin:access',
  'users:manage',
  'settings:read',
  'settings:write',
  'categories:write',
  'products:read_cost',
  'products:write',
  'products:delete',
  'uploads:product_image',
  'customers:id_proof_delete',
  'customers:merge',
  'customers:delete',
  'orders:discount_any',
  'orders:refund',
  'orders:void',
  // B5 prompt: cancelling a booking is an Admin action (D-302; was Staff before the start day, D-144).
  'bookings:cancel',
  'bookings:backdate',
  'bookings:override_balance',
  'bookings:override_late_fee',
  'bookings:cancel_after_start',
  'bookings:edit_dates_backward',
  'dashboard:read_money',
  'reports:read',
  'emails:test',
  'notifications:test',
  'audit:read',
  'devices:manage',
  // Admin previews the kiosk (screen-inventory §0); kiosk:wishlist_create stays device-only.
  'kiosk:read',
  'kiosk:exit',
];

const MATRIX: Record<Principal, ReadonlySet<Permission>> = {
  admin: new Set<Permission>(['public', ...STAFF, ...ADMIN_ONLY]),
  staff: new Set<Permission>(['public', ...STAFF]),
  device: new Set<Permission>(['public', 'kiosk:read', 'kiosk:wishlist_create', 'kiosk:exit']),
  cron: new Set<Permission>(['public', 'cron:run']),
  webhook: new Set<Permission>(['public', 'webhooks:whatsapp']),
  anonymous: new Set<Permission>(['public']),
};

const NONE: ReadonlySet<Permission> = new Set();

/** Denies by default: an unknown principal or permission is false. */
export function can(principal: Principal, permission: Permission): boolean {
  return Object.hasOwn(MATRIX, principal) ? MATRIX[principal].has(permission) : false;
}

export function permissionsOf(principal: Principal): ReadonlySet<Permission> {
  return Object.hasOwn(MATRIX, principal) ? MATRIX[principal] : NONE;
}

/** A first sign-in that hasn't changed its password may still use these (D-343); everything else answers PASSWORD_CHANGE_REQUIRED. */
export const PASSWORD_CHANGE_EXEMPT: ReadonlySet<Permission> = new Set<Permission>(['public', 'session:self']);

/** Step-up stays valid this long after POST /api/auth/step-up (D-232; 5 minutes per the B2 prompt, stricter than the contract's 10, D-273). */
export const STEP_UP_WINDOW_MS = 5 * 60_000;
