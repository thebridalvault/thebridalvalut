/**
 * A service whose implementation is a separate chunk loaded on the first call (D-92).
 * Keeps the mock fixtures (and zod, which the mocks validate with) out of every page's
 * bundle in mock mode, and out of the app entirely in live mode.
 */
export function lazyService<T extends object>(load: () => Promise<T>): T {
  let impl: Promise<T> | null = null;
  return new Proxy({} as T, {
    get: (_target, method) =>
      (...args: unknown[]) =>
        (impl ??= load()).then((m) => (m[method as keyof T] as (...a: unknown[]) => unknown)(...args)),
  });
}
