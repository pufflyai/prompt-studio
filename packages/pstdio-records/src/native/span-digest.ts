import { createHash } from "node:crypto";
import { nativeHash } from "./binding";
import { nativeGraphLiveStride, nativeGraphStructStride, yieldNativeGraph } from "./graph-yield";
import { type NativeSpan, nativeNormalization } from "./span-types";

const liveIdentity = (parts: readonly string[]) => {
  const hash = createHash("sha256");
  let length = 0;
  for (const part of parts) {
    length += part.length;
    // UTF8 would replace lone code units and collapse distinct supported observations.
    for (let offset = 0; offset < part.length; offset += nativeGraphLiveStride)
      hash.update(Buffer.from(part.slice(offset, offset + nativeGraphLiveStride), "utf16le"));
  }
  return [length, hash.digest("hex")] as const;
};

const descriptor = (span: NativeSpan, live: readonly [number, string] | null) => [
  span.client,
  span.start,
  span.end,
  span.origin,
  span.right,
  span.deleted,
  live,
];
const digest = (descriptors: ReturnType<typeof descriptor>[]) =>
  nativeHash(JSON.stringify([nativeNormalization, descriptors]));

export const nativeSpanDigest = (spans: readonly NativeSpan[]) =>
  digest(spans.map((span) => descriptor(span, span.units === null ? null : liveIdentity(span.units))));

const liveIdentityAsync = async (parts: readonly string[], signal: AbortSignal) => {
  const hash = createHash("sha256");
  let length = 0;
  for (const part of parts) {
    length += part.length;
    for (let offset = 0; offset < part.length; offset += nativeGraphLiveStride) {
      signal.throwIfAborted();
      hash.update(Buffer.from(part.slice(offset, offset + nativeGraphLiveStride), "utf16le"));
      await yieldNativeGraph(signal);
    }
  }
  return [length, hash.digest("hex")] as const;
};

export const nativeSpanDigestAsync = async (spans: readonly NativeSpan[], signal: AbortSignal) => {
  const descriptors: ReturnType<typeof descriptor>[] = [];
  for (const span of spans) {
    signal.throwIfAborted();
    descriptors.push(descriptor(span, span.units === null ? null : await liveIdentityAsync(span.units, signal)));
    if (descriptors.length % nativeGraphStructStride === 0) await yieldNativeGraph(signal);
  }
  signal.throwIfAborted();
  return digest(descriptors);
};

export const nativeSpanRanges = (spans: readonly NativeSpan[], deleted: boolean) => {
  const ranges: [number, number, number][] = [];
  for (const span of spans) {
    if (deleted && !span.deleted) continue;
    const previous = ranges.at(-1);
    if (previous && previous[0] === span.client && previous[1] + previous[2] === span.start)
      previous[2] += span.end - span.start;
    else ranges.push([span.client, span.start, span.end - span.start]);
  }
  return ranges;
};
