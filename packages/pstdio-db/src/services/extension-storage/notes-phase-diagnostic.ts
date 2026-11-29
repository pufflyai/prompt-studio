// TEMPORARY storage diagnostic. Never merge into product code.
export const notesStoragePhase = async <T>(phase: string, action: () => Promise<T>): Promise<T> => {
  if (process.env.PSTDIO_NOTES_PHASE_DIAGNOSTIC !== "1") return action();
  const start = performance.now();
  try {
    return await action();
  } finally {
    console.log(
      "NOTES_STORAGE_PHASE",
      JSON.stringify({ phase, startMonoMs: start, elapsedMs: performance.now() - start }),
    );
  }
};
export const notesStorageState = (phase: string, state: Record<string, boolean>) => {
  if (process.env.PSTDIO_NOTES_PHASE_DIAGNOSTIC === "1")
    console.log("NOTES_STORAGE_STATE", JSON.stringify({ phase, atMonoMs: performance.now(), ...state }));
};
