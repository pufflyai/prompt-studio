import { maxBlobReferences } from "pstdio-sync-contracts";
import type { Token } from "stream-json/core/parser.js";
import type { AssetUse, ScopedAssetDescriptor } from "../asset-types";
import { assetUseKey, cipherMediaType, scopedAssetDescriptorSchema } from "../asset-wire";
import { MetadataInteger } from "./integer";

const fields: Record<string, string[]> = {
  "": ["ownerId", "asset", "blobId", "encrypted"],
  asset: ["sha256", "byteLength", "mediaType"],
  encrypted: ["sha256", "byteLength", "mediaType"],
};
type Context = { path: string; keys: Set<string>; key?: string; value: Record<string, unknown> };
/** Schema-specific consumer of maintained JSON tokens, not a JSON lexer. */
export class Metadata {
  count = 0;
  done = false;
  started = false;
  contexts: Context[] = [];
  scalar?: { mode: "key" | "string" | "number"; path: string; value: string; length: number; number?: MetadataInteger };
  values: ScopedAssetDescriptor[] = [];
  seen = new Set<string>();
  blobs = new Set<string>();
  expected: Map<string, AssetUse>;
  maxOwner = 0;
  maxMedia = 0;
  constructor(
    readonly capture: boolean,
    uses: AssetUse[] = [],
  ) {
    this.expected = new Map(uses.map((use) => [assetUseKey(use), use]));
    for (const use of uses) {
      this.maxOwner = Math.max(this.maxOwner, use.ownerId.length);
      this.maxMedia = Math.max(this.maxMedia, use.asset.mediaType.length);
    }
  }
  current() {
    const value = this.contexts.at(-1);
    if (!value) throw new Error("Descriptor object required");
    return value;
  }
  valuePath() {
    const c = this.current();
    if (!c.key) throw new Error("Descriptor field required");
    return c.path ? `${c.path}.${c.key}` : c.key;
  }
  stringLimit(path: string) {
    if (path === "ownerId") return this.capture ? this.maxOwner : undefined;
    if (path === "asset.mediaType") return this.capture ? this.maxMedia : undefined;
    if (path.endsWith("sha256")) return 64;
    if (path === "blobId") return 128;
    if (path === "encrypted.mediaType") return cipherMediaType.length;
    throw new Error("Unexpected descriptor string");
  }
  assign(value: unknown) {
    const c = this.current();
    if (this.capture) c.value[c.key!] = value;
    c.key = undefined;
  }
  private beginObject() {
    let path = "";
    if (!this.contexts.length) {
      if (++this.count > maxBlobReferences || (this.capture && this.count > this.expected.size))
        throw new Error("Descriptor count exceeds exact roots");
    } else {
      path = this.valuePath();
      if (path !== "asset" && path !== "encrypted") throw new Error("Unexpected descriptor object");
    }
    this.contexts.push({ path, keys: new Set(), value: {} });
  }
  private endObject() {
    const c = this.current();
    if (c.key || this.scalar || c.keys.size !== fields[c.path].length) throw new Error("Incomplete descriptor");
    this.contexts.pop();
    if (this.contexts.length) {
      this.assign(c.value);
      return;
    }
    if (!this.capture) return;
    const value = scopedAssetDescriptorSchema.parse(c.value);
    const key = assetUseKey(value);
    if (!this.expected.has(key) || this.seen.has(key) || this.blobs.has(value.blobId))
      throw new Error("Unexpected or duplicate descriptor");
    this.seen.add(key);
    this.blobs.add(value.blobId);
    this.values.push(value);
  }
  private endKey() {
    const s = this.scalar!,
      c = this.current();
    if (!fields[c.path].includes(s.value) || c.keys.has(s.value))
      throw new Error("Unknown or duplicate descriptor field");
    c.keys.add(s.value);
    c.key = s.value;
    this.scalar = undefined;
  }
  private beginString() {
    this.scalar = { mode: "string", path: this.valuePath(), value: "", length: 0 };
    this.stringLimit(this.scalar.path);
  }
  private beginNumber() {
    const path = this.valuePath();
    if (!path.endsWith("byteLength")) throw new Error("Unexpected descriptor number");
    this.scalar = { mode: "number", path, value: "", length: 0, number: new MetadataInteger() };
  }
  private stringChunk(part: string) {
    const s = this.scalar!;
    s.length += part.length;
    if (s.mode === "key") {
      if (!fields[this.current().path].some((field) => field.startsWith(s.value + part)))
        throw new Error("Unknown descriptor field");
      s.value += part;
      return;
    }
    const max = this.stringLimit(s.path);
    if (max !== undefined && s.length > max) throw new Error("Descriptor string does not match required identity");
    if (this.capture || max !== undefined) s.value += part;
  }
  private endString() {
    const s = this.scalar!;
    if (!s.length) throw new Error("Empty descriptor string");
    if (s.path.endsWith("sha256") && !/^[a-f0-9]{64}$/.test(s.value)) throw new Error("Invalid descriptor hash");
    if (s.path === "blobId" && !/^[A-Za-z0-9_-]{16,128}$/.test(s.value)) throw new Error("Invalid descriptor blob ID");
    if (s.path === "encrypted.mediaType" && s.value !== cipherMediaType)
      throw new Error("Unsupported cipher media normal form");
    this.scalar = undefined;
    this.assign(s.value);
  }
  consume(token: Token) {
    if (!this.started) {
      if (token.name !== "startArray") throw new Error("Descriptor array required");
      this.started = true;
      return;
    }
    if (this.done) throw new Error("Trailing descriptor value");
    switch (token.name) {
      case "startObject":
        this.beginObject();
        return;
      case "endObject":
        this.endObject();
        return;
      case "endArray":
        if (this.contexts.length || this.scalar) throw new Error("Unexpected descriptor array");
        this.done = true;
        return;
      case "startKey":
        this.scalar = { mode: "key", path: "", value: "", length: 0 };
        return;
      case "endKey":
        this.endKey();
        return;
      case "startString":
        this.beginString();
        return;
      case "endString":
        this.endString();
        return;
      case "stringChunk":
        this.stringChunk(token.value);
        return;
      case "startNumber":
        this.beginNumber();
        return;
      case "numberChunk":
        this.scalar!.number!.feed(token.value);
        return;
      case "endNumber": {
        const value = this.scalar!.number!.finish();
        this.scalar = undefined;
        this.assign(value);
        return;
      }
      default:
        throw new Error(`Unexpected descriptor token ${token.name}`);
    }
  }
  finish() {
    if (!this.done || this.contexts.length || (this.capture && this.count !== this.expected.size))
      throw new Error("Missing descriptor");
  }
}
