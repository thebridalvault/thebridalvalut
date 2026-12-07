import type { BookingStatus } from '@/lib/booking-status';
import { addDays, diffDays, toStoreDay, type IsoDay } from '@/lib/day';
import type { StoreSettings } from '@/validators/settings';
import type { UserRole, UserStatus } from '@/validators/user';
import type { CancelReason, ReturnCondition } from '@/lib/booking-constants';
import type { IdProofKind } from '@/lib/customer-constants';
import type { Measurements } from '@/validators/customer';
import { docNumber } from '@/lib/doc-numbers';
import type { BookingLineDTO, CustomerDTO, OrderKind, OrderStatus, PaymentKind, ProductDTO } from '@/services/types';
import { findDoubleBookings } from '@/lib/availability';

/*
 * Development and staging seed (scripts/seed.ts): an Indian bridal boutique in Mumbai. Every date
 * is relative to the store-local today, so the dashboard always has something due. Deterministic
 * (seeded PRNG), so a re-seed gives the same data and ids (the Playwright suite relies on them). Edge cases covered on purpose:
 *   overdue returns (one colliding with tomorrow's pickup), a product booked out for the
 *   next 30 days, an out-of-service and an archived product, unpaid balances, a 1-day
 *   rental, a deactivated user, a pending and an expired invite, a cancelled invite,
 *   an empty category.
 */

export const STORE_TZ = 'Asia/Kolkata';
const TZ_OFFSET_MIN = 330; // IST has no DST.
const rupees = (n: number) => Math.round(n * 100); // INR, 2 minor digits

/** Deterministic 24-hex ids: 66 · kind · b0 · counter. */
export const oid = (kind: number, n: number) => `66${kind.toString(16).padStart(2, '0')}b0${n.toString(16).padStart(18, '0')}`;
const K = { user: 1, category: 2, product: 3, customer: 4, order: 5, booking: 6, payment: 7, receipt: 8 } as const;

/* Users 1 (Admin) and 3 (Staff) are the sign-ins the Playwright suite uses (e2e/support.ts). */

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ---------- internal record shapes ---------- */

export interface SeedUser {
  id: string;
  name: string;
  email: string;
  phone?: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt?: string;
  createdAt: string;
  invite?: { purpose: 'invite' | 'reset'; expiresAt: string; token: string };
  lockedUntil?: string;
  /** D-321: deleted by an admin; only the name is kept, for history. */
  deleted?: true;
}

export interface SeedCategory {
  id: string;
  name: string;
}

export type SeedLine = BookingLineDTO;

export interface SeedBooking {
  id: string;
  /** D-193: BK-2026-000067. */
  bookingNumber: string;
  orderId: string;
  customerId: string;
  status: BookingStatus;
  lines: SeedLine[];
  createdAt: string;
  pickedUpAt?: string;
  returnedAt?: string;
  /* Phase 7 */
  notes?: string;
  extensions?: { fromEnd: IsoDay; toEnd: IsoDay; at: string; fee: number; byId: string }[];
  pickup?: { at: string; byId: string; idChecked: boolean; idNote?: string; photos: string[]; note?: string; overrideReason?: string };
  cancellation?: { at: string; byId: string; reason: CancelReason; note?: string };
  completedAt?: string;
}

export interface SeedReturn {
  bookingId: string;
  lineIndex: number;
  returnedAt: string;
  returnDate: IsoDay;
  condition: ReturnCondition;
  damageNotes?: string;
  photos: string[];
  lateDays: number;
  lateFee: number;
  damageCharge: number;
  depositRefunded: number;
  processedById: string;
}

