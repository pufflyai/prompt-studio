// TEMPORARY diagnostic instrumentation. Never merge into product code.
export const notesPhase = async <T>(phase: string, action: () => Promise<T>): Promise<T> => {
  if (process.env.PSTDIO_NOTES_PHASE_DIAGNOSTIC !== "1") return action();
  const start = performance.now();
  try {
    return await action();
  } finally {
    console.log(
      "NOTES_BACKEND_PHASE",
      JSON.stringify({ phase, startMonoMs: start, elapsedMs: performance.now() - start }),
    );
  }
};
