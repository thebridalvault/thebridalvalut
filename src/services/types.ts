/*
 * Response DTOs (api-contract.md §5) for client code. Request shapes are z.infer types
 * from src/validators; nothing here imports src/models. Additions to the contract made
 * in Phase 4a are marked with their decision id.
 */
import type { BookingStatus } from '@/lib/booking-status';
import type { IsoDay } from '@/lib/day';
import type { ProductStatus } from '@/validators/product';
import type { UserRole, UserStatus } from '@/validators/user';

import type { StoreSettings } from '@/validators/settings';
import type { Measurements } from '@/validators/customer';
import type { CancelReason, ReturnCondition } from '@/lib/booking-constants';
import type { IdProofKind } from '@/lib/customer-constants';

export type { StoreSettings };
export type { ProductStatus };

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}

export interface PageQuery {
  page?: number;
  pageSize?: number;
}

/* ---------- users (§3.2) ---------- */

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt?: string;
  /** D-79: the active invite or reset link's metadata (never the token). Absent = no live link. */
  invite?: { purpose: 'invite' | 'reset'; expiresAt: string };
  createdAt: string;
}

/** D-79: returned once when a link is created or rotated; the server stores only its hash. */
export interface InviteLink {
  url: string;
  expiresAt: string;
}

/* ---------- catalogue (§3.4) ---------- */


export interface ProductDTO {
  id: string;
  name: string;
  /** D-99: stock-keeping code, unique, upper-case. Searchable; the barcode can be generated from it. */
  sku: string;
  /** D-80: category id. */
  category: string;
  description?: string;
  barcode: string;
  tracking: 'unique' | 'quantity';
  stockQty: number;
  usableQty: number;
  status: ProductStatus;
  sellable: boolean;
  rentable: boolean;
  salePrice?: number;
  rentalPrice?: number;
  rentalPriceUnit: 'per_rental' | 'per_day';
  depositAmount?: number;
  bufferDays?: number;
  size?: string;
  colour?: string;
  /** D-164: silhouette and style tags. */
  tags?: string[];
  images: { url: string; alt: string }[];
  showOnKiosk: boolean;
  /** D-171: on the kiosk welcome slideshow. */
  featured?: boolean;
  version: number;
  /** Admin only. */
  costPrice?: number;
}

/** D-100: result of POST /api/products/bulk. */
export interface ProductBulkResult {
  updated: number;
  /** Products left unchanged, with why (e.g. already in that state). */
  skipped: { id: string; name: string; reason: string }[];
}

/** D-101: GET /api/products/facets, the values the size and colour filters offer. */
export interface ProductFacets {
  sizes: string[];
  colours: string[];
}

/**
 * GET /api/products/[id]/availability. Windows carry `endDate`, `bufferDays` and who booked
 * (additive, like GET /api/calendar), so a timeline can split rented days from cleaning days.
 * `blockedUntil` is the effective end: an overdue item keeps blocking until today + buffer (D-89).
 */
export interface AvailabilityWindow {
  bookingId: string;
  bookingNumber: string;
  customerName: string;
  status: BookingStatus;
  qty: number;
  startDate: IsoDay;
  endDate: IsoDay;
  blockedFrom: IsoDay;
  blockedUntil: IsoDay;
  bufferDays: number;
}

export interface ProductAvailability {
  from: IsoDay;
  to: IsoDay;
  /** Store-local today the server used. */
  today: IsoDay;
  stockQty: number;
  usableQty: number;
  windows: AvailabilityWindow[];
  /** Free units per day in [from, to]: usableQty − Σ qty of blocking windows covering the day. */
  freeByDay: Record<IsoDay, number>;
}

/** D-80 */
export interface CategoryDTO {
  id: string;
  name: string;
  productCount: number;
}

/* ---------- customers (§3.5) ---------- */

export interface CustomerDTO {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  notes?: string;
  /** Centimetres (D-125). */
  measurements?: Measurements;
  /** D-152: the day the current measurements were taken. */
  measuredOn?: IsoDay;
}

/* ---------- customer profile (Phase 7) ---------- */

/** GET /api/customers rows: the DTO plus what the list shows (additive, D-155). */
export interface CustomerListItem extends CustomerDTO {
  bookingCount: number;
  /** Next reserved booking's start, or the end of one that's out now. */
  nextDate?: IsoDay;
  /** A booking is out with the customer right now. */
  hasItemOut: boolean;
  balanceDue: number;
  depositHeld: number;
  lastVisitAt?: string;
  /** Other customers with the same phone (last 10 digits) or email (D-156). */
  duplicateCount: number;
}

