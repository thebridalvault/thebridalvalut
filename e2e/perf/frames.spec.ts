import { mkdirSync, writeFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { expect, pairKiosk, scan, signIn, test } from '../support';

/*
 * Dropped-frame profile for docs/qa/motion-audit.md (npm run perf, against a production build).
 * "Mid-range device" = Chrome with a 4× CPU slowdown. Headless Chrome has no GPU compositing, so
 * frame times here are pessimistic; the thresholds are loose and the numbers are the record.
 *   kiosk: scroll the catalogue grid, press a card, open the filter drawer
 *   POS:   scan 8 items into the cart, step quantities, remove lines (the cartLine animation),
 *          and the time from a scan's Enter to the line being on screen (motion must never delay it)
 */
const CPU = Number(process.env.CPU ?? 4);
const results: Record<string, unknown> = {};

test.afterAll(() => {
  mkdirSync('e2e/.reports', { recursive: true });
  writeFileSync(`e2e/.reports/perf-${test.info().project.name}-${Date.now()}.json`, JSON.stringify({ cpuSlowdown: CPU, ...results }, null, 2));
});

async function throttle(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
}

/** Frame intervals (ms) while `drive` runs, and a summary. */
async function frames(page: Page, drive: () => Promise<void>, settleMs = 800) {
  await page.evaluate(() => {
    const w = window as unknown as { __f: number[]; __rec: boolean };
    w.__f = [];
    w.__rec = true;
    let last = performance.now();
    const tick = (t: number) => {
      w.__f.push(t - last);
      last = t;
      if (w.__rec) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await drive();
  await page.waitForTimeout(settleMs);
  const f: number[] = await page.evaluate(() => {
    const w = window as unknown as { __f: number[]; __rec: boolean };
    w.__rec = false;
    return w.__f.slice(2);
  });
  const sorted = [...f].sort((a, b) => a - b);
  const q = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]! * 10) / 10;
  return {
    frames: f.length,
    fps: Math.round(1000 / (f.reduce((a, b) => a + b, 0) / f.length)),
    p50: q(0.5),
    p95: q(0.95),
    worst: Math.round(sorted.at(-1)! * 10) / 10,
    /** Frames that took longer than 1.5 × 16.7 ms: at least one frame was dropped. */
    dropped: f.filter((x) => x > 25).length,
  };
}

test('kiosk catalogue', async ({ page, context }) => {
  await pairKiosk(context);
  await page.setViewportSize({ width: 1280, height: 800 });
  await throttle(page);
  await page.goto('/kiosk/catalogue');
  await page.locator('ul[aria-label="Catalogue"] > li img').first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  await page.mouse.move(640, 500);

  results.kioskScroll = await frames(page, async () => {
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, 120);
      await page.waitForTimeout(16);
    }
  });
  await page.mouse.wheel(0, -100_000);
  await page.waitForTimeout(500);
  results.kioskCardPress = await frames(page, async () => {
    const card = page.locator('ul[aria-label="Catalogue"] > li button').nth(1);
    const box = (await card.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 100);
    await page.mouse.down();
    await page.waitForTimeout(250);
    await page.mouse.up();
  });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  results.kioskFilterDrawer = await frames(page, async () => {
    await page.getByRole('button', { name: /^Filters/ }).click();
    await page.getByRole('dialog').waitFor();
  });

  const r = results.kioskScroll as Awaited<ReturnType<typeof frames>>;
  expect(r.p50, 'median scroll frame').toBeLessThan(34);
});

test('POS cart', async ({ page, context }) => {
  await signIn(context, 'staff');
  await page.setViewportSize({ width: 1280, height: 800 });
  await throttle(page);
  await page.goto('/pos');
  await expect(page.locator('[data-scan-input]')).toBeFocused({ timeout: 30_000 });
  await page.waitForTimeout(800);

  const codes = ['TBV0100284', 'TBV0100354', 'TBV0100347', 'TBV0100361', 'TBV0100298', 'TBV0100333', 'TBV0100270', 'TBV0100256'];
  const latencies: number[] = [];
  results.posScan8 = await frames(page, async () => {
    for (const [i, code] of codes.entries()) {
      const t0 = Date.now();
      await scan(page, code);
      await expect(page.locator('article')).toHaveCount(i + 1, { timeout: 10_000 });
      latencies.push(Date.now() - t0);
    }
  });
  results.posScanToLineMs = { each: latencies, median: [...latencies].sort((a, b) => a - b)[Math.floor(latencies.length / 2)] };

  results.posQuantitySteps = await frames(page, async () => {
    const plus = page.locator('button[aria-label^="Increase quantity"]:not([disabled])').first();
    for (let i = 0; i < 6; i++) await plus.click();
  });
  results.posRemoveLines = await frames(page, async () => {
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('F8');
      await page.waitForTimeout(120);
    }
  });

  const median = (results.posScanToLineMs as { median: number }).median;
  expect(median, 'scan → line on screen at 4× CPU (motion must never delay input)').toBeLessThan(1000);
});