/** AuditLog (schema-gaps G5). `actorId` 'system' for automatic changes. */
export interface SeedAudit {
  at: string;
  actorId: string;
  action: string;
  entity: 'booking' | 'customer' | 'payment' | 'product';
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

export interface SeedCustomer extends CustomerDTO {
  createdAt: string;
  measurementHistory: { measuredOn: IsoDay; values: Measurements; recordedById: string; recordedAt: string }[];
  /** D-153: private files; `url` is never sent, only short-lived links. */
  idProofs: { id: string; kind: IdProofKind; fileName: string; contentType: string; size: number; url: string; uploadedById: string; uploadedAt: string }[];
}

export interface SeedOrder {
  id: string;
  /** D-191: a sale order (saleLines only) or a rental order (one booking). */
  kind: OrderKind;
  /** The sale invoice number (TBV-…) or the booking's number (BK-…). */
  number: string;
  status: OrderStatus;
  customerId?: string;
  saleLines: { productId: string; name: string; qty: number; unitPrice: number; discount: number; tax: number }[];
  bookingIds: string[];
  createdById: string;
  /** Who closed the sale (D-207); absent = not assigned. */
  salesStaffId?: string;
  createdAt: string;
  /* Phase 5 checkouts snapshot their totals (tax, discount) at commit; seed orders derive them. */
  totals?: { subtotal: number; discount: number; tax: number; total: number; depositDue: number };
  discountReason?: string;
  termsVersion?: number;
  wishlistCode?: string;
  note?: string;
}

export interface SeedPayment {
  id: string;
  orderId: string;
  bookingId?: string;
  kind: PaymentKind;
  direction: 'in' | 'out';
  amount: number;
  method: string;
  takenById: string;
  at: string;
  reference?: string;
  /** Why it was taken or refunded (refunds, fee waivers). */
  note?: string;
  /** D-192: the rental receipt it's printed on (money in on a booking). */
  receiptId?: string;
}

/** D-192: one per payment event that takes money in on a booking. */
export interface SeedReceipt {
  id: string;
  number: string;
  bookingId: string;
  orderId: string;
  at: string;
  takenById: string;
}

export interface SeedDb {
  today: IsoDay;
  settings: StoreSettings;
  users: SeedUser[];
  categories: SeedCategory[];
  products: ProductDTO[];
  customers: SeedCustomer[];
  orders: SeedOrder[];
  bookings: SeedBooking[];
  payments: SeedPayment[];
  receipts: SeedReceipt[];
  returns: SeedReturn[];
  audit: SeedAudit[];
  /** `booking` / `receipt`: last number issued per year (the Counter collection, D-193). Sale invoices use settings.invoice.nextNumber. */
  counters: { id: number; booking: Record<string, number>; receipt: Record<string, number> };
  /** D-170: the kiosk exit PIN. A real server keeps only a hash and never returns it. */
  kioskExitPin: string;
}

/* ---------- builder ---------- */

const SKU_PREFIX: Record<string, string> = {
  Lehengas: 'LEH', Sarees: 'SAR', Gowns: 'GWN', Jewellery: 'JWL', Headpieces: 'HDP', 'Veils & dupattas': 'VEL', Accessories: 'ACC', Menswear: 'MEN',
};

export interface SeedOptions {
  /** ?scenario=bulk: 1,200 extra products, to check the inventory list at scale. */
  bulk?: boolean;
}

export function buildSeed(now = new Date(), { bulk = false }: SeedOptions = {}): SeedDb {
  const today = toStoreDay(now, STORE_TZ);
  const rand = mulberry32(20261108);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;

  /** ISO timestamp at store-local `hour` on today + offset. Times today never pass `now`; other days are as given. */
  const at = (offset: number, hour: number, minute = 0) => {
    const day = addDays(today, offset);
    const [y, m, d] = day.split('-').map(Number);
    const ms = Date.UTC(y!, m! - 1, d!, hour, minute) - TZ_OFFSET_MIN * 60_000;
    return new Date(offset === 0 ? Math.min(ms, now.getTime() - 5 * 60_000) : ms).toISOString();
  };

  /* Settings (schema-gaps §4). Values are sample data, all editable in /admin/settings. */
  const settings: StoreSettings = {
    version: 7,
    storeName: 'The Bridal Vault',
    address: '2nd floor, Shreeji Arcade, 14 Linking Road, Bandra West, Mumbai 400050',
    phone: '+91 98200 41234',
    email: 'hello@thebridalvault.in',
    taxId: '27AABCT1234F1Z5',
    timezone: STORE_TZ,
    locale: 'en-IN',
    currency: 'INR',
    currencyMinorDigits: 2,
    tax: {
      mode: 'inclusive',
      rates: [
        { id: 'gst-5', label: 'GST 5%', percentBp: 500 },
        { id: 'gst-18', label: 'GST 18%', percentBp: 1800 },
      ],
      defaultRateId: 'gst-18',
    },
    paymentMethods: ['Cash', 'UPI', 'Card', 'Bank transfer'],
    rental: {
      defaultBufferDays: 2,
      depositRule: { type: 'per_product', value: 0 },
      lateFee: { type: 'per_day_flat', value: rupees(1000), graceDays: 0 },
      // D-195: the balance can wait until the return unless the owner turns this on.
      requireFullPaymentAtPickup: false,
      minAdvanceBp: 0,
    },
    invoice: { prefix: 'TBV', nextNumber: 1, resetsYearly: true, bookingPrefix: 'BK', receiptPrefix: 'RCP' },
    terms: {
      version: 3,
      text: [
        '1. The rental period starts on the pickup date and ends on the return date shown on this invoice.',
        '2. A refundable security deposit is collected at pickup and returned after the outfit is inspected.',
        '3. Late returns are charged per day as shown in store. Damage beyond normal wear is charged at repair cost.',
        '4. Please do not wash, iron or alter rented outfits. Professional cleaning is included.',
        '5. Cancellations: advances are refunded at the store’s discretion.',
      ].join('\n'),
      refundPolicy: [
        'Sales: returns and refunds are at the store’s discretion and need this invoice.',
        'Rentals: the security deposit is refunded after the outfit is inspected, less any unpaid rent, late or damage charges. Days not used after pickup are not refunded.',
      ].join('\n'),
    },
    emailSender: { fromName: 'The Bridal Vault', fromAddress: 'bookings@thebridalvault.in' },
    // Sample data: on, so the POS shows WhatsApp status (the console provider sends nothing outside production).
    whatsapp: {
      enabled: true,
      defaultCountry: 'IN',
      languages: ['en'],
      defaultLanguage: 'en',
      pickupReminder: { daysBefore: 1, at: '10:00' },
      returnReminder: { daysBefore: 1, at: '10:00' },
      overdue: { dailyFor: 7, thenEvery: 3, max: 10 },
      quietHours: { start: '21:00', end: '09:00' },
      supportPhone: '+91 98200 41234',
      templateNames: {},
      optOutWords: ['STOP', 'UNSUBSCRIBE', 'STOP ALL'],
      emailFallback: false,
    },
    wishlistTtlHours: 2,
    inviteExpiryHours: 72,
    staffMaxDiscountPercent: 0,
    kiosk: { showPrices: true, idleSeconds: 60, exitPinSet: true },
    currencyLocked: true,
    invoiceMinNextNumber: 1,
  };

  /* Users (12, so the staff list has two pages at 10 per page). */
  const u = (n: number, name: string, email: string, role: UserRole, status: UserStatus, extra: Partial<SeedUser> = {}): SeedUser => ({
    id: oid(K.user, n), name, email, role, status, createdAt: at(-400 + n * 20, 11), ...extra,
  });
  const users: SeedUser[] = [
    u(1, 'Meera Krishnan', 'owner@bridalvault.test', 'admin', 'active', { phone: '+91 98200 10001', lastLoginAt: at(0, 9, 42) }),
    u(2, 'Rohan Mehta', 'rohan@bridalvault.test', 'admin', 'active', { phone: '+91 98200 10002', lastLoginAt: at(-3, 18, 5) }),
    u(3, 'Priya Sharma', 'staff@bridalvault.test', 'staff', 'active', { phone: '+91 98200 10003', lastLoginAt: at(0, 10, 2) }),
    u(4, 'Farhan Qureshi', 'farhan@bridalvault.test', 'staff', 'active', { phone: '+91 98200 10004', lastLoginAt: at(-1, 11, 15) }),
    u(5, 'Lakshmi Narayanan', 'lakshmi@bridalvault.test', 'staff', 'active', { phone: '+91 98200 10005', lastLoginAt: at(0, 10, 30) }),
    u(6, 'Divya Menon', 'former@bridalvault.test', 'staff', 'deactivated', { phone: '+91 98200 10006', lastLoginAt: at(-64, 19, 0) }),
    u(7, 'Kavya Reddy', 'kavya@bridalvault.test', 'staff', 'invited', { phone: '+91 98200 10007', createdAt: at(-1, 16, 20), invite: { purpose: 'invite', expiresAt: at(2, 16, 20), token: 'invite-valid' } }),
    u(8, 'Arjun Singh', 'arjun@bridalvault.test', 'staff', 'invited', { phone: '+91 98200 10008', createdAt: at(-5, 12, 0), invite: { purpose: 'invite', expiresAt: at(-2, 12, 0), token: 'invite-expired' } }),
    u(9, 'Simran Kaur', 'simran@bridalvault.test', 'staff', 'active', { phone: '+91 98200 10009', lastLoginAt: at(-2, 17, 45) }),
    u(10, 'Neha Joshi', 'neha@bridalvault.test', 'staff', 'active', { phone: '+91 98200 10010', lastLoginAt: at(-6, 12, 10) }),
    u(11, 'Vikram Rao', 'vikram@bridalvault.test', 'staff', 'invited', { createdAt: at(-9, 15, 0) }),
    u(12, 'Anjali Desai', 'anjali@bridalvault.test', 'staff', 'deactivated', { phone: '+91 98200 10012', lastLoginAt: at(-120, 18, 0) }),
  ];
  const tellers = [users[0]!, users[2]!, users[3]!, users[4]!, users[8]!].map((x) => x.id);

  const categories: SeedCategory[] = [
    ['lehengas', 'Lehengas'], ['sarees', 'Sarees'], ['gowns', 'Gowns'], ['jewellery', 'Jewellery'],
    ['headpieces', 'Headpieces'], ['veils', 'Veils & dupattas'], ['accessories', 'Accessories'], ['menswear', 'Menswear'],
  ].map(([, name], i) => ({ id: oid(K.category, i + 1), name: name! }));
  const cat = (name: string) => categories.find((c) => c.name === name)!.id;

  /* Products. Prices in paise. SKUs are category code + running number (D-99); barcodes are the store's pre-printed tags. */
  let pn = 0;
  const P = (name: string, category: string, o: Partial<ProductDTO>): ProductDTO => {
    pn += 1;
    const stockQty = o.stockQty ?? 1;
    return {
      id: oid(K.product, pn), name, sku: `${SKU_PREFIX[category]}-${String(pn).padStart(3, '0')}`, category: cat(category), barcode: `TBV${String(100200 + pn * 7).padStart(7, '0')}`,
      tracking: stockQty > 1 ? 'quantity' : 'unique', stockQty, usableQty: o.usableQty ?? stockQty, status: 'active',
      sellable: o.salePrice !== undefined, rentable: o.rentalPrice !== undefined, rentalPriceUnit: 'per_rental',
      images: [], showOnKiosk: true, version: 1 + (pn % 4), ...o,
    };
  };
  const products = {
    ruby: P('Ruby Zardozi Bridal Lehenga', 'Lehengas', { rentalPrice: rupees(45000), salePrice: rupees(210000), depositAmount: rupees(25000), size: 'M', colour: 'Ruby red', costPrice: rupees(120000) }),
    ivory: P('Ivory Chikankari Lehenga', 'Lehengas', { rentalPrice: rupees(28000), salePrice: rupees(125000), depositAmount: rupees(15000), size: 'S', colour: 'Ivory' }),
    emerald: P('Emerald Banarasi Lehenga', 'Lehengas', { rentalPrice: rupees(32000), depositAmount: rupees(18000), size: 'M', colour: 'Emerald', status: 'out_of_service', usableQty: 0 }),
    blush: P('Blush Pink Mirror-work Lehenga', 'Lehengas', { rentalPrice: rupees(26000), depositAmount: rupees(15000), size: 'L', colour: 'Blush pink' }),
    maroon: P('Maroon Velvet Lehenga', 'Lehengas', { rentalPrice: rupees(38000), salePrice: rupees(160000), depositAmount: rupees(20000), size: 'M', colour: 'Maroon' }),
    kanjeevaram: P('Kanjeevaram Silk Saree, Temple Border', 'Sarees', { rentalPrice: rupees(9500), salePrice: rupees(68000), depositAmount: rupees(10000), colour: 'Mustard and magenta' }),
    banarasi: P('Red Banarasi Bridal Saree', 'Sarees', { salePrice: rupees(54000), colour: 'Red' }),
    champagne: P('Champagne Reception Gown', 'Gowns', { rentalPrice: rupees(18000), salePrice: rupees(72000), depositAmount: rupees(10000), size: 'S', colour: 'Champagne' }),
    midnight: P('Midnight Sequin Cocktail Gown', 'Gowns', { rentalPrice: rupees(3500), rentalPriceUnit: 'per_day', depositAmount: rupees(8000), size: 'M', colour: 'Midnight blue' }),
    kundan: P('Kundan Bridal Necklace Set', 'Jewellery', { stockQty: 2, rentalPrice: rupees(8500), salePrice: rupees(48000), depositAmount: rupees(12000) }),
    polki: P('Polki Choker Set', 'Jewellery', { rentalPrice: rupees(12000), depositAmount: rupees(20000) }),
    jhumkas: P('Temple Jhumkas, Antique Gold', 'Jewellery', { stockQty: 6, rentalPrice: rupees(900), salePrice: rupees(4200), depositAmount: rupees(1500) }),
    tikka: P('Pearl Drop Maang Tikka', 'Headpieces', { stockQty: 4, rentalPrice: rupees(700), salePrice: rupees(3200), depositAmount: rupees(1000) }),
    kaleera: P('Gold-plated Kaleera Pair', 'Jewellery', { stockQty: 10, salePrice: rupees(2800) }),
    nath: P('Kundan Nath (Nose Ring)', 'Jewellery', { stockQty: 3, rentalPrice: rupees(600), salePrice: rupees(2400), depositAmount: rupees(1000) }),
    haathphool: P('Kundan Haath Phool', 'Jewellery', { stockQty: 4, rentalPrice: rupees(800), salePrice: rupees(3600), depositAmount: rupees(1200) }),
    chooda: P('Red and Ivory Bridal Chooda', 'Jewellery', { stockQty: 12, salePrice: rupees(3900) }),
    dupatta: P('Net Dupatta with Gota Patti', 'Veils & dupattas', { stockQty: 3, rentalPrice: rupees(1500), salePrice: rupees(6500), depositAmount: rupees(2000) }),
    veil: P('Cathedral Veil, Ivory Tulle', 'Veils & dupattas', { stockQty: 2, rentalPrice: rupees(2500), salePrice: rupees(9800), depositAmount: rupees(3000) }),
    passa: P('Polki Passa (Side Tikka)', 'Headpieces', { stockQty: 2, rentalPrice: rupees(1200), salePrice: rupees(5500), depositAmount: rupees(2000) }),
    gajra: P('Artificial Mogra Gajra', 'Accessories', { stockQty: 20, salePrice: rupees(450), showOnKiosk: false }),
    potli: P('Zardozi Potli Bag', 'Accessories', { stockQty: 8, salePrice: rupees(2200) }),
    juttis: P('Gold Zari Juttis', 'Accessories', { stockQty: 6, salePrice: rupees(3400), size: 'UK 4–7' }),
    peach: P('Peach Organza Lehenga (2023 line)', 'Lehengas', { rentalPrice: rupees(20000), depositAmount: rupees(12000), size: 'M', status: 'archived', usableQty: 0, showOnKiosk: false }),
    mathapatti: P('Kundan Matha Patti', 'Headpieces', { stockQty: 2, rentalPrice: rupees(1000), salePrice: rupees(4800), depositAmount: rupees(1500) }),
  };
  type PKey = keyof typeof products;

  /* Photos (illustrations in public/seed/products) and descriptions. Some products have none, for the empty states. */
  const photo = (key: string, view: 'front' | 'detail', alt: string) => ({ url: `/seed/products/${key}-${view}.svg`, alt });
  const extras: Partial<Record<PKey, Pick<ProductDTO, 'description' | 'images'>>> = {
    ruby: { description: 'Hand-embroidered zardozi on raw silk with a can-can lining. Comes with a net dupatta and a padded blouse (alterable by 2 inches).', images: [photo('ruby', 'front', 'Ruby red bridal lehenga with gold zardozi, front view'), photo('ruby', 'detail', 'Close-up of the gold zardozi border on the ruby lehenga')] },
    ivory: { description: 'Lucknowi chikankari on georgette with mukaish highlights. Light enough for day ceremonies.', images: [photo('ivory', 'front', 'Ivory chikankari lehenga, front view'), photo('ivory', 'detail', 'Close-up of white thread chikankari work')] },
    emerald: { description: 'Banarasi brocade in emerald with an antique gold border. In repair: hem being restitched.', images: [photo('emerald', 'front', 'Emerald Banarasi lehenga, front view')] },
    blush: { description: 'Mirror and thread work on a blush pink organza base.', images: [photo('blush', 'front', 'Blush pink mirror-work lehenga, front view')] },
    maroon: { description: 'Deep maroon velvet with dabka and sequin work. Heavy; recommend a fitting.', images: [photo('maroon', 'front', 'Maroon velvet lehenga, front view'), photo('maroon', 'detail', 'Close-up of sequin and dabka work on maroon velvet')] },
    kanjeevaram: { description: 'Pure silk Kanjeevaram with a temple border and contrast pallu.', images: [photo('kanjeevaram', 'front', 'Mustard Kanjeevaram saree with magenta temple border, draped')] },
    banarasi: { description: 'Katan silk Banarasi with gold zari buttis.', images: [photo('banarasi', 'front', 'Red Banarasi bridal saree, draped')] },
    champagne: { description: 'Floor-length tulle gown with a corset bodice, for receptions and cocktail nights.', images: [photo('champagne', 'front', 'Champagne reception gown, front view')] },
    midnight: { description: 'Sequinned cocktail gown, priced per day.', images: [photo('midnight', 'front', 'Midnight blue sequin cocktail gown, front view')] },
    kundan: { description: 'Necklace, earrings and maang tikka. Two identical sets.', images: [photo('kundan', 'front', 'Kundan bridal necklace set on a display bust'), photo('kundan', 'detail', 'Close-up of the kundan stones and pearl drops')] },
    polki: { description: 'Uncut polki choker with matching earrings. High demand: book early.', images: [photo('polki', 'front', 'Polki choker set on a display bust')] },
    jhumkas: { images: [photo('jhumkas', 'front', 'Pair of antique gold temple jhumkas')] },
    tikka: { images: [photo('tikka', 'front', 'Pearl drop maang tikka')] },
    dupatta: { images: [photo('dupatta', 'front', 'Net dupatta with gota patti border, folded')] },
    veil: { description: '3.5 m cathedral-length tulle veil with a raw edge.', images: [photo('veil', 'front', 'Ivory cathedral veil, full length')] },
    potli: { images: [photo('potli', 'front', 'Zardozi potli bag with drawstring')] },
    juttis: { images: [photo('juttis', 'front', 'Pair of gold zari juttis')] },
    peach: { images: [photo('peach', 'front', 'Peach organza lehenga, front view')] },
  };
  for (const [key, extra] of Object.entries(extras) as [PKey, Pick<ProductDTO, 'description' | 'images'>][]) Object.assign(products[key], extra);

  /* Silhouette and style tags for the kiosk filter (D-164). */
  const tags: Partial<Record<PKey, string[]>> = {
    ruby: ['Flared', 'Heavy work'], ivory: ['A-line', 'Lightweight'], emerald: ['Flared'], blush: ['A-line', 'Lightweight'], maroon: ['Flared', 'Heavy work'],
    kanjeevaram: ['Traditional', 'Silk'], banarasi: ['Traditional', 'Silk'], champagne: ['Ball gown', 'Reception'], midnight: ['Sheath', 'Reception'],
    kundan: ['Heavy work', 'Traditional'], polki: ['Choker'], jhumkas: ['Traditional'], veil: ['Cathedral length'], dupatta: ['Lightweight'], peach: ['A-line'],
  };
  for (const [key, t] of Object.entries(tags) as [PKey, string[]][]) products[key].tags = t;
  /* The kiosk welcome slideshow (D-171). */
  for (const key of ['ruby', 'ivory', 'champagne', 'kundan', 'kanjeevaram', 'maroon'] as const) products[key].featured = true;

  const customerNames: [string, string, string?][] = [
    ['Aditi Rao', '+91 98201 23456', 'aditi.rao@gmail.com'], ['Sneha Kapoor', '+91 99300 11872', 'sneha.kapoor@outlook.com'],
    ['Riya Malhotra', '+91 98190 44521'], ['Pooja Iyer', '+91 97690 33018', 'pooja.iyer@gmail.com'],
    ['Nandini Pillai', '+91 98674 20931', 'nandini.p@yahoo.in'], ['Ishita Banerjee', '+91 90040 66217', 'ishita.b@gmail.com'],
    ['Tanvi Deshmukh', '+91 98925 71340', 'tanvi.deshmukh@gmail.com'], ['Harleen Gill', '+91 98111 56780'],
    ['Zoya Sheikh', '+91 99875 10293', 'zoya.sheikh@gmail.com'], ['Meghna Nair', '+91 98450 87123', 'meghna.nair@gmail.com'],
    ['Shruti Agarwal', '+91 93222 40117'], ['Fatima Ansari', '+91 98700 31456', 'fatima.ansari@gmail.com'],
    ['Kritika Bose', '+91 98310 22789', 'kritika.bose@gmail.com'], ['Ritu Chawla', '+91 98102 66543'],
    ['Anushka Patil', '+91 97022 18890', 'anushka.patil@gmail.com'], ['Bhavna Shah', '+91 98201 77654', 'bhavna.shah@gmail.com'],
    ['Gauri Kulkarni', '+91 98902 33451'], ['Pallavi Hegde', '+91 99860 12398', 'pallavi.hegde@gmail.com'],
    ['Sana Mirza', '+91 98197 45120', 'sana.mirza@gmail.com'], ['Tara D’Souza', '+91 98208 90134', 'tara.dsouza@gmail.com'],
    ['Mansi Joshi', '+91 98330 56712'], ['Avantika Sen', '+91 98300 47621', 'avantika.sen@gmail.com'],
    ['Rhea Fernandes', '+91 98923 11094', 'rhea.f@gmail.com'], ['Deepika Venkatesh', '+91 98840 29371', 'deepika.v@gmail.com'],
    ['Jasmine Kaur', '+91 98140 63258'], ['Swati Mishra', '+91 94150 78302', 'swati.mishra@gmail.com'],
    ['Neelam Thakur', '+91 98160 24477'], ['Komal Arora', '+91 98110 90321', 'komal.arora@gmail.com'],
    ['Ankita Verma', '+91 98207 61034', 'ankita.verma@gmail.com'], ['Lavanya Subramaniam', '+91 98410 55873', 'lavanya.s@gmail.com'],
    ['Ayesha Khan', '+91 98201 98765'], ['Prachi Gokhale', '+91 98229 41760', 'prachi.gokhale@gmail.com'],
  ];
  const customers: SeedCustomer[] = customerNames.map(([name, phone, email], i) => ({
    id: oid(K.customer, i + 1), name, phone, email,
    notes: i === 0 ? 'Wedding 18 Nov. Prefers fittings after 5 pm.' : i === 6 ? 'Mehendi and sangeet outfits too; ask about jewellery bundle.' : undefined,
    createdAt: at(-120 + i * 2, 12, 10), measurementHistory: [], idProofs: [],
  }));
  /* Measurements (cm) with a history for the first few brides (D-152). */
  const measured: [number, Measurements, number][] = [[0, { bust: 86, waist: 68, hips: 94, height: 163 }, -12], [3, { bust: 90, waist: 72, hips: 98 }, -30], [6, { bust: 84, waist: 66, hips: 92, height: 158 }, -20]];
  for (const [i, values, offset] of measured) {
    const c = customers[i]!;
    c.measurements = values;
    c.measuredOn = addDays(today, offset);
    c.measurementHistory = [
      { measuredOn: addDays(today, offset - 45), values: { ...values, waist: (values.waist ?? 70) + 2, hips: (values.hips ?? 95) + 1.5 }, recordedById: oid(K.user, 3), recordedAt: at(offset - 45, 16, 20) },
      { measuredOn: addDays(today, offset - 90), values: { ...values, waist: (values.waist ?? 70) + 3.5 }, recordedById: oid(K.user, 5), recordedAt: at(offset - 90, 15, 5) },
    ];
  }
  customers[0]!.idProofs = [{ id: oid(9, 1), kind: 'government_id', fileName: 'aditi-id-front.png', contentType: 'image/png', size: 182_340, url: SAMPLE_ID_IMAGE, uploadedById: oid(K.user, 3), uploadedAt: at(-34, 12, 30) }];
  /* Possible duplicates (D-156): an old walk-in record with Aditi's email, and Sneha's number typed with a leading 0. */
  customers.push(
    { id: oid(K.customer, 33), name: 'Aditi R.', phone: '+91 91670 22841', email: 'aditi.rao@gmail.com', notes: 'Walk-in, bought jhumkas.', createdAt: at(-200, 13, 0), measurementHistory: [], idProofs: [] },
    { id: oid(K.customer, 34), name: 'Sneha K', phone: '099300 11872', createdAt: at(-160, 18, 40), measurementHistory: [], idProofs: [] }
  );
  const C = (name: string) => customers.find((c) => c.name === name)!.id;

  const orders: SeedOrder[] = [];
  const bookings: SeedBooking[] = [];
  const payments: SeedPayment[] = [];
  const returns: SeedReturn[] = [];
  let payN = 0;
  const pay = (p: Omit<SeedPayment, 'id' | 'takenById' | 'method'> & { method?: string; takenById?: string }) => {
    payN += 1;
    payments.push({ id: oid(K.payment, payN), method: p.method ?? pick(['UPI', 'UPI', 'Card', 'Cash', 'Bank transfer']), takenById: p.takenById ?? pick(tellers), ...p });
  };

  /* Rental bookings. Offsets are days from today; days are inclusive (end = start + days − 1). */
  interface Spec {
    c: string;
    items: [PKey, number?][];
    start: number;
    days: number;
    status: BookingStatus;
    created: number;
    paid: 'none' | 'advance' | 'full';
    /** Return day offset for returned/completed (defaults to the end date). */
    returned?: number;
    /** Picked up but left a balance (Admin override at pickup). */
    balanceAtPickup?: boolean;
  }
  const specs: Spec[] = [
    // Overdue: ruby lehenga 3 days late, and Sneha picks it up tomorrow (return collision, E3).
    { c: 'Aditi Rao', items: [['ruby'], ['kundan']], start: -6, days: 4, status: 'picked_up', created: -34, paid: 'full' },
    { c: 'Sneha Kapoor', items: [['ruby']], start: 1, days: 3, status: 'reserved', created: -20, paid: 'advance' },
    { c: 'Riya Malhotra', items: [['champagne']], start: -2, days: 2, status: 'picked_up', created: -15, paid: 'full' },
    // Due back today.
    { c: 'Pooja Iyer', items: [['ivory'], ['tikka']], start: -3, days: 4, status: 'picked_up', created: -25, paid: 'full' },
    { c: 'Nandini Pillai', items: [['kanjeevaram']], start: -1, days: 2, status: 'picked_up', created: -11, paid: 'full' },
    { c: 'Ishita Banerjee', items: [['midnight']], start: -2, days: 3, status: 'returned', created: -9, paid: 'full', returned: 0 },
    // Pickups today.
    { c: 'Tanvi Deshmukh', items: [['maroon'], ['jhumkas', 2]], start: 0, days: 3, status: 'reserved', created: -18, paid: 'advance' },
    { c: 'Harleen Gill', items: [['blush']], start: 0, days: 2, status: 'picked_up', created: -16, paid: 'full' },
    { c: 'Zoya Sheikh', items: [['veil'], ['dupatta']], start: 0, days: 1, status: 'reserved', created: -6, paid: 'full' },
    // Tomorrow.
    { c: 'Meghna Nair', items: [['kundan'], ['haathphool']], start: 1, days: 2, status: 'reserved', created: -10, paid: 'advance' },
    { c: 'Shruti Agarwal', items: [['passa'], ['nath']], start: -2, days: 4, status: 'picked_up', created: -14, paid: 'full' },
    { c: 'Fatima Ansari', items: [['mathapatti']], start: -1, days: 3, status: 'picked_up', created: -8, paid: 'advance', balanceAtPickup: true },
    // Polki choker booked back to back: no free day in the next 30.
    { c: 'Kritika Bose', items: [['polki']], start: -1, days: 5, status: 'picked_up', created: -40, paid: 'full' },
    { c: 'Ritu Chawla', items: [['polki']], start: 6, days: 7, status: 'reserved', created: -29, paid: 'advance' },
    { c: 'Anushka Patil', items: [['polki']], start: 15, days: 10, status: 'reserved', created: -21, paid: 'full' },
    { c: 'Bhavna Shah', items: [['polki']], start: 27, days: 4, status: 'reserved', created: -4, paid: 'advance' },
    // Upcoming.
    { c: 'Gauri Kulkarni', items: [['champagne']], start: 9, days: 2, status: 'reserved', created: -2, paid: 'full' },
    { c: 'Pallavi Hegde', items: [['maroon']], start: 12, days: 3, status: 'reserved', created: -1, paid: 'advance' },
    { c: 'Sana Mirza', items: [['kanjeevaram']], start: 5, days: 2, status: 'reserved', created: 0, paid: 'full' },
    { c: 'Tara D’Souza', items: [['ruby']], start: 10, days: 3, status: 'reserved', created: -4, paid: 'advance' },
    { c: 'Mansi Joshi', items: [['jhumkas', 2], ['tikka']], start: 3, days: 2, status: 'reserved', created: -3, paid: 'full' },
    { c: 'Avantika Sen', items: [['midnight']], start: 7, days: 2, status: 'reserved', created: -5, paid: 'advance' },
    { c: 'Rhea Fernandes', items: [['blush']], start: 18, days: 3, status: 'reserved', created: -9, paid: 'advance' },
    { c: 'Deepika Venkatesh', items: [['ivory']], start: 21, days: 3, status: 'reserved', created: -12, paid: 'none' },
    // In cleaning.
    { c: 'Jasmine Kaur', items: [['dupatta']], start: -4, days: 3, status: 'returned', created: -12, paid: 'full', returned: -1 },
    { c: 'Swati Mishra', items: [['veil']], start: -3, days: 2, status: 'returned', created: -10, paid: 'full', returned: -2 },
    // Cancelled.
    { c: 'Neelam Thakur', items: [['maroon']], start: 20, days: 2, status: 'cancelled', created: -7, paid: 'none' },
    { c: 'Komal Arora', items: [['champagne']], start: -10, days: 2, status: 'cancelled', created: -30, paid: 'advance' },
    // History (completed), for the revenue chart and customer history.
    { c: 'Ankita Verma', items: [['ruby']], start: -45, days: 3, status: 'completed', created: -70, paid: 'advance' },
    { c: 'Ishita Banerjee', items: [['ivory']], start: -40, days: 4, status: 'completed', created: -60, paid: 'full' },
    { c: 'Pooja Iyer', items: [['maroon'], ['jhumkas', 2]], start: -35, days: 3, status: 'completed', created: -50, paid: 'advance' },
    { c: 'Sneha Kapoor', items: [['kanjeevaram']], start: -30, days: 2, status: 'completed', created: -41, paid: 'full' },
    { c: 'Harleen Gill', items: [['champagne']], start: -28, days: 2, status: 'completed', created: -44, paid: 'full' },
    { c: 'Zoya Sheikh', items: [['midnight']], start: -25, days: 3, status: 'completed', created: -33, paid: 'full' },
    { c: 'Riya Malhotra', items: [['blush']], start: -22, days: 3, status: 'completed', created: -40, paid: 'advance', returned: -19 },
    { c: 'Tanvi Deshmukh', items: [['polki']], start: -20, days: 4, status: 'completed', created: -35, paid: 'full' },
    { c: 'Meghna Nair', items: [['kundan', 2]], start: -18, days: 3, status: 'completed', created: -26, paid: 'full', returned: -15 },
    { c: 'Kritika Bose', items: [['ruby']], start: -16, days: 3, status: 'completed', created: -30, paid: 'advance' },
    { c: 'Nandini Pillai', items: [['ivory']], start: -14, days: 3, status: 'completed', created: -24, paid: 'full' },
    { c: 'Shruti Agarwal', items: [['maroon']], start: -12, days: 2, status: 'completed', created: -19, paid: 'full' },
    { c: 'Fatima Ansari', items: [['kanjeevaram']], start: -55, days: 2, status: 'completed', created: -62, paid: 'full' },
    { c: 'Ritu Chawla', items: [['champagne']], start: -50, days: 2, status: 'completed', created: -58, paid: 'advance' },
    { c: 'Anushka Patil', items: [['ivory']], start: -70, days: 3, status: 'completed', created: -84, paid: 'full' },
    { c: 'Bhavna Shah', items: [['maroon']], start: -65, days: 3, status: 'completed', created: -80, paid: 'advance' },
    { c: 'Gauri Kulkarni', items: [['blush']], start: -80, days: 2, status: 'completed', created: -88, paid: 'full' },
    { c: 'Pallavi Hegde', items: [['midnight']], start: -60, days: 2, status: 'completed', created: -66, paid: 'full' },
    { c: 'Lavanya Subramaniam', items: [['emerald']], start: -48, days: 3, status: 'completed', created: -64, paid: 'full', returned: -45 },
  ];

  interface Draft {
    createdAt: string;
    order: Omit<SeedOrder, 'id' | 'number' | 'kind'>;
    booking?: Omit<SeedBooking, 'id' | 'orderId' | 'bookingNumber'>;
    returns?: Omit<SeedReturn, 'bookingId' | 'processedById'>[];
    returnById?: string;
    pays: Omit<SeedPayment, 'id' | 'orderId' | 'bookingId' | 'takenById' | 'method'>[];
  }
  const drafts: Draft[] = [];
  const bufferDays = settings.rental.defaultBufferDays;

  for (const s of specs) {
    const startDate = addDays(today, s.start);
    const endDate = addDays(startDate, s.days - 1);
    const returnOffset = s.returned ?? (s.status === 'returned' || s.status === 'completed' ? s.start + s.days - 1 : undefined);
    const lines: SeedLine[] = s.items.map(([key, qty = 1]) => {
      const p = products[key];
      const unitPrice = p.rentalPrice!;
      const lineTotal = (p.rentalPriceUnit === 'per_day' ? unitPrice * s.days : unitPrice) * qty;
      const blockedUntil = returnOffset !== undefined ? addDays(today, returnOffset + bufferDays) : addDays(endDate, bufferDays);
      return {
        productId: p.id, name: p.name, qty, unitPrice, depositAmount: (p.depositAmount ?? 0) * qty, bufferDays,
        startDate, endDate, blockedFrom: startDate, blockedUntil, lineTotal, priceUnit: p.rentalPriceUnit, rentalDays: s.days,
        ...(returnOffset !== undefined ? { returnedAt: at(returnOffset, 17, 30), outcome: 'ok' as const, condition: 'good' as const } : {}),
      };
    });
    const rentalTotal = lines.reduce((n, l) => n + l.lineTotal, 0);
    const deposit = lines.reduce((n, l) => n + l.depositAmount, 0);
    const createdAt = at(s.created, 11 + Math.floor(rand() * 7), Math.floor(rand() * 60));
    const advance = s.paid === 'full' ? rentalTotal : s.paid === 'advance' ? Math.round((rentalTotal * 0.3) / 10000) * 10000 : 0;
    const pays: Draft['pays'] = [];
    if (advance > 0) pays.push({ kind: 'rental', direction: 'in', amount: advance, at: createdAt });
    const pickedUp = s.status === 'picked_up' || s.status === 'returned' || s.status === 'completed';
    const pickedUpAt = pickedUp ? at(s.start, 11, 15 + Math.floor(rand() * 40)) : undefined;
    if (pickedUp) {
      if (advance < rentalTotal && !s.balanceAtPickup) pays.push({ kind: 'rental', direction: 'in', amount: rentalTotal - advance, at: pickedUpAt! });
      if (deposit > 0) pays.push({ kind: 'deposit', direction: 'in', amount: deposit, at: pickedUpAt! });
    }
    const lateDays = returnOffset !== undefined ? Math.max(0, returnOffset - (s.start + s.days - 1)) : 0;
    const returns: Draft['returns'] = [];
    if (returnOffset !== undefined) {
      // Late fees are per returned line (D-147).
      if (lateDays > 0) pays.push({ kind: 'late_fee', direction: 'in', amount: settings.rental.lateFee.value * lateDays * lines.length, at: at(returnOffset, 17, 40) });
      if (deposit > 0) pays.push({ kind: 'deposit_refund', direction: 'out', amount: deposit, at: at(returnOffset, 17, 45) });
      lines.forEach((l, lineIndex) =>
        returns.push({ lineIndex, returnedAt: l.returnedAt!, returnDate: addDays(today, returnOffset), condition: 'good', photos: [], lateDays, lateFee: settings.rental.lateFee.value * lateDays, damageCharge: 0, depositRefunded: l.depositAmount })
      );
    }
    if (s.status === 'cancelled' && advance > 0) pays.push({ kind: 'refund', direction: 'out', amount: advance, at: at(Math.min(s.created + 6, 0), 13, 10) });
    const staff = pick(tellers);
    const lastBlocked = lines.reduce((m, l) => (l.blockedUntil > m ? l.blockedUntil : m), lines[0]!.blockedUntil);
    const paidIn = pays.filter((p) => p.kind === 'rental').reduce((n, p) => n + p.amount, 0);
    drafts.push({
      createdAt,
      order: {
        status: s.status === 'cancelled' ? 'void' : paidIn >= rentalTotal ? 'paid' : paidIn > 0 ? 'partially_paid' : 'open',
        customerId: C(s.c), saleLines: [], bookingIds: [], createdById: pick(tellers), createdAt,
      },
      booking: {
        customerId: C(s.c), status: s.status, lines, createdAt, pickedUpAt, returnedAt: lines[0]!.returnedAt, extensions: [],
        ...(pickedUpAt ? { pickup: { at: pickedUpAt, byId: staff, idChecked: true, photos: [], ...(s.balanceAtPickup ? { overrideReason: 'Regular customer; paying the balance on return.' } : {}) } } : {}),
        ...(s.status === 'completed' ? { completedAt: at(diffDays(today, lastBlocked), 10, 5) } : {}),
        ...(s.status === 'cancelled' ? { cancellation: { at: at(Math.min(s.created + 6, 0), 13, 5), byId: staff, reason: (s.paid === 'none' ? 'customer_request' : 'no_show') as CancelReason, ...(s.paid === 'none' ? { note: 'Wedding postponed to next year.' } : {}) } } : {}),
        ...(s.c === 'Aditi Rao' && s.status === 'picked_up' ? { notes: 'Called twice about the return; said she’d come Friday.' } : {}),
      },
      returns,
      returnById: staff,
      pays,
    });
  }

  /* Walk-in sales over the last 90 days (jewellery and accessories most days, a bridal piece now and then). */
  const small: PKey[] = ['jhumkas', 'tikka', 'kaleera', 'nath', 'haathphool', 'chooda', 'gajra', 'potli', 'juttis', 'dupatta', 'passa'];
  const big: PKey[] = ['banarasi', 'kanjeevaram', 'maroon', 'champagne', 'ivory'];
  for (let offset = -89; offset <= 0; offset++) {
    const weekday = new Date(`${addDays(today, offset)}T00:00:00Z`).getUTCDay();
    const busy = weekday === 0 || weekday === 6 ? 2 : 0; // weekends are busier
    const count = offset === 0 ? 2 : Math.floor(rand() * (3 + busy));
    for (let i = 0; i < count; i++) {
      const key = rand() < 0.07 ? pick(big) : pick(small);
      const p = products[key];
      const qty = p.tracking === 'quantity' && rand() < 0.3 ? 2 : 1;
      const lines = [{ productId: p.id, name: p.name, qty, unitPrice: p.salePrice!, discount: 0, tax: 0 }];
      if (rand() < 0.35) {
        const extra = products[pick(small)];
        if (extra.id !== p.id) lines.push({ productId: extra.id, name: extra.name, qty: 1, unitPrice: extra.salePrice!, discount: 0, tax: 0 });
      }
      const createdAt = at(offset, 11 + Math.floor(rand() * 9), Math.floor(rand() * 60));
      const total = lines.reduce((n, l) => n + l.unitPrice * l.qty, 0);
      drafts.push({
        createdAt,
        order: { status: 'paid', customerId: rand() < 0.6 ? pick(customers).id : undefined, saleLines: lines, bookingIds: [], createdById: pick(tellers), createdAt },
        pays: [{ kind: 'sale', direction: 'in', amount: total, at: createdAt }],
      });
    }
  }

  /*
   * Numbers in creation order, a counter per year and series (D-18, D-193): sales TBV-2026-000001,
   * bookings BK-2026-000001. Receipts (RCP-…) come after, in the order the money came in.
   */
  drafts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const invoices = new Map<string, number>();
  const counters: SeedDb['counters'] = { id: 10_000, booking: {}, receipt: {} };
  const yearOf = (iso: string) => toStoreDay(new Date(iso), STORE_TZ).slice(0, 4);
  let orderN = 0;
  let bookingN = 0;
  for (const d of drafts) {
    const year = yearOf(d.createdAt);
    orderN += 1;
    if (d.booking) {
      bookingN += 1;
      const seq = (counters.booking[year] ?? 0) + 1;
      counters.booking[year] = seq;
      const bookingNumber = docNumber(settings.invoice, 'booking', year, seq);
      const order: SeedOrder = { ...d.order, id: oid(K.order, orderN), kind: 'rental', number: bookingNumber };
      const booking: SeedBooking = { ...d.booking, id: oid(K.booking, bookingN), orderId: order.id, bookingNumber };
      order.bookingIds = [booking.id];
      bookings.push(booking);
      orders.push(order);
      for (const r of d.returns ?? []) returns.push({ ...r, bookingId: booking.id, processedById: d.returnById! });
      for (const p of d.pays) pay({ ...p, orderId: order.id, bookingId: booking.id, takenById: order.createdById });
    } else {
      const seq = (invoices.get(year) ?? 0) + 1;
      invoices.set(year, seq);
      const order: SeedOrder = { ...d.order, id: oid(K.order, orderN), kind: 'sale', number: docNumber(settings.invoice, 'invoice', year, seq) };
      orders.push(order);
      for (const p of d.pays) pay({ ...p, orderId: order.id, takenById: order.createdById });
    }
  }
  const year = today.slice(0, 4);
  settings.invoice.nextNumber = (invoices.get(year) ?? 0) + 1;
  settings.invoiceMinNextNumber = settings.invoice.nextNumber;

  if (process.env.NODE_ENV !== 'production') {
    const problems = findDoubleBookings(Object.values(products), bookings);
    if (problems.length) console.warn('[seed] fixture double-bookings:', problems);
  }

  const allProducts = Object.values(products);
  if (bulk) {
    const extra = bulkProducts(rand, categories, allProducts);
    allProducts.push(...extra);
    bulkBookings(rand, extra, customers, tellers, today, at, { orders, bookings, payments, settings, counters });
  }
  const receipts = seedReceipts(payments, settings, counters, yearOf);
  seedClosers(orders, users, at(-64, 19, 0));

  return {
    today,
    settings,
    users,
    categories,
    products: allProducts,
    customers,
    orders,
    bookings,
    payments,
    receipts,
    returns,
    audit: seedAudit(bookings, returns, orders),
    counters,
    kioskExitPin: '2468',
  };
}

/** A tiny generated document image for the seeded ID proof. */
const SAMPLE_ID_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="300" viewBox="0 0 480 300"><rect width="480" height="300" rx="16" fill="white" stroke="black" stroke-width="4"/><rect x="28" y="60" width="120" height="150" fill="black" opacity="0.12"/><text x="176" y="96" font-family="sans-serif" font-size="22" fill="black">SAMPLE ID</text><text x="176" y="134" font-family="sans-serif" font-size="16" fill="black">Aditi Rao</text><text x="176" y="164" font-family="sans-serif" font-size="14" fill="black">XXXX XXXX 4821</text><text x="28" y="262" font-family="sans-serif" font-size="12" fill="black">Sample document (seed data)</text></svg>'
)}`;

/** History for the seed bookings (schema-gaps G5): created, picked up, returned, cleaned, cancelled. */
function seedAudit(bookings: SeedBooking[], returns: SeedReturn[], orders: SeedOrder[]): SeedAudit[] {
  const out: SeedAudit[] = [];
  for (const b of bookings) {
    const order = orders.find((o) => o.id === b.orderId)!;
    out.push({ at: b.createdAt, actorId: order.createdById, action: 'booking.create', entity: 'booking', entityId: b.id, after: { status: 'reserved' } });
    if (b.pickup) out.push({ at: b.pickup.at, actorId: b.pickup.byId, action: 'booking.pickup', entity: 'booking', entityId: b.id, before: { status: 'reserved' }, after: { status: 'picked_up' }, reason: b.pickup.overrideReason });
    const back = returns.filter((r) => r.bookingId === b.id);
    if (back.length) out.push({ at: back[0]!.returnedAt, actorId: back[0]!.processedById, action: 'booking.return', entity: 'booking', entityId: b.id, before: { status: 'picked_up' }, after: { status: 'returned', lines: back.map((r) => r.lineIndex) } });
    if (b.completedAt) out.push({ at: b.completedAt, actorId: back[0]?.processedById ?? order.createdById, action: 'booking.complete', entity: 'booking', entityId: b.id, before: { status: 'returned' }, after: { status: 'completed' } });
    if (b.cancellation) out.push({ at: b.cancellation.at, actorId: b.cancellation.byId, action: 'booking.cancel', entity: 'booking', entityId: b.id, before: { status: 'reserved' }, after: { status: 'cancelled' }, reason: b.cancellation.note ?? b.cancellation.reason });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/*
 * ?scenario=bulk: several hundred bookings over the bulk products, so availability (check:availability)
 * and the lists are checked at scale. Back to back per product with the buffer respected, so the overlap rule still holds.
 */
function bulkBookings(
  rand: () => number,
  products: ProductDTO[],
  customers: SeedCustomer[],
  tellers: string[],
  today: IsoDay,
  at: (offset: number, hour: number, minute?: number) => string,
  db: { orders: SeedOrder[]; bookings: SeedBooking[]; payments: SeedPayment[]; settings: StoreSettings; counters: SeedDb['counters'] }
) {
  const buffer = db.settings.rental.defaultBufferDays;
  const year = today.slice(0, 4);
  let n = 0;
  const rentable = products.filter((p) => p.rentable && p.status === 'active').slice(0, 260);
  for (const p of rentable) {
    let start = -20 + Math.floor(rand() * 10);
    while (start < 60) {
      const days = 1 + Math.floor(rand() * 5);
      const end = start + days - 1;
      const status: BookingStatus = end + buffer < 0 ? 'completed' : start > 0 ? 'reserved' : end >= 0 ? 'picked_up' : 'returned';
      n += 1;
      const orderId = oid(K.order, 50_000 + n);
      const bookingId = oid(K.booking, 50_000 + n);
      const customer = customers[Math.floor(rand() * 32)]!;
      const qty = 1;
      const startDate = addDays(today, start);
      const endDate = addDays(today, end);
      const lineTotal = (p.rentalPrice ?? 0) * qty;
      const createdAt = at(Math.min(start, 0) - 10, 12, Math.floor(rand() * 60));
      const createdById = tellers[Math.floor(rand() * tellers.length)]!;
      const seq = (db.counters.booking[year] ?? 0) + 1;
      db.counters.booking[year] = seq;
      const bookingNumber = docNumber(db.settings.invoice, 'booking', year, seq);
      db.orders.push({ id: orderId, kind: 'rental', number: bookingNumber, status: 'paid', customerId: customer.id, saleLines: [], bookingIds: [bookingId], createdById, createdAt });
      db.bookings.push({
        id: bookingId, bookingNumber, orderId, customerId: customer.id, status, createdAt, extensions: [],
        ...(status !== 'reserved' ? { pickedUpAt: at(start, 11, 30), pickup: { at: at(start, 11, 30), byId: createdById, idChecked: true, photos: [] } } : {}),
        ...(status === 'completed' ? { completedAt: at(end + buffer, 10, 0) } : {}),
        lines: [{
          productId: p.id, name: p.name, qty, unitPrice: p.rentalPrice ?? 0, depositAmount: p.depositAmount ?? 0, bufferDays: buffer, startDate, endDate,
          blockedFrom: startDate, blockedUntil: addDays(endDate, buffer), lineTotal, priceUnit: p.rentalPriceUnit, rentalDays: days,
          ...(status === 'returned' || status === 'completed' ? { returnedAt: at(end, 17, 0), outcome: 'ok' as const, condition: 'good' as const } : {}),
        }],
      });
      db.payments.push({ id: oid(K.payment, 50_000 + n), orderId, bookingId, kind: 'rental', direction: 'in', amount: lineTotal, method: 'UPI', takenById: createdById, at: createdAt });
      start = end + buffer + 1 + Math.floor(rand() * 6);
    }
  }
}

/**
 * D-207: who closed each seed order, by index so the seeded random sequence is untouched. A skewed
 * rotation gives the Staff report a clear leader; 3 in 20 are not assigned, and the deactivated
 * Divya closed some of the orders from before she left.
 */
function seedClosers(orders: SeedOrder[], users: SeedUser[], leftAt: string) {
  const [meera, , priya, farhan, lakshmi, divya, , , simran, neha] = users.map((u) => u.id);
  const rotation = [priya, lakshmi, farhan, priya, meera, undefined, lakshmi, priya, simran, farhan, priya, lakshmi, undefined, neha, farhan, priya, meera, lakshmi, simran, undefined];
  orders.forEach((o, i) => {
    const closer = o.createdAt < leftAt && i % 6 === 0 ? divya : rotation[i % rotation.length];
    if (closer) o.salesStaffId = closer;
  });
}

/**
 * D-192: a receipt for each moment money came in on a booking (one per booking and timestamp),
 * numbered in the order the money arrived. Refunds and deposit offsets get none.
 */
function seedReceipts(payments: SeedPayment[], settings: StoreSettings, counters: SeedDb['counters'], yearOf: (iso: string) => string): SeedReceipt[] {
  const events = new Map<string, SeedPayment[]>();
  for (const p of payments) {
    if (!p.bookingId || p.direction !== 'in') continue;
    const k = `${p.at}|${p.bookingId}`;
    events.set(k, [...(events.get(k) ?? []), p]);
  }
  const out: SeedReceipt[] = [];
  let n = 0;
  for (const [, ps] of [...events].sort(([a], [b]) => a.localeCompare(b))) {
    const first = ps[0]!;
    const year = yearOf(first.at);
    const seq = (counters.receipt[year] ?? 0) + 1;
    counters.receipt[year] = seq;
    n += 1;
    const id = oid(K.receipt, n);
    out.push({ id, number: docNumber(settings.invoice, 'receipt', year, seq), bookingId: first.bookingId!, orderId: first.orderId, at: first.at, takenById: first.takenById });
    for (const p of ps) p.receiptId = id;
  }
  return out;
}

export const rentalDays = (b: { startDate: IsoDay; endDate: IsoDay }) => diffDays(b.startDate, b.endDate) + 1;

/* ?scenario=bulk filler: plausible names, prices and stock across every category, reusing seed photos. */
function bulkProducts(rand: () => number, categories: SeedCategory[], seed: ProductDTO[], count = 1200): ProductDTO[] {
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
  const shades = ['Ruby', 'Ivory', 'Emerald', 'Blush', 'Maroon', 'Mustard', 'Champagne', 'Midnight', 'Peach', 'Teal', 'Wine', 'Gold', 'Rose', 'Sage'];
  const work = ['Zardozi', 'Chikankari', 'Gota Patti', 'Mirror-work', 'Sequin', 'Resham', 'Kundan', 'Polki', 'Temple', 'Pearl'];
  const kinds: Record<string, string[]> = {
    Lehengas: ['Lehenga'], Sarees: ['Saree'], Gowns: ['Gown'], Jewellery: ['Necklace Set', 'Earrings', 'Choker', 'Bangles'],
    Headpieces: ['Maang Tikka', 'Matha Patti', 'Passa'], 'Veils & dupattas': ['Dupatta', 'Veil'], Accessories: ['Potli', 'Juttis', 'Clutch'], Menswear: ['Sherwani', 'Safa'],
  };
  const sizes = ['XS', 'S', 'M', 'L', 'XL'];
  const out: ProductDTO[] = [];
  for (let i = 1; i <= count; i++) {
    const category = pick(categories);
    const clothing = ['Lehengas', 'Gowns', 'Menswear'].includes(category.name);
    const qty = clothing || category.name === 'Sarees' ? 1 : 1 + Math.floor(rand() * 8);
    const rentable = rand() < 0.7;
    const sellable = !rentable || rand() < 0.5;
    const base = clothing ? 15000 + Math.floor(rand() * 40) * 1000 : 500 + Math.floor(rand() * 40) * 100;
    const shade = pick(shades);
    const status = rand() < 0.04 ? 'archived' : rand() < 0.02 ? 'out_of_service' : 'active';
    const photoFrom = seed.find((p) => p.category === category.id && p.images.length > 0);
    out.push({
      id: oid(K.product, 5000 + i),
      name: `${shade} ${pick(work)} ${pick(kinds[category.name]!)}`,
      sku: `${SKU_PREFIX[category.name]}-${String(1000 + i)}`,
      category: category.id,
      barcode: `TBV9${String(i).padStart(6, '0')}`,
      tracking: qty > 1 ? 'quantity' : 'unique',
      stockQty: qty,
      usableQty: status === 'active' ? qty : 0,
      status,
      sellable,
      rentable,
      ...(sellable ? { salePrice: rupees(base * 4) } : {}),
      ...(rentable ? { rentalPrice: rupees(base), depositAmount: rupees(Math.round(base / 2)) } : {}),
      rentalPriceUnit: 'per_rental',
      ...(clothing ? { size: pick(sizes) } : {}),
      colour: shade,
      images: photoFrom && rand() < 0.8 ? [{ ...photoFrom.images[0]! }] : [],
      showOnKiosk: status === 'active',
      version: 1,
    });
  }
  return out;
}
