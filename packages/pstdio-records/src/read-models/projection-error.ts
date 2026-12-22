export class ModelProjectionFailure extends Error {
  constructor(
    readonly item: string,
    cause: unknown,
  ) {
    super("Read-model projection failed", { cause });
  }
}
