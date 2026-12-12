/** Exact nonnegative safe-integer metadata values, with constant storage.
 * JSON lexing belongs to stream-json. This only interprets its number chunks. */
const safeDigits = String(Number.MAX_SAFE_INTEGER).length;
export class MetadataInteger {
  negative = false;
  fraction = false;
  exponent = false;
  exponentNegative = false;
  exponentValue = 0;
  exponentCap = 0;
  fractionalDigits = 0;
  core = "";
  trailingZeros = 0;
  private digit(char: string) {
    if (this.exponent) {
      this.exponentValue = Math.min(this.exponentCap, this.exponentValue * 10 + Number(char));
      return;
    }
    if (this.fraction) this.fractionalDigits++;
    if (char === "0") {
      if (this.core) this.trailingZeros++;
      return;
    }
    if (this.core.length + this.trailingZeros + 1 > safeDigits)
      throw new Error("Metadata number is not an exact safe integer");
    this.core += "0".repeat(this.trailingZeros) + char;
    this.trailingZeros = 0;
  }
  feed(chunk: string) {
    for (const char of chunk) {
      switch (char) {
        case "e":
        case "E":
          this.exponent = true;
          this.exponentCap = this.fractionalDigits + this.trailingZeros + safeDigits + 1;
          break;
        case "-":
          if (this.exponent) this.exponentNegative = true;
          else this.negative = true;
          break;
        case "+":
          break; // The maintained lexer permits this only after an exponent marker.
        case ".":
          this.fraction = true;
          break;
        default:
          this.digit(char);
      }
    }
  }
  finish() {
    if (!this.core) return this.negative ? -0 : 0;
    if (this.negative) throw new Error("Negative metadata length");
    const power =
      (this.exponentNegative ? -this.exponentValue : this.exponentValue) - this.fractionalDigits + this.trailingZeros;
    if (power < 0 || this.core.length + power > safeDigits)
      throw new Error("Metadata number is not an exact safe integer");
    const value = Number(this.core + "0".repeat(power));
    if (!Number.isSafeInteger(value)) throw new Error("Metadata number is not an exact safe integer");
    return value;
  }
}
