import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { EMAIL_TEMPLATES } from '../email-templates';
import { sampleEmailData } from './samples';
import { renderEmail, TEMPLATES, type EmailContext } from './templates';
import { EMAIL_COLOURS } from './theme';

/* Emails (D-200): token colours only, every template renders, user text is escaped. */

const ctx: EmailContext = {
  store: { storeName: 'The Bridal Vault', address: '14 Linking Road, Mumbai', phone: '+91 98200 41234', email: 'hello@example.com' },
  currency: 'INR',
  currencyMinorDigits: 2,
  locale: 'en-IN',
  timezone: 'Asia/Kolkata',
};
const lateFee = { type: 'per_day_flat' as const, value: 100_000, graceDays: 0 };
const samples = sampleEmailData('2026-11-11', { lateFee, reviewUrl: 'https://example.com/review', origin: 'https://pos.example.com' });

describe('email colours', () => {
  it('every literal is a copy of its token in tokens.css', () => {
    const css = readFileSync(new URL('../../styles/tokens.css', import.meta.url), 'utf8');
    const root = css.slice(0, css.indexOf('}'));
    for (const [name, { token, value }] of Object.entries(EMAIL_COLOURS)) {
      const m = root.match(new RegExp(`${token}:\\s*(#[0-9A-Fa-f]{6})`));
      assert.ok(m, `${token} missing from tokens.css`);
      assert.equal(value.toUpperCase(), m[1]!.toUpperCase(), `${name} drifted from ${token}`);
    }
  });
});

describe('templates', () => {
  it('every listed email has a template, and every template is listed', () => {
    assert.deepEqual(Object.keys(TEMPLATES).sort(), EMAIL_TEMPLATES.map((t) => t.key).sort());
  });

  for (const t of EMAIL_TEMPLATES) {
    it(`${t.key}: subject, preheader, responsive HTML and a text part`, () => {
      const e = renderEmail(t.key, samples[t.key] as never, ctx);
      assert.ok(e.subject.length > 5 && e.subject.length <= 90, e.subject);
      assert.ok(e.preheader.length > 5);
      assert.match(e.html, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
      assert.match(e.html, /@media \(max-width: 620px\)/);
      assert.match(e.html, /<html lang="en">/);
      assert.ok(!/<script/i.test(e.html), 'no script');
      assert.ok(!/var\(--/.test(e.html), 'no CSS variables (clients ignore them)');
      assert.ok(e.text.includes(ctx.store.storeName));
      assert.ok(!/[<>]/.test(e.text.replace(/<https?:[^>]+>/g, '')), 'text part has no markup');
    });
  }

  it('escapes names and links', () => {
    const e = renderEmail('thank-you', { customerName: '<img src=x onerror=alert(1)> Ana', reference: 'BK-1 & "2"', kind: 'sale', reviewUrl: 'https://example.com/?a=1&b="2"' }, ctx);
    assert.ok(!e.html.includes('<img'));
    assert.ok(e.html.includes('&lt;img'));
    assert.ok(e.html.includes('BK-1 &amp; &quot;2&quot;'));
    assert.ok(e.html.includes('href="https://example.com/?a=1&amp;b=&quot;2&quot;"'));
  });

  it('formats money in the store currency', () => {
    const e = renderEmail('booking-confirmation', samples['booking-confirmation'], { ...ctx, currency: 'USD', locale: 'en-US' });
    assert.ok(e.html.includes('$52,500.00'));
    assert.ok(!e.html.includes('₹'));
  });

  it('the thank-you email asks for a reply when there is no review link', () => {
    const e = renderEmail('thank-you', { ...samples['thank-you'], reviewUrl: undefined }, ctx);
    assert.ok(!e.html.includes('Write a review'));
    assert.ok(e.text.includes('reply'));
  });
});
