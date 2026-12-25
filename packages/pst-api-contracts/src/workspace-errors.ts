export const workspaceNameMaxLength = 120;
export class WorkspaceNameValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceNameValidationError";
  }
}
export class WorkspaceNameConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceNameConflictError";
  }
}
export class WorkspaceNotRenameableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WorkspaceNotRenameableError";
  }
}
