export class SessionSubmissionPreconditionError extends Error {
  constructor() {
    super("The saved state changed before session admission.");
  }
}
