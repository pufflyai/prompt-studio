import { fingerprintSchema } from "pstdio-sync-contracts";
import { rejection, type SyncCaller } from "../storage/accounts";
import type { BlobAddress } from "../storage/blobs";
import type { RelayOwners } from "./owners";

const maximum = 8 * 1024 * 1024;
const sha256 = (bytes: Uint8Array) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const readSingleBody = async (request: Request, length: number, signal: AbortSignal) => {
  const chunks: Uint8Array[] = [];
  let received = 0;
  const reader = request.body?.getReader();
  if (reader) {
    const cancel = () => void reader.cancel(signal.reason).catch(() => {});
    signal.addEventListener("abort", cancel, { once: true });
    try {
      for (;;) {
        signal.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > length || received > maximum) throw rejection(400, "invalid-request");
        chunks.push(value);
      }
    } catch (error) {
      cancel();
      throw error;
    } finally {
      signal.removeEventListener("abort", cancel);
      reader.releaseLock();
    }
  }
  signal.throwIfAborted();
  const bytes = Buffer.concat(chunks);
  if (received !== length) throw rejection(400, "invalid-request");
  return bytes;
};

/** Bound and verify the whole small upload before admitting any stored reference. */
export const putSingleBlob = async (
  owners: RelayOwners,
  address: BlobAddress,
  caller: SyncCaller,
  request: Request,
  signal: AbortSignal,
) => {
  const hash = fingerprintSchema.safeParse(request.headers.get("pstdio-sha256"));
  const lengthHeader = request.headers.get("content-length");
  const length = lengthHeader === null ? Number.NaN : Number(lengthHeader);
  if (!hash.success || !Number.isSafeInteger(length) || length < 0) throw rejection(400, "invalid-request");
  if (length > maximum || length > owners.limits.maxBlobBytes) throw rejection(413, "too-large");
  const bytes = await readSingleBody(request, length, signal);
  if (sha256(bytes) !== hash.data) throw rejection(400, "invalid-request");
  const { blobs } = owners.sync;
  const status = await blobs.begin(address, caller, { sha256: hash.data, byteLength: length }, signal);
  if (status.completed) return;
  for (let offset = 0, number = 1; offset < length; offset += status.partSize, number++) {
    const part = bytes.subarray(offset, offset + status.partSize);
    await blobs.writePart(address, number, {
      sha256: sha256(part),
      byteLength: part.length,
      body: new Blob([part]).stream(),
      signal,
    });
  }
  await blobs.finish(address, signal);
};
