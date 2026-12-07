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
import type { RevenueGroup } from '@/lib/reports';
import type { ConsentSource, NotificationStatus, NotificationType, OptOutReason } from '@/lib/notifications/constants';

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
  /** Mobile with country code; required on invite, absent on accounts made before it was asked for. */
  phone?: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt?: string;
  /** D-79: the active invite or reset link's metadata (never the token). Absent = no live link. */
  invite?: { purpose: 'invite' | 'reset'; expiresAt: string };
  /** B2: set while sign-in is locked after too many wrong passwords (an admin can unlock). */
  lockedUntil?: string;
  createdAt: string;
}

/* ---------- account security (B2, /account/security) ---------- */

/** GET /api/me/sessions: one signed-in device. */
export interface DeviceSession {
  id: string;
  /** This browser. */
  current: boolean;
  /** "Chrome on macOS" (raw IPs are never stored, so none is shown). */
  device: string;
  createdAt: string;
  lastSeenAt: string;
}

/** GET /api/users/directory (D-208): active team members, readable by Staff. */
export interface StaffDirectoryEntry {
  id: string;
  name: string;
  role: UserRole;
}

/** D-79: returned once when a link is created or rotated; the server stores only its hash. */
export interface InviteLink {
  url: string;
  expiresAt: string;
  /** Invites only (D-320): sent on WhatsApp, tried and failed, or off (WhatsApp not set up, or no number). */
  whatsapp?: 'sent' | 'failed' | 'off';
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

/** GET /api/products/labels (B3): what a printed label needs. */
export interface ProductLabel {
  id: string;
  sku: string;
  name: string;
  barcode: string;
  sellable: boolean;
  rentable: boolean;
  salePrice?: number;
  rentalPrice?: number;
  rentalPriceUnit: 'per_rental' | 'per_day';
}

/** D-101: GET /api/products/facets, the values the size and colour filters offer. */
export interface ProductFacets {
  sizes: string[];
  colours: string[];
}

/**
 * GET /api/products/[id]/availability. Windows carry `endDate`, `bufferDays` and who booked
 * (additive), so the product availability timeline (AD-04) can split rented days from cleaning days.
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
  /**
   * B4 (D-293): `phone` and `email` are masked ("•••• 3456", "a•••@gmail.com"); the full values
   * come from customers.contact(), which needs customers:read_pii and is audited.
   */
  contactMasked?: boolean;
  /** WhatsApp consent (docs/whatsapp/plan.md §7); absent when never asked. */
  whatsapp?: WhatsAppConsentDTO;
}

export interface WhatsAppConsentDTO {
  optIn: boolean;
  /** unreachable: Meta said the number can't get WhatsApp; staff must confirm it. */
  status: 'ok' | 'unreachable';
  /** The WhatsApp number differs from the phone. */
  separateNumber: boolean;
  last4?: string;
  optInAt?: string;
  optInSource?: ConsentSource;
  optOutAt?: string;
  optOutReason?: OptOutReason;
}

/** GET /api/customers/[id]/contact (B4): the full values. Audited on every call. */
export interface CustomerContact {
  phone?: string;
  email?: string;
  address?: string;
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
  /** Who closed the sale (D-207); absent = not assigned. */
  salesStaff?: { id: string; name: string };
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
  /** The day, or the first day of the week or month (Phase 9, D-203). */
  day: IsoDay;
  /** Last day of a week or month bucket (inside the period). Absent for daily rows. */
  until?: IsoDay;
  sales: number;
  /** Rental charges plus late, damage and extension fees. */
  rentals: number;
}

export interface RevenueTotals {
  sales: number;
  rentals: number;
  total: number;
}

export interface RevenueReport {
  from: IsoDay;
  to: IsoDay;
  /** D-203: how rows are grouped (default day). */
  group?: RevenueGroup;
  rows: RevenueRow[];
  totals: RevenueTotals;
  /** The comparison period, grouped the same way (D-203). */
  comparison?: { from: IsoDay; to: IsoDay; rows: RevenueRow[]; totals: RevenueTotals };
}

