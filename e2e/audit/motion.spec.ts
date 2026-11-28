import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, openAs, ROUTES, scan, settle, test } from '../support';

/*
 * Motion audit for docs/qa/motion-audit.md.
 *  - With OS reduce-motion on, nothing moves: no element's transform passes through in-between
 *    values (opacity fades are allowed, CLAUDE.md "transforms become opacity or instant").
 *  - No tween runs longer than the longest preset in src/lib/motion.ts: 600 ms (imageZoom; the
 *    UI-feedback presets are ≤ 400 ms). Springs (motion.ts `spring.*`, FINAL values) are timed to
 *    when they settle, ≤ 750 ms; Framer Motion hands them to WAAPI with a linear(…) easing.
 *    Infinite loops (skeleton pulse, spinners) are listed, not timed.
 * Durations are measured two ways: CSS/WAAPI animations from document.getAnimations(), and
 * JS-driven Framer Motion animations as runs of inline-style changes on one element.
 * docs/design/motion-system.md is not in the repo (known gap), so motion.ts is the reference.
 */
const MAX_MS = 600;
/* A spring (motion.ts `spring.*`) has no fixed duration; the stiffest settle visibly well inside this. */
const MAX_JS_RUN_MS = 750;

/* Timings that are deliberately longer than a UI transition (decorative, idle-only, D-171, D-177). */
const LONG_ALLOWED = [/kiosk-attract/, /countdown/];

declare global {
  interface Window {
    __motion: { runs: { start: number; last: number; transforms: string[]; opacities: string[]; el: string }[]; anims: { kind: string; ms: number; infinite: boolean; spring: boolean; el: string }[] };
  }
}

async function instrument(page: Page) {
  await page.addInitScript(() => {
    const runs: Window['__motion']['runs'] = [];
    const anims: Window['__motion']['anims'] = [];
    window.__motion = { runs, anims };
    const open = new WeakMap<Element, Window['__motion']['runs'][number]>();
    const describe = (el: Element) => {
      const h = el as HTMLElement;
      const mark = h.closest('[data-motion-id]')?.getAttribute('data-motion-id');
      return `${el.tagName.toLowerCase()}${h.id ? `#${h.id}` : ''}${mark ? `[${mark}]` : ''}.${String(h.className?.toString?.() ?? '').split(' ').slice(0, 3).join('.')}`;
    };
    new MutationObserver((muts) => {
      const t = performance.now();
      for (const m of muts) {
        const el = m.target as HTMLElement;
        if (!el.style) continue;
        let r = open.get(el);
        if (!r || t - r.last > 80) {
          r = { start: t, last: t, transforms: [], opacities: [], el: describe(el) };
          runs.push(r);
          open.set(el, r);
        }
        r.last = t;
        if (!r.transforms.includes(el.style.transform)) r.transforms.push(el.style.transform);
        if (!r.opacities.includes(el.style.opacity)) r.opacities.push(el.style.opacity);
      }
    }).observe(document, { subtree: true, attributes: true, attributeFilter: ['style'] });
    const seen = new WeakSet<Animation>();
    window.setInterval(() => {
      for (const a of document.getAnimations()) {
        if (seen.has(a)) continue;
        seen.add(a);
        const timing = a.effect?.getComputedTiming();
        const target = (a.effect as KeyframeEffect | null)?.target;
        const kind = a instanceof CSSAnimation ? `css:${a.animationName}` : a instanceof CSSTransition ? `transition:${a.transitionProperty}` : 'waapi';
        const easing = (a.effect as KeyframeEffect | null)?.getKeyframes().map((k) => k.easing).join(' ') + ' ' + (timing?.easing ?? '');
        anims.push({ kind, ms: Number(timing?.duration ?? 0) + Number(timing?.delay ?? 0), infinite: timing?.iterations === Infinity, spring: easing.includes('linear('), el: target ? describe(target) : '' });
      }
    }, 50);
  });
}

async function collect(page: Page) {
  return page.evaluate(() => {
    const { runs, anims } = window.__motion;
    const moving = runs.filter((r) => r.transforms.filter((t) => t && t !== 'none').length >= 2);
    const fading = runs.filter((r) => r.opacities.filter((o) => o !== '').length >= 3);
    return {
      movingRuns: moving.map((r) => ({ el: r.el, ms: Math.round(r.last - r.start), steps: r.transforms.length })),
      jsRuns: [...moving, ...fading].map((r) => ({ el: r.el, ms: Math.round(r.last - r.start) })),
      anims,
    };
  });
}

/* A few interactions where the motion lives: a cart line, a kiosk card opening, a drawer. */
async function interact(page: Page, id: string) {
  if (id === 'P-01') {
    await page.locator('[data-scan-input]').waitFor();
    await scan(page, 'TBV0100284');
    await page.getByText(/Added Temple Jhumkas/).waitFor();
  }
  if (id === 'K-03') {
    await page.locator('ul[aria-label="Catalogue"] li button, ul[aria-label="Catalogue"] li a').first().click();
    await page.getByRole('dialog').first().waitFor();
  }
  if (id === 'AD-11') {
    await page.locator('tbody tr').first().click();
  }
  await page.waitForTimeout(900);
}

const AUDITED = ROUTES.filter((r) => r.area !== 'system' || r.id === 'S-02');
const report: Record<string, unknown> = {};

for (const reduce of [true, false] as const) {
  test.describe(reduce ? 'reduce motion' : 'full motion', () => {
    test.use({ reducedMotion: reduce ? 'reduce' : 'no-preference' });
    for (const route of AUDITED) {
      test(`${route.id} ${route.name}`, async ({ page }) => {
        await instrument(page);
        await openAs(page, route);
        await settle(page, route);
        await page.waitForTimeout(700);
        await interact(page, route.id);
        const r = await collect(page);
        report[`${reduce ? 'reduce' : 'full'}:${route.id}`] = r;
        mkdirSync('e2e/.reports', { recursive: true });
        writeFileSync(`e2e/.reports/motion-${reduce ? 'reduce' : 'full'}-${route.id}.json`, JSON.stringify(r, null, 2));

        const tooLong = r.anims.filter((a) => !a.infinite && a.ms > (a.spring ? MAX_JS_RUN_MS : MAX_MS) && !LONG_ALLOWED.some((re) => re.test(a.el + a.kind)));
        expect(tooLong, `CSS/WAAPI animations over ${MAX_MS} ms (springs ${MAX_JS_RUN_MS} ms)`).toEqual([]);
        const longJs = r.jsRuns.filter((j) => j.ms > MAX_JS_RUN_MS && !LONG_ALLOWED.some((re) => re.test(j.el)));
        expect(longJs, `JS animations running over ${MAX_JS_RUN_MS} ms`).toEqual([]);
        if (reduce) expect(r.movingRuns, 'transforms animate under reduced motion').toEqual([]);
      });
    }
  });
}
