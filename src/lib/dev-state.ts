/*
 * Dev-only screen states (?state=…) so every state can be reviewed without a backend.
 * Always undefined in production builds.
 */
export function devState<S extends string>(value: string | string[] | undefined, allowed: readonly S[]): S | undefined {
  if (process.env.NODE_ENV === 'production') return undefined;
  const v = Array.isArray(value) ? value[0] : value;
  return allowed.includes(v as S) ? (v as S) : undefined;
}

/** Client-side variant for components rendered inside layouts (no searchParams prop). */
export function devStateFromLocation<S extends string>(allowed: readonly S[]): S | undefined {
  if (process.env.NODE_ENV === 'production' || typeof window === 'undefined') return undefined;
  return devState(new URLSearchParams(window.location.search).get('state') ?? undefined, allowed);
}

