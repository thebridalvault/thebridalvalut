import type { NextConfig } from 'next';

/* B1 security headers on every response (docs/backend/security.md §12). The CSP is per request (nonce), so src/proxy.ts sets it. */
const SECURITY_HEADERS = [
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()' },
];

/* B3: product photos come from Cloudinary's CDN (D-378), only this cloud's public products/ folder. */
const cloudName = process.env.CLOUDINARY_CLOUD_NAME;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // A second dev server (e.g. a live-API walk-through) beside the usual one needs its own output folder: NEXT_DIST_DIR=.next/live.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  poweredByHeader: false,
  images: {
    remotePatterns: cloudName ? [{ protocol: 'https', hostname: 'res.cloudinary.com', pathname: `/${cloudName}/image/upload/products/**` }] : [],
  },
  // Native addons, and the PDF engine (pdfkit reads its font metrics from its own folder): loaded by Node at run time, never bundled.
  serverExternalPackages: ['@node-rs/bcrypt', 'sharp', 'pdfkit', '@react-pdf/layout', '@react-pdf/render', '@react-pdf/font'],
  // B7: the PDF font is read from disk (src/server/invoice-pdf.ts), so the functions that render PDFs ship it (D-334).
  outputFileTracingIncludes: { '/api/orders/*/invoice': ['./src/server/fonts/*.ttf'], '/api/orders/*/email': ['./src/server/fonts/*.ttf'] },
  async headers() {
    return [{ source: '/:path*', headers: SECURITY_HEADERS }];
  },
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
  // Browsers still ask for /favicon.ico now and then (e.g. on client-side navigation); answer with the app icon.
  async rewrites() {
    return [{ source: '/favicon.ico', destination: '/icon.svg' }];
  },
};

export default nextConfig;
