import * as Y from "yjs";
import { encodeNativeState, nativeStateBytes, normalizeNativeGraph, withNativeDocument } from "./graph";
import { normalizeNativeGraphAsync } from "./graph-work";
import { nativeGraphStructStride, yieldNativeGraph } from "./graph-yield";
import { nativeStructureCoversAsync } from "./span-index";

/** One preparation owns these temporary facts; file scope/checksum verification precedes every ref lookup. */
export class NativeGraphViews {
  private readonly views = new Map<string, ReturnType<typeof normalizeNativeGraph>>();
  private readonly coverage = new Map<string, Map<string, boolean>>();
  private work = 0;
  constructor(private readonly signal: AbortSignal) {}

  private async checkpoint() {
    this.signal.throwIfAborted();
    if (++this.work % nativeGraphStructStride === 0) await yieldNativeGraph(this.signal);
  }

  normalize(state: string) {
    this.signal.throwIfAborted();
    let view = this.views.get(state);
    if (!view) {
      view = normalizeNativeGraph(state);
      this.views.set(state, view);
    }
    return view;
  }

  async normalizeAsync(state: string) {
    await this.checkpoint();
    let view = this.views.get(state);
    if (!view) {
      view = await normalizeNativeGraphAsync(state, this.signal);
      this.views.set(state, view);
    }
    return view;
  }

  async covers(have: string, required: string) {
    await this.checkpoint();
    const cached = this.coverage.get(have)?.get(required);
    if (cached !== undefined) return cached;
    const h = await this.normalizeAsync(have);
    const r = await this.normalizeAsync(required);
    if (h.seed !== r.seed && (r.seed || r.index.spans.length)) return false;
    let covered = await nativeStructureCoversAsync(h.index, r.index, this.signal);
    if (covered) {
      // The maintained required-first replay owns the content decision, including official UTF16 cuts.
      const replay = withNativeDocument(required, (document) => {
        Y.applyUpdate(document, nativeStateBytes(have));
        return encodeNativeState(document);
      });
      await yieldNativeGraph(this.signal);
      covered = (await this.normalizeAsync(replay)).digest === h.digest;
    }
    let pairs = this.coverage.get(have);
    if (!pairs) {
      pairs = new Map();
      this.coverage.set(have, pairs);
    }
    pairs.set(required, covered);
    return covered;
  }

  clear() {
    this.views.clear();
    this.coverage.clear();
  }
}
