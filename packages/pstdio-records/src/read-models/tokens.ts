import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { ReadModelError } from "./errors";

/** Process-owned opaque descriptions; reopening cannot revive a previous read or binding. */
export class ModelTokens {
  private readonly key = randomBytes(32);

  seal(kind: string, value: unknown) {
    const body = Buffer.from(JSON.stringify({ kind, value })).toString("base64url");
    const signature = createHmac("sha256", this.key).update(body).digest("base64url");
    return `${body}.${signature}`;
  }

  open<T>(kind: string, token: string): T {
    if (typeof token !== "string") throw new ReadModelError("model_input_invalid", "Invalid opaque model token");
    const [body, signature, extra] = token.split(".");
    if (!body || !signature || extra !== undefined)
      throw new ReadModelError("model_input_invalid", "Invalid opaque model token");
    const expected = createHmac("sha256", this.key).update(body).digest();
    const actual = Buffer.from(signature, "base64url");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new ReadModelError("model_read_stale");
    const decoded = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { kind: string; value: T };
    if (decoded.kind !== kind) throw new ReadModelError("model_input_invalid", "Wrong model token kind");
    return decoded.value;
  }
}
