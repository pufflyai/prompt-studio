import { nativeHash } from "./binding";
import { type NativeEvidenceKind, type NativeEvidenceRef, NativeEvidenceUnavailable } from "./evidence-types";

const kinds = new Set<NativeEvidenceKind>([
  "basis",
  "graph",
  "raw-frame",
  "completed-save",
  "condition-witness",
  "transition-snapshot",
]);
const headerFor = (ref: NativeEvidenceRef) =>
  Buffer.from(
    JSON.stringify({
      format: 1,
      scope: ref.scope,
      kind: ref.kind,
      payloadSha256: ref.payloadSha256,
      payloadByteLength: ref.payloadByteLength,
    }),
  );

export const assertEvidenceRef = (ref: NativeEvidenceRef) => {
  if (
    ref.format !== 1 ||
    !kinds.has(ref.kind) ||
    !/^[a-f0-9]{64}$/.test(ref.scope) ||
    !/^[a-f0-9]{64}$/.test(ref.sha256) ||
    !/^[a-f0-9]{64}$/.test(ref.payloadSha256) ||
    !Number.isSafeInteger(ref.byteLength) ||
    !Number.isSafeInteger(ref.payloadByteLength) ||
    ref.payloadByteLength < 0 ||
    ref.byteLength !== ref.payloadByteLength + headerFor(ref).length + 4
  )
    throw new NativeEvidenceUnavailable(new Error("Invalid native evidence reference"));
};

export const encodeEvidence = (scope: string, kind: NativeEvidenceKind, payload: Uint8Array) => {
  const ref: NativeEvidenceRef = {
    format: 1,
    scope,
    kind,
    sha256: "0".repeat(64),
    byteLength: 0,
    payloadSha256: nativeHash(payload),
    payloadByteLength: payload.length,
  };
  const header = headerFor(ref);
  const encoded = Buffer.allocUnsafe(4 + header.length + payload.length);
  encoded.writeUInt32BE(header.length);
  header.copy(encoded, 4);
  encoded.set(payload, 4 + header.length);
  ref.sha256 = nativeHash(encoded);
  ref.byteLength = encoded.length;
  assertEvidenceRef(ref);
  return { ref: Object.freeze(ref), encoded };
};

export const decodeEvidence = (ref: NativeEvidenceRef, encoded: Uint8Array) => {
  assertEvidenceRef(ref);
  const header = headerFor(ref);
  if (
    encoded.length !== ref.byteLength ||
    nativeHash(encoded) !== ref.sha256 ||
    new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength).getUint32(0) !== header.length ||
    !Buffer.from(encoded.subarray(4, 4 + header.length)).equals(header)
  )
    throw new NativeEvidenceUnavailable(new Error("Native evidence identity/checksum mismatch"));
  const payload = encoded.subarray(4 + header.length);
  if (nativeHash(payload) !== ref.payloadSha256)
    throw new NativeEvidenceUnavailable(new Error("Native evidence payload checksum mismatch"));
  return payload;
};
