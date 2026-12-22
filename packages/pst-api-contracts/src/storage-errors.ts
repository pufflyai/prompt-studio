export class NativeDocumentRoomError extends Error {
  constructor(
    readonly code: "not_found" | "missing_history" | "invalid_frame" | "history_changed",
    message: string,
  ) {
    super(message);
  }
}

/** The selected recovery point, extension or its files are not available. */
export class RecoveryPointError extends Error {}
