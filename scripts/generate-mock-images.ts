/*
 * Writes the product illustrations used by mock mode (public/mock/products/*.svg).
 * Stand-ins for real photos: a garment or jewellery silhouette in the product's own colour
 * on a studio backdrop, 3:4 like the real product shots. Product colours, not UI colours,
 * so they live here rather than in tokens.css. Run: npx tsx scripts/generate-mock-images.ts
 *
 * Also writes src/services/mock/image-placeholders.ts (D-168): a tiny, soft SVG per image that
 * the kiosk shows blurred while the photo loads. A real upload pipeline stores the same kind of
 * data URI (e.g. a 16px WebP) next to each photo.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Kind = 'lehenga' | 'saree' | 'gown' | 'necklace' | 'earrings' | 'tikka' | 'drape' | 'veil' | 'potli' | 'juttis';

const PRODUCTS: Record<string, { kind: Kind; main: string; accent: string }> = {
  ruby: { kind: 'lehenga', main: '#9E1B32', accent: '#D4A64A' },
  ivory: { kind: 'lehenga', main: '#EFE6D4', accent: '#C9B48A' },
  emerald: { kind: 'lehenga', main: '#1F6B4F', accent: '#C9A24A' },
  blush: { kind: 'lehenga', main: '#E8B4B8', accent: '#B8A1A3' },
  maroon: { kind: 'lehenga', main: '#5E1A28', accent: '#C79A4B' },
  peach: { kind: 'lehenga', main: '#F2C3A0', accent: '#D9A27E' },
  kanjeevaram: { kind: 'saree', main: '#D4A12A', accent: '#A3245E' },
  banarasi: { kind: 'saree', main: '#B11E2E', accent: '#D8B157' },
  champagne: { kind: 'gown', main: '#E3D2B4', accent: '#C2AE88' },
  midnight: { kind: 'gown', main: '#1E2A4F', accent: '#8C97C2' },
  kundan: { kind: 'necklace', main: '#D9B45A', accent: '#B21F3A' },
  polki: { kind: 'necklace', main: '#E6D6A8', accent: '#3F7D5C' },
  jhumkas: { kind: 'earrings', main: '#C8A04A', accent: '#8C6A26' },
  tikka: { kind: 'tikka', main: '#D8B75E', accent: '#F4F0E6' },
  dupatta: { kind: 'drape', main: '#C2304A', accent: '#D9B65A' },
  veil: { kind: 'veil', main: '#F3EEE4', accent: '#DCD3C2' },
  potli: { kind: 'potli', main: '#7A1F3D', accent: '#D6AE55' },
  juttis: { kind: 'juttis', main: '#C9A44C', accent: '#8A6A2A' },
};

const W = 600;
const H = 800;

function frame(body: string, defs = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6F3EF"/><stop offset="1" stop-color="#E7E1DA"/></linearGradient>
<radialGradient id="floor" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.18"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
${defs}
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
<ellipse cx="300" cy="735" rx="210" ry="28" fill="url(#floor)"/>
${body}
</svg>`;
}

const shade = (main: string) => `<linearGradient id="fab" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${main}" stop-opacity="0.82"/><stop offset="0.45" stop-color="${main}"/><stop offset="1" stop-color="${main}" stop-opacity="0.78"/></linearGradient>`;

function front(kind: Kind, main: string, accent: string): string {
  const defs = shade(main);
  switch (kind) {
    case 'lehenga':
      return frame(
        `<path d="M250 150 Q300 130 350 150 L362 250 Q300 268 238 250 Z" fill="url(#fab)"/>
<path d="M240 262 Q300 280 360 262 L470 700 Q300 745 130 700 Z" fill="url(#fab)"/>
<path d="M150 650 Q300 692 450 650 L470 700 Q300 745 130 700 Z" fill="${accent}" opacity="0.9"/>
<path d="M240 262 Q300 280 360 262 L366 290 Q300 306 234 290 Z" fill="${accent}"/>
${Array.from({ length: 7 }, (_, i) => `<path d="M${205 + i * 32} 330 l6 300" stroke="${accent}" stroke-width="2" opacity="0.35"/>`).join('')}
<path d="M350 150 Q420 260 400 420 Q380 560 440 690" fill="none" stroke="${accent}" stroke-width="22" opacity="0.35" stroke-linecap="round"/>`,
        defs
      );
    case 'saree':
      return frame(
        `<path d="M255 140 Q300 125 345 140 L352 235 Q300 250 248 235 Z" fill="${accent}"/>
<path d="M245 240 Q300 255 355 240 L392 705 Q300 728 208 705 Z" fill="url(#fab)"/>
<path d="M345 140 Q410 230 372 330 L330 700 L392 705 Q420 420 400 300 Z" fill="${accent}" opacity="0.85"/>
<path d="M208 670 Q300 690 392 670 L392 705 Q300 728 208 705 Z" fill="${accent}"/>
${Array.from({ length: 6 }, (_, i) => `<path d="M${262 + i * 16} 470 l-8 230" stroke="#000" stroke-width="1.5" opacity="0.12"/>`).join('')}`,
        defs
      );
    case 'gown':
      return frame(
        `<path d="M262 145 Q300 132 338 145 L346 300 Q300 315 254 300 Z" fill="url(#fab)"/>
<path d="M254 300 Q300 315 346 300 L450 710 Q300 742 150 710 Z" fill="url(#fab)"/>
<path d="M254 300 Q300 315 346 300 L344 318 Q300 333 256 318 Z" fill="${accent}"/>
${Array.from({ length: 40 }, (_, i) => `<circle cx="${180 + ((i * 53) % 240)}" cy="${340 + ((i * 97) % 360)}" r="2.2" fill="${accent}" opacity="0.7"/>`).join('')}`,
        defs
      );
    case 'necklace': {
      const stones = Array.from({ length: 11 }, (_, i) => {
        const a = Math.PI * (0.15 + (0.7 * i) / 10);
        const x = 300 - Math.cos(a) * 130;
        const y = 330 + Math.sin(a) * 130;
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="15" fill="${main}" stroke="${accent}" stroke-width="4"/><path d="M${x.toFixed(1)} ${(y + 15).toFixed(1)} v26" stroke="${main}" stroke-width="3"/><circle cx="${x.toFixed(1)}" cy="${(y + 46).toFixed(1)}" r="6" fill="#F7F3EA"/>`;
      }).join('');
      return frame(
        `<path d="M220 120 Q300 100 380 120 L392 300 Q470 330 500 420 L500 740 L100 740 L100 420 Q130 330 208 300 Z" fill="#2B2B2B"/>
<path d="M170 330 Q300 520 430 330" fill="none" stroke="${main}" stroke-width="6"/>${stones}`,
        defs
      );
    }
    case 'earrings':
      return frame(
        [210, 390]
          .map(
            (x) => `<circle cx="${x}" cy="260" r="16" fill="none" stroke="${main}" stroke-width="5"/>
<circle cx="${x}" cy="310" r="26" fill="${main}"/>
<path d="M${x - 70} 470 Q${x} 330 ${x + 70} 470 Z" fill="${main}"/>
<path d="M${x - 70} 470 Q${x} 490 ${x + 70} 470" fill="none" stroke="${accent}" stroke-width="6"/>
${Array.from({ length: 9 }, (_, i) => `<circle cx="${x - 64 + i * 16}" cy="${492 + (i % 2) * 6}" r="5" fill="#F4EFE3"/>`).join('')}`
          )
          .join('')
      );
    case 'tikka':
      return frame(
        `<path d="M300 120 C300 220 300 320 300 420" stroke="${main}" stroke-width="5" fill="none" stroke-dasharray="2 9" stroke-linecap="round"/>
<circle cx="300" cy="470" r="48" fill="${main}"/><circle cx="300" cy="470" r="22" fill="${accent}"/>
<path d="M300 518 v40" stroke="${main}" stroke-width="4"/><ellipse cx="300" cy="590" rx="20" ry="28" fill="${accent}"/>`
      );
    case 'drape':
      return frame(
        `<path d="M140 220 Q300 160 460 220 L430 640 Q300 690 170 640 Z" fill="url(#fab)" opacity="0.92"/>
<path d="M170 610 Q300 660 430 610 L430 640 Q300 690 170 640 Z" fill="${accent}"/>
${Array.from({ length: 30 }, (_, i) => `<circle cx="${190 + ((i * 47) % 220)}" cy="${260 + ((i * 83) % 330)}" r="3" fill="${accent}" opacity="0.8"/>`).join('')}`,
        defs
      );
    case 'veil':
      return frame(
        `<path d="M300 110 Q200 300 150 720 L450 720 Q400 300 300 110 Z" fill="${main}" opacity="0.85"/>
<path d="M300 110 Q240 300 220 720" stroke="${accent}" stroke-width="2" fill="none"/><path d="M300 110 Q360 300 380 720" stroke="${accent}" stroke-width="2" fill="none"/>
<circle cx="300" cy="112" r="14" fill="${accent}"/>`
      );
    case 'potli':
      return frame(
        `<path d="M220 330 Q300 300 380 330 Q440 520 380 640 Q300 680 220 640 Q160 520 220 330 Z" fill="url(#fab)"/>
<path d="M230 330 Q300 360 370 330" stroke="${accent}" stroke-width="8" fill="none"/>
<path d="M260 320 Q300 200 340 320" stroke="${accent}" stroke-width="5" fill="none"/>
<circle cx="300" cy="500" r="54" fill="none" stroke="${accent}" stroke-width="6"/><circle cx="300" cy="500" r="20" fill="${accent}"/>`,
        defs
      );
    case 'juttis':
      return frame(
        [190, 410]
          .map(
            (x) => `<path d="M${x - 70} 600 Q${x - 80} 380 ${x} 320 Q${x + 70} 380 ${x + 66} 600 Q${x} 640 ${x - 70} 600 Z" fill="${main}"/>
<path d="M${x - 50} 480 Q${x} 440 ${x + 48} 480" stroke="${accent}" stroke-width="6" fill="none"/>
${Array.from({ length: 6 }, (_, i) => `<circle cx="${x - 30 + i * 12}" cy="${520 + (i % 2) * 14}" r="4" fill="${accent}"/>`).join('')}`
          )
          .join('')
      );
  }
}

/** A close-up: the fabric colour with a repeating gold motif. */
function detail(main: string, accent: string) {
  const motifs = Array.from({ length: 6 * 8 }, (_, i) => {
    const x = 50 + (i % 6) * 100 + (Math.floor(i / 6) % 2) * 50;
    const y = 50 + Math.floor(i / 6) * 100;
    return `<g transform="translate(${x} ${y})"><path d="M0 -26 Q22 -4 0 26 Q-22 -4 0 -26 Z" fill="${accent}"/><circle r="6" fill="${main}"/><circle r="2.5" fill="${accent}"/></g>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
<rect width="${W}" height="${H}" fill="${main}"/>${motifs}
<rect y="${H - 120}" width="${W}" height="120" fill="${accent}"/>
${Array.from({ length: 30 }, (_, i) => `<circle cx="${10 + i * 20}" cy="${H - 60}" r="6" fill="${main}"/>`).join('')}
</svg>`;
}

/* Placeholders: 3:4, the backdrop plus a soft blob of the product colour (front) or the fabric (detail). */
const dataUri = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const placeholderFront = (main: string) =>
  dataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 4"><defs><radialGradient id="g" cx=".5" cy=".55" r=".5"><stop offset="0" stop-color="${main}"/><stop offset="1" stop-color="${main}" stop-opacity="0"/></radialGradient></defs><rect width="3" height="4" fill="#EFEAE4"/><ellipse cx="1.5" cy="2.2" rx="1.2" ry="1.9" fill="url(#g)"/></svg>`
  );
const placeholderDetail = (main: string, accent: string) =>
  dataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 3 4"><rect width="3" height="4" fill="${main}"/><rect y="3.4" width="3" height=".6" fill="${accent}"/></svg>`);

const out = join(process.cwd(), 'public', 'mock', 'products');
mkdirSync(out, { recursive: true });
const placeholders: Record<string, string> = {};
for (const [key, { kind, main, accent }] of Object.entries(PRODUCTS)) {
  writeFileSync(join(out, `${key}-front.svg`), front(kind, main, accent));
  writeFileSync(join(out, `${key}-detail.svg`), detail(main, accent));
  placeholders[`/mock/products/${key}-front.svg`] = placeholderFront(main);
  placeholders[`/mock/products/${key}-detail.svg`] = placeholderDetail(main, accent);
}
writeFileSync(
  join(process.cwd(), 'src', 'services', 'mock', 'image-placeholders.ts'),
  `/* Generated by scripts/generate-mock-images.ts (D-168). Do not edit. */\nexport const IMAGE_PLACEHOLDERS: Record<string, string> = ${JSON.stringify(placeholders, null, 2)};\n`
);
console.log(`Wrote ${Object.keys(PRODUCTS).length * 2} images to ${out} and their placeholders`);
