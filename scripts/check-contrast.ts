/*
 * WCAG 2.1 contrast gate for the locked colour system.
 *
 *   npm run check:contrast [-- path/to/colour-system.md]
 *
 * Reads hex tokens from src/styles/tokens.css and every declared pairing in
 * docs/design/colour-system.md, recomputes the contrast, and exits 1 if any text pair
 * is below 4.5:1 or any control boundary / icon is below 3:1. Exits 2 if the doc is
 * missing or declares no pairings, so CI never passes silently.
 *
 * The doc declares pairings in four shapes, all handled here:
 *   1. Core palette  | Role | Token | Hex | Used for | Contrast |
 *      "White text 6.0:1" = white on the row's colour; "19.8:1 on white" = the row's
 *      colour on white; "6.8:1 on tint" = on the same family's -subtle token; a bare
 *      "10.4:1" repeats the previous row's relation.
 *   2. Text/Background tables (status pills, calendar). A pattern cell that mentions
 *      "`#hex` stripes" adds a text-on-stripe pair.
 *   3. Semantic table: "`#hex` (white 6.5:1)" = white on that colour; a column titled
 *      "Text on tint" pairs with the "Tint" column.
 *   4. Prose: "... `#hex`, `#hex` ... 4.5:1 or better on white" checks each hex at that ratio.
 * Documented ratios are claims: flagged if higher than the real ratio rounded to 0.1.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const TOKENS = resolve(ROOT, 'src/styles/tokens.css');
const DOC = resolve(ROOT, process.argv[2] ?? 'docs/design/colour-system.md');

const TEXT_MIN = 4.5;
const UI_MIN = 3;

/* ---------- colour maths (WCAG 2.1 §1.4.3 / 1.4.11) ---------- */

type Rgb = [number, number, number];

function hexToRgb(hex: string): Rgb {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(hexToRgb(a)), luminance(hexToRgb(b))].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/* ---------- tokens ---------- */

