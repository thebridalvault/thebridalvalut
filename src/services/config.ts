/** D-29: NEXT_PUBLIC_API_MODE=mock|live (default mock). Shared by every service. */
export const API_MODE: 'mock' | 'live' = process.env.NEXT_PUBLIC_API_MODE === 'live' ? 'live' : 'mock';
