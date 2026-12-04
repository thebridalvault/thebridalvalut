# Performance

How fast the pages are, why, and how to measure it again.

| File | What's in it |
|---|---|
| [explained.md](explained.md) | Plain-language report: why it was slow, what changed, what to keep doing, decisions for the owner |
| [baseline.md](baseline.md) | Measurements before any change (2026-12-03) |
| [findings.md](findings.md) | Every item checked, found or not found, with the evidence |
| [results.md](results.md) | Before and after, per page and per endpoint |

## Measuring

Always measure a production build; `next dev` compiles on demand and ships about 3× the JavaScript.

```bash
npm run perf:stack -- --db-latency=72   # production build on https://localhost:3443 (Ctrl-C stops)
npm run perf:pages -- --runs=5 --label=my-run   # cold loads of the 8 key pages → .data/perf/my-run.json
AUTH_DIR=.data/perf/auth node scripts/lighthouse.mjs https://localhost:3443
```

- `perf:stack` builds and starts the app with `PERF_TRACE=1` against a throwaway MongoDB replica set behind
  a TLS proxy that adds `--db-latency` ms to every database round trip. `72` is what this laptop measured
  to the Atlas cluster (AWS ap-south-1, Mumbai); `2` stands for the app running in Vercel `bom1`, next
  to it. `--skip-build` reuses the last build; `--dev` runs `next dev` instead.
- `perf:pages` opens each page in a fresh browser (empty cache) on a 40 ms / 10 Mbit/s connection and
  reports TTFB, first paint, when the last skeleton left the screen, LCP, JavaScript, requests, API
  calls and the database commands the server ran.
- `PERF_TRACE=1` (any environment, off by default) logs every database command as `perf.db`, the page
  sign-in check as `perf.span`, and adds `Server-Timing: auth, db (N queries), total` to API answers,
  visible in the browser's Network panel. Leave it unset in production.
- Bundle composition: `npx next analyze` (Turbopack's analyzer; `@next/bundle-analyzer` only works with webpack).