/** D-203: one product's rentals and sales in the period. */
export interface ItemReportRow {
  productId: string;
  name: string;
  sku: string;
  categoryId: string;
  categoryName: string;
  status: ProductStatus;
  rentable: boolean;
  sellable: boolean;
  /** Rental lines that start in the period. */
  rentals: number;
  /** Booked value of those lines (their snapshot totals), not cash taken. */
  rentalRevenue: number;
  /** Units × days out with a customer inside the period (start to end; overdue items count to today). */
  rentedDays: number;
  /** Units in stock × days in the period, for rentable products. */
  availableDays: number;
  utilisationBp: number;
  unitsSold: number;
  /** Sale lines in sale orders made in the period, after discount. */
  saleRevenue: number;
  /** rentalRevenue + saleRevenue. */
  revenue: number;
}

export interface CategoryReportRow {
  categoryId: string;
  name: string;
  products: number;
  rentals: number;
  rentalRevenue: number;
  rentedDays: number;
  availableDays: number;
  utilisationBp: number;
  unitsSold: number;
  saleRevenue: number;
}

export interface ItemsTotals {
  rentals: number;
  rentalRevenue: number;
  unitsSold: number;
  saleRevenue: number;
  utilisationBp: number;
}

export interface ItemsReport {
  from: IsoDay;
  to: IsoDay;
  rows: ItemReportRow[];
  categories: CategoryReportRow[];
  totals: ItemsTotals;
  comparison?: { from: IsoDay; to: IsoDay; totals: ItemsTotals };
}

/** D-203: money still owed and deposits still held, as of today (no period). */
export interface BalancesReport {
  asOf: IsoDay;
  balances: BookingSummary[];
  deposits: BookingSummary[];
  totals: { balanceDue: number; withBalance: number; depositHeld: number; withDeposit: number };
}

export interface OverdueRow {
  booking: BookingSummary;
  /** The latest end date among lines still out. */
  dueDate: IsoDay;
  daysLate: number;
  /** Late fee if everything came back today, by the store's rule (an estimate until the return). */
  lateFeeSoFar: number;
}

export interface LateFeeTotals {
  /** Late fees taken in the period, paid in money or from the deposit (D-151). */
  collected: number;
  fromDeposit: number;
  /** Late fees charged on returns processed in the period. */
  charged: number;
  /** Return records (items) back after their end date in the period. */
  lateReturns: number;
}

export interface OverdueReport {
  from: IsoDay;
  to: IsoDay;
  today: IsoDay;
  overdue: OverdueRow[];
  lateFees: LateFeeTotals;
  comparison?: { from: IsoDay; to: IsoDay; lateFees: LateFeeTotals };
}

export interface StaffReportRow {
  userId: string;
  name: string;
  role: 'admin' | 'staff';
  status: 'active' | 'invited' | 'deactivated';
  saleOrders: number;
  rentalOrders: number;
  /** saleOrders + rentalOrders: checkouts this person completed. */
  ordersHandled: number;
  pickups: number;
  /** Items checked back in. */
  returns: number;
  /** Money this person took for sales, rentals and fees, minus refunds they gave (D-78: deposits excluded). */
  takenIn: number;
  /** ordersHandled in the comparison period. */
  previousOrders?: number;
  /* Sales closed (D-207): orders this person was picked as "Closed by" at checkout. */
  closedOrders: number;
  closedSales: number;
  closedRentals: number;
  /** Checkout totals of the orders closed (deposits and later fees excluded). */
  closedValue: number;
  /** closedValue / closedOrders, rounded; 0 with no orders. */
  avgClosedValue: number;
  /** Share of the team's assigned value closed, in basis points. */
  closedShareBp: number;
  /** closedValue in the comparison period. */
  previousClosedValue?: number;
}

export interface StaffReportTotals {
  ordersHandled: number;
  pickups: number;
  returns: number;
  takenIn: number;
  /** Orders with a "Closed by", and their value. */
  closedOrders: number;
  closedValue: number;
  /** Orders checked out without a "Closed by" (D-207), and their value. */
  unassignedOrders: number;
  unassignedValue: number;
}

export interface StaffReport {
  from: IsoDay;
  to: IsoDay;
  rows: StaffReportRow[];
  totals: StaffReportTotals;
  comparison?: { from: IsoDay; to: IsoDay; totals: StaffReportTotals };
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
  /** Customer WhatsApp at the till (docs/whatsapp): on or off, the email fallback, and the country for local numbers. */
  whatsapp: { enabled: boolean; emailFallback: boolean; defaultCountry: string };
}

