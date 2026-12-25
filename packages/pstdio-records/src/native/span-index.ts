import { nativeGraphStructStride, yieldNativeGraph } from "./graph-yield";
import { type NativeSpan, nativeSpanOrigin, sameNativeIdentity } from "./span-types";

/** Indexes actual structured intervals; deleted/omitted clock magnitude never allocates entries. */
export class NativeSpanIndex {
  private readonly clients = new Map<number, readonly NativeSpan[]>();
  private readonly live = new Map<NativeSpan, readonly { start: number; end: number; units: string }[]>();
  constructor(
    readonly spans: readonly NativeSpan[],
    private readonly cuts: ReadonlyMap<number, readonly number[]>,
  ) {
    const groups = new Map<number, NativeSpan[]>();
    for (const span of spans) {
      let group = groups.get(span.client);
      if (!group) {
        group = [];
        groups.set(span.client, group);
      }
      group.push(span);
      if (span.units) {
        let clock = span.start;
        this.live.set(
          span,
          span.units.map((units) => {
            const part = { start: clock, end: clock + units.length, units };
            clock = part.end;
            return part;
          }),
        );
      }
    }
    for (const [client, group] of groups) this.clients.set(client, Object.freeze(group));
  }

  hasClient(client: number) {
    return this.clients.has(client);
  }

  private offset(spans: readonly { end: number }[], clock: number) {
    let low = 0;
    let high = spans.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (spans[middle]!.end <= clock) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  find(client: number, clock: number) {
    const spans = this.clients.get(client);
    if (!spans) return undefined;
    const span = spans[this.offset(spans, clock)];
    return span && span.start <= clock ? span : undefined;
  }

  *range(client: number, start: number, end: number) {
    const spans = this.clients.get(client);
    if (!spans) return false;
    let clock = start;
    let offset = this.offset(spans, clock);
    while (clock < end) {
      const span = spans[offset++];
      if (!span || span.start > clock) return false;
      const stop = Math.min(end, span.end);
      yield { span, start: clock, end: stop };
      clock = stop;
    }
    return true;
  }

  walk(client: number, start: number, end: number, accept: (span: NativeSpan, start: number, end: number) => boolean) {
    const range = this.range(client, start, end);
    for (let step = range.next(); ; step = range.next()) {
      if (step.done) return step.value;
      if (!accept(step.value.span, step.value.start, step.value.end)) return false;
    }
  }

  contains(client: number, start: number, end: number, deleted = false) {
    return this.walk(client, start, end, (span) => !deleted || span.deleted);
  }

  /** Raw frame verification must retain Item cuts even when digest spans coalesce them. */
  itemCuts(client: number, start: number, end: number) {
    const cuts = this.cuts.get(client) ?? [];
    let low = 0;
    let high = cuts.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (cuts[middle]! <= start) low = middle + 1;
      else high = middle;
    }
    const result: number[] = [];
    for (let offset = low; offset < cuts.length && cuts[offset]! < end; offset++) result.push(cuts[offset]!);
    return result;
  }

  /** Compare real live UTF16 only after maintained Yjs has performed the official cuts. */
  liveMatches(span: NativeSpan, start: number, end: number, expected: string, offset: number) {
    if (span.deleted) return true;
    const parts = this.live.get(span)!;
    for (let i = this.offset(parts, start); i < parts.length; i++) {
      const part = parts[i]!;
      if (part.start >= end) break;
      const left = Math.max(start, part.start);
      const right = Math.min(end, part.end);
      if (
        part.units.slice(left - part.start, right - part.start) !==
        expected.slice(offset + left - start, offset + right - start)
      )
        return false;
    }
    return true;
  }
}

function* structureChecks(have: NativeSpanIndex, required: NativeSpanIndex) {
  for (const span of required.spans) {
    const range = have.range(span.client, span.start, span.end);
    for (let step = range.next(); ; step = range.next()) {
      if (step.done) {
        if (!step.value) return false;
        break;
      }
      const { span: found, start } = step.value;
      if (
        !sameNativeIdentity(nativeSpanOrigin(found, start), nativeSpanOrigin(span, start)) ||
        !sameNativeIdentity(found.right, span.right) ||
        (span.deleted && !found.deleted)
      )
        return false;
      yield;
    }
  }
  return true;
}

export const nativeStructureCovers = (have: NativeSpanIndex, required: NativeSpanIndex) => {
  const checks = structureChecks(have, required);
  for (let step = checks.next(); ; step = checks.next()) if (step.done) return step.value;
};

export const nativeStructureCoversAsync = async (
  have: NativeSpanIndex,
  required: NativeSpanIndex,
  signal: AbortSignal,
) => {
  const checks = structureChecks(have, required);
  let count = 0;
  for (let step = checks.next(); ; step = checks.next()) {
    signal.throwIfAborted();
    if (step.done) return step.value;
    if (++count % nativeGraphStructStride === 0) await yieldNativeGraph(signal);
  }
};
