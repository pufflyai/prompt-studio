export class AlwaysEnabledExtensionError extends Error {
  constructor(message = "This extension is required by the host and must stay enabled in every project.") {
    super(message);
    this.name = "AlwaysEnabledExtensionError";
  }
}