/** POST /api/orders (D-191): a mixed cart makes both, in one transaction. */
/** One bill of a quote (B5): priced on the server from the products and StoreSettings. */
export interface QuoteTotals {
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  depositDue: number;
  taxRate: { label: string; percentBp: number } | null;
  lines: { lineIndex: number; gross: number; discount: number; tax: number; total: number; deposit: number; rentalDays?: number }[];
}

/** POST /api/orders/quote (B5): what checkout would charge and whether every line is still free. Nothing is held. */
export interface OrderQuote {
  sale?: QuoteTotals;
  rental?: QuoteTotals;
  depositDue: number;
  /** Least that must be paid now: the sale in full plus the minimum rental advance. */
  minPayNow: number;
  /** Per line, with the next free start for a rental that isn't free (D-121). */
  availability: AvailabilityCheckResult;
}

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

/* ---------- kiosk devices (B6, AD-07, K-01) ---------- */

/** GET /api/devices: a kiosk tablet. Codes and tokens are never returned after creation. */
export interface DeviceDTO {
  id: string;
  name: string;
  pairedAt?: string;
  lastSeenAt?: string;
  revokedAt?: string;
  /** A pairing code is out and not used yet. */
  pairingPending: boolean;
  /** When that code stops working (only while pending). */
  pairingExpiresAt?: string;
  createdAt: string;
}

/** POST /api/devices and POST /api/devices/[id]/code: the code is shown once, never again. */
export interface DevicePairingCode {
  device: DeviceDTO;
  pairingCode: string;
  expiresAt: string;
}

/* ---------- customer WhatsApp messages (docs/whatsapp) ---------- */

/** One customer message in the outbox, as staff see it (never the number, only its last four digits). */
export interface NotificationDTO {
  id: string;
  type: NotificationType;
  status: NotificationStatus;
  bookingId?: string;
  bookingNumber?: string;
  orderId?: string;
  customerId?: string;
  customerName?: string;
  templateName?: string;
  language?: string;
  phoneLast4?: string;
  /** The values as sent ({{1}}…), and the same amounts in minor units. */
  params?: { key: string; value: string }[];
  amounts?: Record<string, number>;
  filename?: string;
  attempts: number;
  scheduledFor: string;
  /** Queued: when it may go next (a retry, or the end of quiet hours). */
  nextAttemptAt?: string;
  sentAt?: string;
  deliveredAt?: string;
  readAt?: string;
  failedAt?: string;
  /** Meta's code and our plain-words explanation for staff. */
  error?: { code: string; title?: string; text: string };
  /** Meta says it may bill this one (from the status webhook). */
  billable?: boolean;
  resendOf?: string;
  emailFallback?: { status: 'sent' | 'failed' | 'no_email'; at: string };
  createdBy?: { id: string; name: string };
  createdAt: string;
}

/** A customer's reply on WhatsApp (docs/whatsapp/plan.md §8). */
export interface CustomerReplyDTO {
  id: string;
  at: string;
  type: string;
  text?: string;
  /** It was an opt-out word: the customer was opted out. */
  optOut: boolean;
  seen: boolean;
}

/** GET /api/bookings/[id]/messages: the booking's WhatsApp timeline and replies. */
export interface BookingMessages {
  notifications: NotificationDTO[];
  replies: CustomerReplyDTO[];
}

export interface NotificationListParams {
  page?: number;
  pageSize?: number;
  status?: NotificationStatus | 'skipped' | 'problem';
  type?: NotificationType;
  bookingId?: string;
  orderId?: string;
  customerId?: string;
  from?: IsoDay;
  to?: IsoDay;
}

/** GET /api/notifications/stats: one month's messages by type (cost control, plan §11). */
export interface NotificationStats {
  month: string;
  rows: { type: NotificationType; total: number; delivered: number; read: number; failed: number; skipped: number; billable: number }[];
  totals: { total: number; delivered: number; read: number; failed: number; skipped: number; billable: number };
  /** Failed in the last 7 days (the dashboard panel). */
  recentFailed: number;
}

/** POST /api/notifications/test: what happened to the test message. */
export interface TestMessageResult {
  status: 'sent' | 'failed' | 'skipped_not_allowed' | 'no_phone';
  phoneLast4?: string;
  error?: { code: string; text: string };
}

/** Meta's last word on a template (Settings › WhatsApp). */
export interface WhatsAppTemplateStatusDTO {
  name: string;
  language: string;
  status: string;
  category?: string;
  reason?: string;
  updatedAt: string;
}

export type { ConsentSource, OptOutReason };