function readTokens(): Map<string, string> {
  const css = readFileSync(TOKENS, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const root = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? '';
  const out = new Map<string, string>();
  for (const m of root.matchAll(/--([\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})\s*;/g)) out.set(m[1]!, m[2]!.toUpperCase());
  return out;
}

const tokens = readTokens();

interface Colour {
  label: string;
  hex: string;
}

const HEX = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/;
const fromHex = (hex: string): Colour => ({ label: hex.toUpperCase(), hex: hex.toUpperCase() });
const fromToken = (name: string): Colour | null => (tokens.has(name) ? { label: `--${name}`, hex: tokens.get(name)! } : null);

/** A surface named in prose: "white", "black", "ink", "tint" (relative to a token family), "muted". */
function namedSurface(word: string, subjectToken?: string): Colour | null {
  const w = word.toLowerCase();
  if (w === 'white') return fromToken('bg') ?? fromHex('#FFFFFF');
  if (w === 'black') return fromHex('#000000');
  if (w === 'tint' && subjectToken) return fromToken(`${subjectToken.split('-')[0]}-subtle`);
  if (w === 'muted') return fromToken('surface-muted');
  return fromToken(w);
}

/* ---------- pairs ---------- */

type Kind = 'text' | 'ui' | 'stated';

interface Pair {
  line: number;
  fg: Colour;
  bg: Colour;
  kind: Kind;
  need: number;
  claimed?: number;
}

const ratioIn = (s: string) => {
  const m = s.match(/(\d+(?:\.\d+)?)\s*:\s*1/);
  return m ? Number(m[1]) : undefined;
};

/** Boundary of a control (3:1) vs text (4.5:1), from the "used for" wording. */
const isBoundary = (s: string) => /\bedges?\b|boundary|border|outline|focus ring|icon only/i.test(s);

function cellsOf(line: string) {
  return line.replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
}

function parseDoc(md: string): Pair[] {
  const pairs: Pair[] = [];
  const lines = md.split('\n');
  let header: string[] | null = null;
  let lastRelation: { mode: 'white-text' } | { mode: 'on'; bg: Colour } = { mode: 'on', bg: namedSurface('white')! };

  lines.forEach((raw, i) => {
    const line = raw.trim();
    const lineNo = i + 1;

    // Shape 4: prose claim over a list of colours.
    if (!line.startsWith('|')) {
      header = null;
      const claim = line.match(/(\d+(?:\.\d+)?)\s*:\s*1 or better on (\w+)/i);
      const hexes = line.match(new RegExp(HEX.source, 'g'));
      const bg = claim ? namedSurface(claim[2]!) : null;
      if (claim && hexes && bg) {
        for (const h of hexes) pairs.push({ line: lineNo, fg: fromHex(h), bg, kind: 'stated', need: Number(claim[1]) });
      }
      return;
    }

    const cells = cellsOf(line);
    if (cells.every((c) => /^:?-{2,}:?$/.test(c))) return;
    if (!header) {
      header = cells;
      lastRelation = { mode: 'on', bg: namedSurface('white')! };
      return;
    }
    const h = header;
    const col = (re: RegExp) => h.findIndex((x) => re.test(x));

    // Shape 1: core palette with a prose "Contrast" column.
    const contrastCol = col(/^contrast$/i);
    if (contrastCol >= 0) {
      const text = cells[contrastCol] ?? '';
      const claimed = ratioIn(text);
      if (claimed === undefined) return;
      const tokenName = (cells[col(/^token$/i)] ?? '').match(/--([\w-]+)/)?.[1];
      const subject = (tokenName && fromToken(tokenName)) || (cells[col(/^hex$/i)]?.match(HEX)?.[0] && fromHex(cells[col(/^hex$/i)]!.match(HEX)![0]));
      if (!subject) return;
      const usedFor = `${cells[col(/role/i)] ?? ''} ${cells[col(/used for/i)] ?? ''}`;
      const on = text.match(/\bon (\w[\w-]*)/i);
      if (/white text/i.test(text)) lastRelation = { mode: 'white-text' };
      else if (on) {
        const bg = namedSurface(on[1]!, tokenName);
        if (bg) lastRelation = { mode: 'on', bg };
      }
      const kind: Kind = isBoundary(usedFor) ? 'ui' : 'text';
      const need = kind === 'ui' ? UI_MIN : TEXT_MIN;
      if (lastRelation.mode === 'white-text') pairs.push({ line: lineNo, fg: namedSurface('white')!, bg: subject, kind: 'text', need: TEXT_MIN, claimed });
      else pairs.push({ line: lineNo, fg: subject, bg: lastRelation.bg, kind, need, claimed });
      return;
    }

    // Shape 2: explicit Text / Background columns.
    const textCol = col(/^text$/i);
    const bgCol = col(/^background$/i);
    if (textCol >= 0 && bgCol >= 0) {
      const fgHex = cells[textCol]?.match(HEX)?.[0];
      const bgHex = cells[bgCol]?.match(HEX)?.[0];
      if (!fgHex || !bgHex) return;
      pairs.push({ line: lineNo, fg: fromHex(fgHex), bg: fromHex(bgHex), kind: 'text', need: TEXT_MIN });
      for (const c of cells) {
        const stripe = c.match(new RegExp(`(${HEX.source})\`?\\s*stripes`))?.[1];
        if (stripe) pairs.push({ line: lineNo, fg: fromHex(fgHex), bg: { label: 'stripe', hex: stripe.toUpperCase() }, kind: 'text', need: TEXT_MIN });
      }
      return;
    }

    // Shape 3: semantic table. "(white N:1)" cells, and "X on <Header>" columns.
    cells.forEach((c, ci) => {
      const hex = c.match(HEX)?.[0];
      if (!hex) return;
      const white = c.match(/\(white (\d+(?:\.\d+)?)\s*:\s*1\)/i);
      if (white) pairs.push({ line: lineNo, fg: namedSurface('white')!, bg: fromHex(hex), kind: 'text', need: TEXT_MIN, claimed: Number(white[1]) });
      const onHeader = h[ci]?.match(/^text on (\w+)$/i)?.[1];
      const targetCol = onHeader ? col(new RegExp(`^${onHeader}$`, 'i')) : -1;
      const targetHex = targetCol >= 0 ? cells[targetCol]?.match(HEX)?.[0] : undefined;
      if (targetHex) pairs.push({ line: lineNo, fg: fromHex(hex), bg: fromHex(targetHex), kind: 'text', need: TEXT_MIN, claimed: ratioIn(c) });
    });
  });
  return pairs;
}

/* ---------- run ---------- */

function main() {
  if (tokens.size === 0) {
    console.error(`✖ No hex tokens found in ${TOKENS}`);
    process.exit(2);
  }
  if (!existsSync(DOC)) {
    console.error(`✖ ${DOC} not found. The contrast gate reads its declared pairings.`);
    process.exit(2);
  }
  const pairs = parseDoc(readFileSync(DOC, 'utf8'));
  if (pairs.length === 0) {
    console.error(`✖ No foreground/background pairings found in ${DOC}.`);
    process.exit(2);
  }

  let failures = 0;
  let overstated = 0;
  const rows = pairs.map((p) => {
    const ratio = contrast(p.fg.hex, p.bg.hex);
    const ok = ratio >= p.need; // WCAG: no rounding up
    const claimOff = p.claimed !== undefined && p.claimed > Math.round(ratio * 10) / 10 + 1e-9;
    if (!ok) failures++;
    if (claimOff) overstated++;
    return {
      line: p.line,
      result: ok ? 'pass' : 'FAIL',
      foreground: `${p.fg.label}${p.fg.label === p.fg.hex ? '' : ` ${p.fg.hex}`}`,
      background: `${p.bg.label}${p.bg.label === p.bg.hex ? '' : ` ${p.bg.hex}`}`,
      kind: p.kind,
      needs: `${p.need}:1`,
      actual: `${ratio.toFixed(2)}:1`,
      claimed: p.claimed === undefined ? '' : `${p.claimed}:1${claimOff ? ' (overstated)' : ''}`,
    };
  });

  console.table(rows);
  console.log(`${pairs.length} pairs from ${DOC.replace(`${ROOT}/`, '')}: ${failures} failing, ${overstated} overstated claims.`);
  if (overstated) console.warn('⚠ Some documented ratios are higher than the computed value. Correct the doc text (colour values are FINAL).');
  if (failures) {
    console.error('✖ Contrast check failed.');
    process.exit(1);
  }
  console.log('✔ All declared pairings meet WCAG 2.1 AA.');
}

main();
