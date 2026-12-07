/*
 * The typed API client (D-29, D-70). Screens import `api` from '@/services' and never
 * call fetch directly. Every resource calls the route handlers (docs/backend/api-contract.md).
 */
import { account } from './account';
import { availability } from './availability';
import { bookings } from './bookings';
import { categories } from './categories';
import { customers } from './customers';
import { dashboard } from './dashboard';
import { devices } from './devices';
import { emails } from './emails';
import { kiosk } from './kiosk';
import { notifications } from './notifications';
import { orders } from './orders';
import { products } from './products';
import { reports } from './reports';
import { settings } from './settings';
import { users } from './users';
import { wishlists } from './wishlists';

export const api = { account, availability, bookings, categories, customers, dashboard, devices, emails, kiosk, notifications, orders, products, reports, settings, users, wishlists };

export * from './types';
export { ApiError, errorMessage, isApiError, type ApiErrorCode } from './errors';
