/** Next 16 page props: searchParams is a promise of string | string[] values. */
export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
