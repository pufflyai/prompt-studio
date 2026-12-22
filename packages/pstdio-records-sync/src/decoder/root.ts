import type { Token } from "stream-json/core/parser.js";
import type { Metadata } from "./metadata";
export type FrameKind = "update" | "page";
const rootFields = {
  update: ["device", "counter", "saves", "assets", "blobId"],
  page: ["format", "records", "assets"],
};
export class RootGate {
  depth = 0;
  root = "";
  key?: { value: string; tokens: Token[] };
  seen = new Set<string>();
  pendingAssets = false;
  skipping = false;
  constructor(
    readonly metadata: Metadata,
    readonly emit: (token: Token) => void,
    readonly kind: FrameKind,
  ) {}
  private readKey(token: Token) {
    const n = token.name;
    if (this.root === "startObject" && this.depth === 1 && n === "startKey") {
      this.key = { value: "", tokens: [token] };
      return true;
    }
    if (!this.key) return false;
    if (n === "stringChunk") {
      if (!token.value) return true;
      const candidate = this.key.value + token.value;
      if (!rootFields[this.kind].some((field) => field.startsWith(candidate))) throw new Error("Unknown control field");
      this.key.value = candidate;
      this.key.tokens.push(token);
      return true;
    }
    if (n !== "endKey" || !rootFields[this.kind].includes(this.key.value) || this.seen.has(this.key.value))
      throw new Error("Unknown/duplicate control field");
    this.seen.add(this.key.value);
    this.key.tokens.push(token);
    if (this.key.value === "assets") this.pendingAssets = true;
    else for (const item of this.key.tokens) this.emit(item);
    this.key = undefined;
    return true;
  }
  step(token: Token) {
    const n = token.name;
    if (!this.root) {
      this.root = n;
      if (n !== "startObject" && (n !== "startArray" || this.kind !== "page"))
        throw new Error("Records container required");
    }
    if (this.readKey(token)) return;
    if (this.pendingAssets) {
      if (n !== "startArray") throw new Error("Descriptor array required");
      this.skipping = true;
      this.pendingAssets = false;
    }
    if (this.skipping) this.metadata.consume(token);
    else this.emit(token);
    if (n === "startArray" || n === "startObject") this.depth++;
    if (n === "endArray" || n === "endObject") this.depth--;
    if (this.skipping && this.depth === 1) this.skipping = false;
  }
  finish() {
    if (this.depth || this.key || this.pendingAssets || this.skipping) throw new Error("Incomplete controls");
    if (this.metadata.started) this.metadata.finish();
  }
}