export type CustomerListFilter = 'upcoming' | 'out' | 'balance_due' | 'deposit_held' | 'no_bookings';

export interface MeasurementEntry {
  measuredOn: IsoDay;
  values: Measurements;
  recordedBy: { id: string; name: string };
  recordedAt: string;
}

/** D-153: metadata only. The file is private; open it with a short-lived link from idProofUrl(). */
export interface IdProofDTO {
  id: string;
  kind: IdProofKind;
  fileName: string;
  contentType: string;
  size: number;
  uploadedBy: { id: string; name: string };
  uploadedAt: string;
}

export interface CustomerProfile {
  customer: CustomerDTO;
  createdAt: string;
  /** Newest first, the current entry excluded. */
  measurementHistory: MeasurementEntry[];
  idProofs: IdProofDTO[];
  orders: OrderSummary[];
  bookings: BookingSummary[];
  /** Net money taken: sales, rentals and fees, minus refunds. Deposits excluded (D-78). */
  totalSpend: number;
  depositHeld: number;
  balanceDue: number;
}

/** D-156: a possible duplicate and why it matched. */
export interface DuplicateSuggestion {
  customer: CustomerDTO;
  matchedOn: ('phone' | 'email')[];
  bookingCount: number;
}

/* ---------- orders and payments (§3.6) ---------- */

export type OrderStatus = 'open' | 'paid' | 'partially_paid' | 'void';

/**
 * D-191: a sale and a rental are separate orders, even from one checkout. A sale order is the
 * sale invoice (TBV-…); a rental order holds one booking and is known by its booking number (BK-…).
 */
export type OrderKind = 'sale' | 'rental';

export interface OrderSummary {
  id: string;
  kind: OrderKind;
  /** The invoice number for a sale, the booking number for a rental. */
  number: string;
  customerName?: string;
  total: number;
  balanceDue: number;
  status: OrderStatus;
  createdAt: string;
  /** D-88: lets search results say "2 rentals" without a second call. */
  bookingCount: number;
  /** A rental order's booking, so search can open it directly (D-191). */
  bookingId?: string;
}

export interface OrderDTO {
  id: string;
  kind: OrderKind;
  number: string;
  status: OrderStatus;
  customer?: CustomerDTO;
  saleLines: { productId: string; name: string; qty: number; unitPrice: number; discount: number; tax: number }[];
  bookingIds: string[];
  totals: { subtotal: number; discount: number; tax: number; total: number; depositDue: number };
  paid: number;
  balanceDue: number;
  depositHeld: number;
  createdBy: { id: string; name: string };
  createdAt: string;
}

export type PaymentKind = 'sale' | 'rental' | 'deposit' | 'deposit_refund' | 'refund' | 'late_fee' | 'damage_charge' | 'extension_fee';

export interface PaymentDTO {
  id: string;
  kind: PaymentKind;
  direction: 'in' | 'out';
  amount: number;
  method: string;
  reference?: string;
  takenBy: { id: string; name: string };
  at: string;
  /** D-192: the rental receipt this payment is on (money in on a booking). */
  receiptNumber?: string;
}

/**
 * D-192: a rental's bill. One per payment event that takes money in on a booking (checkout,
 * pickup, return, extension, a later payment); numbered RCP-2026-000045 from its own counter.
 */
export interface ReceiptDTO {
  id: string;
  number: string;
  bookingId: string;
  bookingNumber: string;
  at: string;
  takenBy: { id: string; name: string };
  payments: PaymentDTO[];
  /** Σ payments on this receipt. */
  total: number;
}

/* ---------- bookings (§3.7) ---------- */

export interface BookingSummary {
  id: string;
  /** D-193: BK-2026-000067, from its own counter. Not a bill. */
  bookingNumber: string;
  customerName: string;
  status: BookingStatus;
  startDate: IsoDay;
  endDate: IsoDay;
  itemCount: number;
  overdueDays?: number;
  /* D-88 additions, so dashboard and list rows need no second call. */
  orderId: string;
  customerId: string;
  customerPhone?: string;
  /** First line's product name; the UI adds "+ N more". */
  firstItemName: string;
  balanceDue: number;
  depositHeld: number;
  createdAt: string;
}

