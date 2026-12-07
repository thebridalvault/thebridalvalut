import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, test } from 'node:test';
import { PERMISSIONS, can, permissionsOf, type Principal } from './permissions';

/*
 * Guards that keep every later phase honest (D-234):
 *   every route handler goes through apiRoute() with an explicit permission;
 *   the role matrix matches docs/backend/permissions.md §2.
 */

const API_DIR = join(process.cwd(), 'src/app/api');
/** Dev-only routes: the local storage stand-in (D-284), 404 in production. */
const EXEMPT = ['dev/'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return routeFiles(p);
    return name === 'route.ts' ? [p] : [];
  });
}

describe('every API route uses apiRoute()', () => {
  const files = routeFiles(API_DIR).filter((f) => !EXEMPT.some((e) => relative(API_DIR, f).startsWith(e)));

  test('there is at least one route (health)', () => {
    assert.ok(files.some((f) => f.endsWith(join('health', 'route.ts'))));
  });

  for (const file of files) {
    test(relative(process.cwd(), file), () => {
      const src = readFileSync(file, 'utf8');
      for (const m of METHODS) {
        assert.ok(!new RegExp(`export\\s+(async\\s+)?function\\s+${m}\\b`).test(src), `${m} must be \`export const ${m} = apiRoute(...)\``);
        const exported = new RegExp(`export\\s+const\\s+${m}\\s*=\\s*([\\w.]+)\\(`).exec(src);
        if (exported) assert.equal(exported[1], 'apiRoute', `${m} must be built with apiRoute()`);
      }
      assert.match(src, /permission:\s*'[a-z_]+(:[a-z_]+)?'/, 'declares an explicit permission');
    });
  }
});

describe('permission matrix (docs/backend/permissions.md §2)', () => {
  const staffAllowed = [
    'orders:create',
    'bookings:pickup',
    'customers:id_proof_view',
    'products:set_out_of_service',
    'uploads:create',
    'wishlists:handle',
    'users:read_directory',
    'settings:read_pos',
  ] as const;
  const adminOnly = [
    'users:manage',
    'settings:write',
    'products:write',
    'products:delete',
    'products:read_cost',
    'orders:refund',
    'orders:void',
    'orders:discount_any',
    'bookings:backdate',
    'bookings:override_balance',
    'dashboard:read_money',
    'reports:read',
    'audit:read',
    'devices:manage',
    'customers:delete',
  ] as const;

  test('Staff hold the counter permissions and none of the Admin-only ones', () => {
    for (const p of staffAllowed) assert.ok(can('staff', p), p);
    for (const p of adminOnly) assert.ok(!can('staff', p), p);
  });

  test('Admin holds everything Staff holds, plus the Admin-only ones', () => {
    for (const p of permissionsOf('staff')) assert.ok(can('admin', p), p);
    for (const p of adminOnly) assert.ok(can('admin', p), p);
  });

  test('a kiosk device holds only the kiosk permissions', () => {
    assert.deepEqual([...permissionsOf('device')].sort(), ['kiosk:exit', 'kiosk:read', 'kiosk:wishlist_create', 'public']);
  });

  test('only a device can create a kiosk wishlist; only cron runs jobs', () => {
    const who = (p: (typeof PERMISSIONS)[number]) => (['admin', 'staff', 'device', 'cron', 'anonymous'] as Principal[]).filter((x) => can(x, p));
    assert.deepEqual(who('kiosk:wishlist_create'), ['device']);
    assert.deepEqual(who('cron:run'), ['cron']);
    assert.deepEqual((['admin', 'staff', 'device', 'cron', 'webhook', 'anonymous'] as Principal[]).filter((x) => can(x, 'webhooks:whatsapp')), ['webhook']);
  });

  test('anonymous holds only public', () => {
    assert.deepEqual([...permissionsOf('anonymous')], ['public']);
  });

  test('every permission is held by someone', () => {
    for (const p of PERMISSIONS) assert.ok((['admin', 'staff', 'device', 'cron', 'webhook', 'anonymous'] as Principal[]).some((x) => can(x, p)), p);
  });
});
