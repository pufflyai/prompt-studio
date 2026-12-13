export class ReadModelError extends Error {
  constructor(
    readonly code:
      | "model_input_invalid"
      | "model_shape_unsupported"
      | "model_not_ready"
      | "model_source_changed"
      | "model_read_stale"
      | "model_closed",
    message: string = code,
  ) {
    super(message);
    this.name = "ReadModelError";
  }
}