export interface BookingLineDTO {
  productId: string;
  name: string;
  qty: number;
  unitPrice: number;
  depositAmount: number;
  bufferDays: number;
  startDate: IsoDay;
  endDate: IsoDay;
  blockedFrom: IsoDay;
  blockedUntil: IsoDay;
  returnedAt?: string;
  outcome?: 'ok' | 'damaged' | 'lost';
  /** D-154: how unitPrice was quoted and the days booked, for extension fees. */
  priceUnit: 'per_rental' | 'per_day';
  rentalDays: number;
  /** The line's rental charge (unit price × qty, × days when per day). */
  lineTotal: number;
  /** Set once this line is back (ReturnRecord.condition). */
  condition?: ReturnCondition;
}

export interface BookingExtension {
  fromEnd: IsoDay;
  toEnd: IsoDay;
  at: string;
  fee: number;
  by: { id: string; name: string };
}

export interface PickupRecord {
  at: string;
  by: { id: string; name: string };
  idChecked: boolean;
  idNote?: string;
  photos: string[];
  note?: string;
  /** Admin handed over with a balance due. */
  overrideReason?: string;
}

export interface CancellationRecord {
  at: string;
  by: { id: string; name: string };
  reason: CancelReason;
  note?: string;
}

export interface BookingDTO {
  id: string;
  orderId: string;
  bookingNumber: string;
  customer: CustomerDTO;
  status: BookingStatus;
  lines: BookingLineDTO[];
  extensions: BookingExtension[];
  rentalTotal: number;
  /* Phase 7: everything charged on top of the rental, so balanceDue = charges − paid. */
  extensionFees: number;
  lateFees: number;
  damageCharges: number;
  /** Rental, extension and fee payments in, minus refunds out. */
  paid: number;
  depositDue: number;
  depositHeld: number;
  depositRefunded: number;
  balanceDue: number;
  createdAt: string;
  pickedUpAt?: string;
  /** Staff notes (D-148). */
  notes?: string;
  pickup?: PickupRecord;
  cancellation?: CancellationRecord;
  completedAt?: string;
}

/** GET /api/bookings/[id] and the action endpoints' detail. */
export interface ReturnRecordDTO {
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
  processedBy: { id: string; name: string };
}

/** A later booking a late or damaged return now collides with (E3, E5). */
export interface BookingCollision {
  productId: string;
  productName: string;
  booking: BookingSummary;
  /** First day the units run short. */
  day: IsoDay;
}

export interface BookingDetailResponse {
  booking: BookingDTO;
  payments: PaymentDTO[];
  /** D-192: every receipt on the booking, oldest first. */
  receipts: ReceiptDTO[];
  /** Action responses: the receipt this action issued, when it took money in. */
  receipt?: ReceiptDTO;
  returns: ReturnRecordDTO[];
  /** The booking's history, oldest first. */
  audit: AuditDTO[];
  /** Later bookings this one blocks because its items are late or out of service (additive). */
  collisions: BookingCollision[];
}

/** D-157: tab counts for GET /api/bookings/counts (same filters as the list, without status). */
export type BookingCounts = Record<'all' | 'reserved' | 'picked_up' | 'returned' | 'completed' | 'cancelled', number>;

/** POST /api/bookings/[id]/return with dryRun, and the saved result. */
export interface ReturnQuote {
  returnDate: IsoDay;
  lines: { lineIndex: number; lateDays: number; billableDays: number; lateFee: number; damageCharge: number }[];
  /** D-196: rent and extension fees still unpaid, settled before the fees. */
  rentDue: number;
  lateFees: number;
  damageCharges: number;
  depositHeld: number;
  refundable: number;
  suggestedRefund: number;
  owed: number;
  finalReturn: boolean;
}

export interface ReturnResult extends BookingDetailResponse {
  quote: ReturnQuote;
  /** Later bookings that now collide (E3): the return is saved anyway. */
  nextBookingConflicts: BookingCollision[];
}

/** POST /api/bookings/[id]/extend (dryRun or saved). */
export interface ExtendQuote {
  newEndDate: IsoDay;
  extraDays: number;
  fee: number;
  perLine: { lineIndex: number; fee: number; blockedUntil: IsoDay }[];
}

/** GET /api/calendar (§3.7): products and their blocking windows (effective, D-89). */
export interface CalendarWindow {
  productId: string;
  bookingId: string;
  bookingNumber: string;
  customerName: string;
  status: BookingStatus;
  qty: number;
  blockedFrom: IsoDay;
  endDate: IsoDay;
  blockedUntil: IsoDay;
  bufferDays: number;
  /** Still out after its end date: blockedUntil runs to today + buffer. */
  overdue: boolean;
}

export interface CalendarDTO {
  from: IsoDay;
  to: IsoDay;
  today: IsoDay;
  products: { id: string; name: string; sku: string; stockQty: number; usableQty: number; status: ProductStatus }[];
  windows: CalendarWindow[];
}

