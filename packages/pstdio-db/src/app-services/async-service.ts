// App callers share an asynchronous service boundary, while each SQLite transaction stays synchronous.
export const asyncService = <T extends Record<string, (...args: never[]) => unknown>>(methods: T) =>
  Object.fromEntries(
    Object.entries(methods).map(([key, method]) => [key, async (...args: never[]) => method(...args)]),
  ) as unknown as { [K in keyof T]: (...args: Parameters<T[K]>) => Promise<Awaited<ReturnType<T[K]>>> };
