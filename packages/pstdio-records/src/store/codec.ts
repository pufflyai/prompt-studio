/**
 * Compact encodings for the per-record sync metadata that SQL never queries: per-path
 * stamps and collaborative text states. Stored as compressed binary instead of JSON text,
 * they take about a fifth of the space (stamps repeat the same few positions and devices;
 * Yjs states are mostly the text itself, which base64 inflated by a third).

 */
import type { Stamp } from "../core/types";
import type { StagedEntry } from "./types";

const enc = new TextEncoder();
const dec = new TextDecoder();
// First byte says how the rest is stored: 0 = as is, 1 = deflated. Level 1 deflate measured
// as fast as storing raw at 20k items and 7-28% smaller, so values are kept raw only when
// deflate would not make them smaller.
const deflate = (b: Uint8Array) => {
  const d = Bun.deflateSync(b as Uint8Array<ArrayBuffer>, { level: 1 });
  const z = d.length < b.length ? d : null;
  const out = new Uint8Array((z ?? b).length + 1);
  out[0] = z ? 1 : 0;
  out.set(z ?? b, 1);
  return out;
};
const inflate = (b: Uint8Array) =>
  b[0] === 1 ? Bun.inflateSync(b.subarray(1) as Uint8Array<ArrayBuffer>) : b.subarray(1);

/** Stamps grouped by stamp, so each position/device pair is written once. */
export function encodeStamps(stamps: Record<string, Stamp>) {
  const groups = new Map<string, string[]>();
  for (const p in stamps) {
    const [pos, dev] = stamps[p];
    const k = `${pos}\u0000${dev}`;
    let g = groups.get(k);
    if (!g) {
      g = [];
      groups.set(k, g);
    }
    g.push(p);
  }
  const out: [number, string, string[]][] = [];
  for (const [k, paths] of groups) {
    const i = k.indexOf("\u0000");
    out.push([Number(k.slice(0, i)), k.slice(i + 1), paths]);
  }
  return deflate(enc.encode(JSON.stringify(out)));
}

export function decodeStamps(raw: unknown) {
  if (typeof raw === "string") return JSON.parse(raw);
  const groups = JSON.parse(dec.decode(inflate(raw as Uint8Array))) as [number, string, string[]][];
  const stamps: Record<string, Stamp> = {};
  for (const [pos, dev, paths] of groups) for (const p of paths) stamps[p] = [pos, dev];
  return stamps;
}

/** Text states as [path length][path][state length][state bytes]..., then compressed. */
export function encodeTexts(texts: Record<string, string> | undefined) {
  if (!texts) return null;
  const keys = Object.keys(texts);
  if (!keys.length) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  for (const k of keys) {
    const path = enc.encode(k);
    const state = Buffer.from(texts[k], "base64");
    const head = new Uint8Array(8);
    const view = new DataView(head.buffer);
    view.setUint32(0, path.length);
    view.setUint32(4, state.length);
    parts.push(head, path, state);
    size += 8 + path.length + state.length;
  }
  const buf = new Uint8Array(size);
  let o = 0;
  for (const p of parts) {
    buf.set(p, o);
    o += p.length;
  }
  return deflate(buf);
}

export function decodeTexts(raw: unknown) {
  if (raw === null || raw === undefined) return {};
  if (typeof raw === "string") return JSON.parse(raw);
  const buf = inflate(raw as Uint8Array);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: Record<string, string> = {};
  for (let o = 0; o < buf.length; ) {
    const pl = view.getUint32(o);
    const sl = view.getUint32(o + 4);
    o += 8;
    const path = dec.decode(buf.subarray(o, o + pl));
    o += pl;
    out[path] = Buffer.from(buf.subarray(o, o + sl)).toString("base64");
    o += sl;
  }
  return out;
}

/** Decode the existing staged encodings without changing their row identity. */
export const decodeStagedEntry = (row: Omit<StagedEntry, "expected"> & { expected: string }) => {
  const data = JSON.parse(row.expected);
  return {
    ...row,
    ...(Array.isArray(data)
      ? { expected: data as string[] }
      : (data as Pick<StagedEntry, "expected" | "assets" | "internal">)),
  };
};