export interface AuditDTO {
  at: string;
  actor: { type: 'user' | 'device' | 'system'; id: string; name: string };
  action: string;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

/* ---------- dashboard (§3.9, D-77) ---------- */

export interface DashboardKpis {
  /** Net revenue taken today (D-78). Omitted for Staff (OQ-18). */
  revenueToday?: number;
  depositsHeld?: number;
  activeRentals: number;
  itemsOut: number;
  pickupsToday: number;
  dueBackToday: number;
  returnedToday: number;
  overdueReturns: number;
  itemsInCleaning: number;
  newBookingsThisWeek: number;
  newBookingsLastWeek: number;
}

export interface ScheduleItem {
  kind: 'pickup' | 'return';
  /** Already picked up or returned. */
  done: boolean;
  booking: BookingSummary;
}

export type DashboardAlert =
  | { id: string; kind: 'return_collision'; booking: BookingSummary; next: BookingSummary; productName: string }
  | { id: string; kind: 'overdue'; booking: BookingSummary }
  | { id: string; kind: 'balance_due'; booking: BookingSummary }
  | { id: string; kind: 'no_availability'; product: Pick<ProductDTO, 'id' | 'name' | 'barcode' | 'stockQty'>; freeFrom?: IsoDay };

export interface DashboardDTO {
  /** Server time of the snapshot. */
  asOf: string;
  /** Store-local today (D-27). */
  today: IsoDay;
  tomorrow: IsoDay;
  kpis: DashboardKpis;
  schedule: { today: ScheduleItem[]; tomorrow: ScheduleItem[] };
  alerts: DashboardAlert[];
}

/* ---------- reports (§3.9, D-78) ---------- */

export interface RevenueRow {
  day: IsoDay;
  sales: number;
  /** Rental charges plus late, damage and extension fees. */
  rentals: number;
}

export interface RevenueReport {
  from: IsoDay;
  to: IsoDay;
  rows: RevenueRow[];
  totals: { sales: number; rentals: number; total: number };
}

/* ---------- public settings (§3.9) ---------- */

export interface PublicSettings {
  storeName: string;
  currency: string;
  currencyMinorDigits: number;
  timezone: string;
  /** D-83 */
  locale: string;
  termsVersion: number;
}

/* ---------- POS: availability check, checkout, wishlists (Phase 5) ---------- */

/** What holds the units a cart line wants (POST /api/availability/check, BOOKING_CONFLICT details). */
export interface AvailabilityConflict {
  kind: 'booking' | 'cart';
  bookingId?: string;
  /** Another line of the same cart that already holds the units (D-121). */
  cartLineIndex?: number;
  status?: BookingStatus;
  blockedFrom: IsoDay;
  /** Null for a sale line in the cart: sold units are gone for good. */
  blockedUntil: IsoDay | null;
  /** End of the rented days; after it come the cleaning days. */
  endDate?: IsoDay;
  qty: number;
}

export type AvailabilityLineStatus = 'available' | 'last_one' | 'unavailable' | 'product_unavailable';

export interface AvailabilityLineResult {
  lineIndex: number;
  type: 'sale' | 'rental';
  /* Echo of the request line, so a screen can tell an old answer from a new one. */
  productId: string;
  requestedQty: number;
  startDate?: IsoDay;
  endDate?: IsoDay;
  availableQty: number;
  usableQty: number;
  status: AvailabilityLineStatus;
  reason?: 'not_found' | 'inactive' | 'not_rentable' | 'not_sellable';
  /** The window this line would block: [startDate, endDate + bufferDays]. */
  blockedFrom?: IsoDay;
  blockedUntil?: IsoDay;
  bufferDays?: number;
  conflicts: AvailabilityConflict[];
  /** Earliest start on or after the requested one with the same length free (D-121). */
  nextAvailableStart?: IsoDay;
}

export interface AvailabilityCheckResult {
  ok: boolean;
  /** Store-local today the server used. */
  today: IsoDay;
  lines: AvailabilityLineResult[];
}

/**
 * GET /api/settings/pos (D-127): what the register needs, readable by Staff. Money in minor
 * units, percentages in basis points except staffMaxDiscountPercent (whole percent, OQ-15).
 */
export interface PosSettings {
  version: number;
  storeName: string;
  address: string;
  phone: string;
  email: string;
  taxId?: string;
  timezone: string;
  locale: string;
  currency: string;
  currencyMinorDigits: number;
  tax: StoreSettings['tax'];
  paymentMethods: string[];
  rental: Pick<StoreSettings['rental'], 'defaultBufferDays' | 'depositRule' | 'minAdvanceBp' | 'requireFullPaymentAtPickup' | 'lateFee' | 'earlyPickupDays'>;
  staffMaxDiscountPercent: number;
  invoicePrefix: string;
  terms: StoreSettings['terms'];
}

/** POST /api/orders (D-191): a mixed cart makes both, in one transaction. */
export interface CheckoutResult {
  sale?: { order: OrderDTO; invoiceNumber: string; payments: PaymentDTO[] };
  rental?: { order: OrderDTO; booking: BookingDTO; bookingNumber: string; payments: PaymentDTO[]; receipt?: ReceiptDTO };
}

/** The earliest open list that also asked for this piece (first come, first served, D-188). */
export interface WishlistEarlier {
  code: string;
  customerName: string;
  createdAt: string;
}

export interface WishlistItem {
  product: ProductDTO;
  /** Active and in stock for its mode; date availability is checked once dates are set (D-25). */
  available: boolean;
  reason?: string;
  /** D-185: what the customer chose on the kiosk. */
  mode: 'rent' | 'sale';
  /** D-167: what the customer wrote about this item on the kiosk. */
  note?: string;
  /** D-188: an earlier open list wants this piece too (a warning; checkout still decides). */
  wantedEarlierBy?: WishlistEarlier;
}

export interface WishlistDTO {
  code: string;
  /** D-184: required on the kiosk. Staff side only, never echoed to the kiosk. */
  customerName: string;
  phone: string;
  eventDate?: IsoDay;
  /** Server time the list arrived: the queue order (D-188). */
  createdAt: string;
  expiresAt: string;
  status: 'open' | 'claimed' | 'dismissed' | 'expired';
}

/** GET /api/wishlists?status=open (D-186): one row of the POS queue, in send order. */
export interface WishlistQueueEntry {
  code: string;
  /** 1 = next to serve. */
  position: number;
  customerName: string;
  phone: string;
  createdAt: string;
  expiresAt: string;
  eventDate?: IsoDay;
  itemCount: number;
  /** Up to three product photos, for recognising the list at a glance. */
  thumbs: KioskImage[];
  /** Other open lists from the same number (last 10 digits). */
  sameNumberCount: number;
  /** Pieces an earlier open list also wants (D-188). */
  contested: { productId: string; productName: string; earlier: WishlistEarlier }[];
}

/* ---------- kiosk (Phase 8, D-165 to D-170) ---------- */

/** A product photo with its blurred placeholder (D-168): a tiny data URI made when the photo is uploaded. */
export interface KioskImage {
  url: string;
  alt: string;
  placeholder?: string;
}

/**
 * Public product fields only (api-contract §5 KioskProductDTO): no SKU, stock, cost, deposit
 * or bookings. Prices are absent when the store hides them on the kiosk (OQ-11, D-169).
 */
export interface KioskProductDTO {
  id: string;
  name: string;
  category: string;
  categoryName: string;
  description?: string;
  images: KioskImage[];
  size?: string;
  colour?: string;
  tags: string[];
  sellable: boolean;
  rentable: boolean;
  salePrice?: number;
  rentalPrice?: number;
  rentalPriceUnit: 'per_rental' | 'per_day';
}

/** GET /api/kiosk/facets: the filter options, from kiosk-visible products only. */
export interface KioskFacets {
  categories: { id: string; name: string; count: number }[];
  colours: string[];
  sizes: string[];
  tags: string[];
  /** Lowest and highest price across both modes; absent when prices are hidden. */
  price?: { min: number; max: number };
}

/** GET /api/kiosk/settings: what the kiosk needs to run (public, device scope). */
export interface KioskSettings {
  storeName: string;
  locale: string;
  timezone: string;
  currency: string;
  currencyMinorDigits: number;
  showPrices: boolean;
  /** Seconds without a touch before the "Still browsing?" warning. */
  idleSeconds: number;
  wishlistTtlHours: number;
}

/**
 * GET /api/kiosk/products/[id]/availability (D-166). Deliberately coarse: whether one unit is
 * free on every day the rental would block, never the bookings or other dates.
 */
export interface KioskAvailability {
  from: IsoDay;
  to: IsoDay;
  status: 'free' | 'booked' | 'not_rentable';
}

/** POST /api/kiosk/wishlists */
export interface WishlistCreated {
  code: string;
  /** `TBV-WL:<code>` (D-134); the POS scan field opens the loader with it. */
  qrPayload: string;
  expiresAt: string;
}
