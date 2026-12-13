export const nativeNormalization = "t-spans-v2" as const;
export type NativeNormalization = typeof nativeNormalization;
export class NativeGraphError extends Error {}
export type NativeClockId = readonly [number, number] | null;

/** Transient only. Literal live strings never belong in the SQL evidence metadata. */
export interface NativeSpan {
  readonly client: number;
  readonly start: number;
  readonly end: number;
  readonly origin: NativeClockId;
  readonly right: NativeClockId;
  readonly deleted: boolean;
  readonly units: readonly string[] | null;
}

export const nativeId = (id: { client: number; clock: number } | null): NativeClockId =>
  id ? Object.freeze([id.client, id.clock] as const) : null;
export const sameNativeIdentity = (left: NativeClockId, right: NativeClockId) =>
  left === right || (left !== null && right !== null && left[0] === right[0] && left[1] === right[1]);
export const assertNativeId = (id: NativeClockId) => {
  if (id && !id.every((value) => Number.isSafeInteger(value) && value >= 0))
    throw new NativeGraphError("Invalid native causal identity");
};
export const nativeRangeEnd = (client: number, start: number, length: number) => {
  const end = start + length;
  if (
    !Number.isSafeInteger(client) ||
    client < 0 ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(length) ||
    length <= 0 ||
    !Number.isSafeInteger(end) ||
    end <= start
  )
    throw new NativeGraphError("Invalid native causal range");
  return end;
};
export const nativeSpanOrigin = (span: NativeSpan, clock: number): NativeClockId =>
  clock === span.start ? span.origin : [span.client, clock - 1];
