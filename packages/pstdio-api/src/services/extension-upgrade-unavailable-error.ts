export class ExtensionUpgradeUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExtensionUpgradeUnavailableError";
  }
}

export class ExtensionAlreadyUpToDateError extends ExtensionUpgradeUnavailableError {
  constructor() {
    super("This extension is already up to date.");
  }
}
