export const cleanupTimeoutMs = 15_000;

export const bounded = async <T>(work: Promise<T>, ms: number) => {
  const timeout = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => timeout.resolve(undefined), ms);
  try {
    return await Promise.race([work, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
};
