import type { ReplyFile } from "./contracts";
import { encodeGatewayFrame, type GatewayAddress, gatewayStream } from "./gateway-protocol";
import { validUploads } from "./slack-upload";

// The private pipe carries at most one pending post. Keep its file data in bounded frames so
// acknowledgements and permission checks can still travel between chunks.
export const writeUploads = async (
  address: GatewayAddress,
  correlationId: string,
  files: ReplyFile[],
  write: (frame: Uint8Array) => Promise<void>,
) => {
  for (const [index, file] of files.entries()) {
    for (let offset = 0; offset < file.data.length; offset += 60000) {
      await write(
        encodeGatewayFrame({
          ...address,
          version: 1,
          kind: "upload",
          correlationId,
          index,
          data: file.data.slice(offset, offset + 60000),
        }),
      );
    }
  }
};
export const gatewayInput = () => {
  const read = gatewayStream();
  let pending: Batch | undefined;
  return function* (data: Uint8Array) {
    for (const frame of read(data)) {
      if (
        !frame ||
        typeof frame !== "object" ||
        !("kind" in frame) ||
        !["upload", "post"].includes(String(frame.kind))
      ) {
        yield frame;
        continue;
      }
      const value = frame as Record<string, unknown>;
      if (value.kind === "upload") {
        pending = addChunk(pending, value);
        continue;
      }
      if (pending || value.names !== undefined) {
        if (
          !pending ||
          pending.id !== value.correlationId ||
          !Array.isArray(value.names) ||
          value.names.length !== pending.parts.length
        )
          throw new Error("Incomplete upload.");
        const parts = pending.parts;
        const files = value.names.map((name, index) => ({ name, data: parts[index] }));

        pending = undefined;
        yield { ...frame, files };
      } else yield frame;
    }
  };
};

type Batch = { id: string; parts: string[]; size: number };
const addChunk = (pending: Batch | undefined, value: Record<string, unknown>) => {
  if (
    typeof value.correlationId !== "string" ||
    typeof value.data !== "string" ||
    typeof value.index !== "number" ||
    !Number.isInteger(value.index) ||
    value.index < 0 ||
    value.index >= 10
  )
    throw new Error("Invalid upload.");
  pending ??= { id: value.correlationId, parts: [], size: 0 };
  pending.size += value.data.length;
  if (pending.id !== value.correlationId || pending.size > 14 * 1024 * 1024)
    throw new Error("Invalid upload size or ID.");
  pending.parts[value.index] = (pending.parts[value.index] ?? "") + value.data;

  return pending;
};
export const readUploads = (files: unknown) => {
  if (files === undefined) return {};
  if (!validUploads(files)) throw new Error("Invalid upload.");
  return { files };
};
