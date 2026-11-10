import { availabilityCheckSchema } from '@/validators/booking';
import type { AvailabilityService } from '../availability';
import { checkCart, type CartCheckLine } from './availability';
import { checkProducts, currentActor, mockDb, parseInput } from './db';
import { clone, simulate } from './scenario';

export const mockAvailability: AvailabilityService = {
  async check(input) {
    await simulate();
    await currentActor();
    const { lines, excludeBookingId } = parseInput(availabilityCheckSchema, input);
    const db = mockDb();
    const result = checkCart(lines as CartCheckLine[], checkProducts(), db.bookings, db.today, { excludeBookingId });
    return clone({ ...result, today: db.today });
  },
};
