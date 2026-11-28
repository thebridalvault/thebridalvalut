import { mkdirSync, writeFileSync } from 'node:fs';
import { type Area, expect, openAs, ROUTES, settle, test } from '../support';

/*
 * Responsive audit for docs/qa/responsive.md: admin at 1440, 1024 and 768; POS at 1280 and
 * 1024 landscape; kiosk at 1024×768 and 768×1024; auth at 375. On each, after load:
 *   - no horizontal page scroll
 *   - no control (button, link, field, tab) off the side of the screen or clipped by a parent
 *   - no control whose own text overflows it (the label cut off)
 *   - every control can be brought into view and is the top element at its centre (not under a
 *     sticky bar or another layer)
 *   - no header, nav or footer scrolls sideways (its last items would be hidden with no cue)
 * Scrolling regions (tables in overflow-x-auto, chip rows) are allowed to hold off-screen content.
 * A screenshot of each is saved to e2e/.reports/shots for the visual pass.
 */
const SIZES: Record<Area, { w: number; h: number }[]> = {
  admin: [{ w: 1440, h: 900 }, { w: 1024, h: 768 }, { w: 768, h: 1024 }],
  pos: [{ w: 1280, h: 800 }, { w: 1024, h: 768 }],
  kiosk: [{ w: 1024, h: 768 }, { w: 768, h: 1024 }],
  auth: [{ w: 375, h: 812 }],
  system: [{ w: 375, h: 812 }, { w: 1440, h: 900 }],
};

interface Problem {
  kind: 'page-scroll' | 'off-screen' | 'clipped' | 'text-overflow' | 'covered' | 'bar-overflow';
  el: string;
  detail?: string;
}

