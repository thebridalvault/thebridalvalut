import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Automatic memoization: components re-render only when their inputs change (D-98).
  // The codebase already passes the compiler's lint rules (eslint-config-next).
  reactCompiler: true,
  // D-189: a kiosk tablet reaching the dev server by LAN address, e.g. DEV_ORIGINS=192.168.1.20 npm run dev.
  // Next blocks dev resources from other hosts unless they are listed here.
  allowedDevOrigins: (process.env.DEV_ORIGINS ?? '').split(',').map((h) => h.trim()).filter(Boolean),
  // AD-02 moved from /admin/products to /admin/inventory in Phase 3 (D-111). The query string is kept.
  async redirects() {
    return [{ source: '/admin/products', destination: '/admin/inventory', permanent: false }];
  },
};

export default nextConfig;
