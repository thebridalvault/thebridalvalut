import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NOTIFICATION_TYPES } from './constants';
import { cleanParam, MAX_PARAM_LENGTH, NOTIFICATION_TEMPLATES, renderBody, SAMPLE_VALUES, STORE, summariseItems, TEMPLATE_FOOTER, templateParams } from './templates';

/* Meta's template rules (docs/whatsapp/templates.md), checked before anything is submitted. */

describe('every template follows Meta’s rules', () => {
  for (const type of NOTIFICATION_TYPES) {
    const def = NOTIFICATION_TEMPLATES[type];
    it(def.name, () => {
      assert.match(def.name, /^[a-z0-9_]{1,512}$/);
      for (const [lang, raw] of Object.entries(def.body)) {
        const body = raw.replaceAll(STORE, 'The Bridal Vault');
        const vars = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
        assert.deepEqual(vars, def.params.map((_, i) => i + 1), `${lang}: {{1}}…{{n}} once each, in order`);
        assert.ok(!/^\s*\{\{/.test(body), `${lang}: no variable at the start`);
        assert.ok(!/\}\}\s*$/.test(body), `${lang}: no variable at the end`);
        assert.ok(body.length <= 1024, `${lang}: body ≤ 1024 characters`);
        assert.ok(!/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(body), `${lang}: no two variables side by side`);
        // UTILITY, not MARKETING: no offers or calls to buy.
        assert.ok(!/\b(offer|discount|sale now|deal|% off|promo|coupon|new arrivals?|shop now)\b/i.test(body), `${lang}: no promotional wording`);
      }
      for (const key of def.params) assert.ok(SAMPLE_VALUES[key], `sample for ${key}`);
    });
  }
  it('the footer fits Meta’s 60 characters', () => assert.ok(TEMPLATE_FOOTER.length <= 60));
});

describe('values', () => {
  it('line breaks, tabs and runs of spaces are flattened; long values are cut', () => {
    assert.equal(cleanParam('Ivory\nlace\t\tgown   set'), 'Ivory lace gown set');
    assert.equal(cleanParam('x'.repeat(80)).length, MAX_PARAM_LENGTH);
    assert.equal(cleanParam('   '), '-');
  });
  it('item lists are summarised', () => {
    assert.equal(summariseItems(['Ivory lace gown']), 'Ivory lace gown');
    assert.equal(summariseItems(['Ivory lace gown', 'Pearl tiara', 'Veil', 'Clutch']), 'Ivory lace gown, Pearl tiara and 2 more');
    assert.ok(summariseItems(['A very long bridal lehenga name that goes on', 'Another long name for a necklace', 'Veil']).length <= MAX_PARAM_LENGTH);
  });
  it('a missing value is a programming error, not a blank in a customer message', () => {
    assert.throws(() => templateParams(NOTIFICATION_TEMPLATES.sale_bill, { customerName: 'A' }));
  });
  it('renders what the customer reads', () => {
    const text = renderBody(NOTIFICATION_TEMPLATES.sale_bill, 'en', SAMPLE_VALUES, 'The Bridal Vault');
    assert.match(text, /^Hi Ananya, thank you for shopping at The Bridal Vault\. Order BK-2026-000142\./);
    assert.match(text, /Total: ₹25,000\.00/);
  });
});