for (const route of ROUTES) {
  for (const size of SIZES[route.area]) {
    test(`${route.id} ${route.name} @${size.w}x${size.h}`, async ({ page }) => {
      await page.setViewportSize({ width: size.w, height: size.h });
      await openAs(page, route);
      await settle(page, route);
      await page.waitForTimeout(300);
      mkdirSync('e2e/.reports/shots', { recursive: true });
      await page.screenshot({ path: `e2e/.reports/shots/${route.id}-${size.w}x${size.h}.png` });

      const problems: Problem[] = await page.evaluate(() => {
        const out: Problem[] = [];
        const W = window.innerWidth;
        const doc = document.scrollingElement!;
        if (doc.scrollWidth > W + 1) out.push({ kind: 'page-scroll', el: 'document', detail: `${doc.scrollWidth} > ${W}` });

        const name = (el: Element) => {
          const h = el as HTMLElement;
          const text = (h.getAttribute('aria-label') ?? h.innerText ?? '').replace(/\s+/g, ' ').trim().slice(0, 50);
          return `${el.tagName.toLowerCase()}${h.id ? `#${h.id}` : ''} "${text}"`;
        };
        const visible = (el: Element) => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return s.visibility !== 'hidden' && s.display !== 'none' && r.width > 0 && r.height > 0 && !el.closest('[aria-hidden="true"], .sr-only, [inert]');
        };
        /* Content inside a horizontal scroller is reachable by scrolling it. */
        const inScroller = (el: Element) => {
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const ox = getComputedStyle(p).overflowX;
            if ((ox === 'auto' || ox === 'scroll') && p.scrollWidth > p.clientWidth) return true;
          }
          return false;
        };
        const clipper = (el: Element) => {
          for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
            const s = getComputedStyle(p);
            if (s.overflowX === 'hidden' || s.overflowX === 'clip' || s.overflowY === 'hidden' || s.overflowY === 'clip') return p;
            if (s.overflowX === 'auto' || s.overflowX === 'scroll' || s.overflowY === 'auto' || s.overflowY === 'scroll') return null;
          }
          return null;
        };

        // Bars must fit: a nav, header or footer that scrolls sideways hides its last items with no cue
        // (a data table in its own scroller is fine: rows are expected to scroll).
        for (const bar of document.querySelectorAll('header, nav, footer')) {
          if (!visible(bar)) continue;
          for (const el of [bar, ...bar.querySelectorAll('*')]) {
            if (el.closest('.sr-only')) continue; // visually hidden text is clipped to 1px on purpose
            const ox = getComputedStyle(el).overflowX;
            if ((ox === 'auto' || ox === 'scroll' || ox === 'hidden') && el.scrollWidth > el.clientWidth + 1) {
              out.push({ kind: 'bar-overflow', el: name(el), detail: `${el.scrollWidth} > ${el.clientWidth} in <${bar.tagName.toLowerCase()}>` });
              break;
            }
          }
        }

        const controls = [...document.querySelectorAll('button, a[href], input:not([type="hidden"]), select, textarea, [role="tab"], [role="button"]')].filter(visible).slice(0, 250);
        const scrollY = window.scrollY;
        for (const el of controls) {
          const r = el.getBoundingClientRect();
          if (!inScroller(el) && (r.right > W + 1 || r.left < -1)) out.push({ kind: 'off-screen', el: name(el), detail: `left ${Math.round(r.left)}, right ${Math.round(r.right)} of ${W}` });
          const c = clipper(el);
          if (c) {
            const cr = c.getBoundingClientRect();
            const visibleW = Math.min(r.right, cr.right) - Math.max(r.left, cr.left);
            const visibleH = Math.min(r.bottom, cr.bottom) - Math.max(r.top, cr.top);
            // Fully hidden is a deliberate collapse (closed accordion, carousel slide); partly hidden is a bug.
            if (visibleW > 0 && visibleH > 0 && (visibleW < r.width - 2 || visibleH < r.height - 2) && !inScroller(el)) out.push({ kind: 'clipped', el: name(el), detail: `shows ${Math.round(visibleW)}×${Math.round(visibleH)} of ${Math.round(r.width)}×${Math.round(r.height)}` });
          }
          // The label and icon as drawn (a Range), against the control's box: catches a label running out of its button.
          // (scrollWidth isn't used: icon buttons widen their hit area with a pseudo-element on purpose.)
          const h = el as HTMLElement;
          if ((el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'tab') && h.innerText.trim() && getComputedStyle(h).textOverflow !== 'ellipsis' && !h.querySelector('.truncate')) {
            // Visible text only: an sr-only label is clipped to 1px on purpose.
            const tr = { left: Infinity, right: -Infinity, width: 0 };
            const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
              if (!n.textContent?.trim() || n.parentElement?.closest('.sr-only')) continue;
              const range = document.createRange();
              range.selectNodeContents(n);
              if (range.getClientRects().length === 0) continue; // not rendered (display: none)
              const b = range.getBoundingClientRect();
              tr.left = Math.min(tr.left, b.left);
              tr.right = Math.max(tr.right, b.right);
              tr.width = tr.right - tr.left;
            }
            if (tr.width > 0 && (tr.right > r.right + 1 || tr.left < r.left - 1)) out.push({ kind: 'text-overflow', el: name(el), detail: `contents ${Math.round(tr.left)}–${Math.round(tr.right)} in box ${Math.round(r.left)}–${Math.round(r.right)}` });
          }
        }
        // Reachable: scroll each control into view; the element at its centre must be it (or inside it).
        for (const el of controls.filter((e) => e.tagName === 'BUTTON' || e.tagName === 'A').slice(0, 120)) {
          if (inScroller(el)) continue;
          el.scrollIntoView({ block: 'center', inline: 'nearest' });
          const r = el.getBoundingClientRect();
          const x = r.left + r.width / 2;
          const y = r.top + r.height / 2;
          if (x < 0 || y < 0 || x > W || y > window.innerHeight) continue;
          const top = document.elementFromPoint(x, y);
          if (top && !el.contains(top) && !top.contains(el)) out.push({ kind: 'covered', el: name(el), detail: `under ${name(top)}` });
        }
        window.scrollTo(0, scrollY);
        return out;
      });

      mkdirSync('e2e/.reports', { recursive: true });
      writeFileSync(`e2e/.reports/responsive-${route.id}-${size.w}x${size.h}.json`, JSON.stringify(problems, null, 2));
      expect(problems, JSON.stringify(problems, null, 2)).toEqual([]);
    });
  }
}
