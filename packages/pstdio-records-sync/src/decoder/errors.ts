/** Authenticated gzip/JSON/shape failure, distinct from cancellation and local I/O. */
export class InvalidRecordsPayloadError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : "Invalid records payload", { cause });
    this.name = "InvalidRecordsPayloadError";
  }
}

/** Use only around pure parsing/validation, never provider, stream or store operations. */
export const validatePayload = <T>(read: () => T) => {
  try {
    return read();
  } catch (error) {
    if (error instanceof InvalidRecordsPayloadError) throw error;
    throw new InvalidRecordsPayloadError(error);
  }
};
