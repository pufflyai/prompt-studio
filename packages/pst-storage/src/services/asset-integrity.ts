export class AssetIntegrityError extends Error {
  constructor() {
    super("Asset integrity mismatch");
    this.name = "AssetIntegrityError";
  }
}
