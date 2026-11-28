import { mkdirSync, writeFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, openAs, ROUTES, settle, test } from '../support';

/*
 * axe on every route (WCAG 2.2 AA rule set). Serious and critical violations fail the test;
 * moderate and minor ones are reported in e2e/.reports/axe-*.json for docs/qa/accessibility.md.
 */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

for (const route of ROUTES) {
  test(`axe ${route.id} ${route.name}`, async ({ page }) => {
    await openAs(page, route);
    await settle(page, route);
    const builder = new AxeBuilder({ page }).withTags(TAGS).exclude('nextjs-portal');
    // AD-13: the emails render in sandboxed iframes axe can't enter; their HTML is checked by src/lib/email/email.test.ts and the Phase 9 axe pass.
    if (route.id === 'AD-13') builder.options({ iframes: false }).exclude('iframe');
    const result = await builder.analyze();
    const found = result.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 5).map((n) => ({ target: n.target.join(' '), summary: n.failureSummary?.split('\n').slice(0, 3).join(' ') })) }));
    mkdirSync('e2e/.reports', { recursive: true });
    writeFileSync(`e2e/.reports/axe-${route.id}.json`, JSON.stringify({ route: route.path, violations: found }, null, 2));
    const blocking = found.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    expect(blocking, JSON.stringify(blocking, null, 2)).toEqual([]);
  });
}
