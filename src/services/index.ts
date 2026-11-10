/*
 * The typed API client (D-29, D-70). Screens import `api` from '@/services' and never
 * call fetch directly. Each resource picks its mock or live implementation from
 * NEXT_PUBLIC_API_MODE; the signatures follow docs/01-analysis/api-contract.md.
 */
import { availability } from './availability';
import { bookings } from './bookings';
import { categories } from './categories';
import { customers } from './customers';
import { dashboard } from './dashboard';
import { kiosk } from './kiosk';
import { orders } from './orders';
import { products } from './products';
import { reports } from './reports';
import { settings } from './settings';
import { users } from './users';
import { wishlists } from './wishlists';

export const api = { availability, bookings, categories, customers, dashboard, kiosk, orders, products, reports, settings, users, wishlists };

export * from './types';
export { ApiError, errorMessage, isApiError, type ApiErrorCode } from './errors';
export { API_MODE } from './config';
