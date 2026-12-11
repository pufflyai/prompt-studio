import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { normalizeMountRelativePath } from "pstdio-extensions";
import { z } from "zod";
import { assertOwner } from "../records/identity";
import type { RecordsOwner } from "../records/types";

const text = z.string().min(1);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const addressSchema = z.strictObject({
  owner: z.strictObject({
    projectId: text,
    ownerId: text,
    space: z.discriminatedUnion("type", [
      z.strictObject({ type: z.literal("project") }),
      z.strictObject({ type: z.literal("private"), userId: text }),
    ]),
  }),
  itemId: text,
  textPath: text,
  root: text,
  path: text,
});

export interface RecordProjectionAddress {
  owner: Pick<RecordsOwner, "projectId" | "ownerId" | "space">;
  itemId: string;
  textPath: string;
  root: string;
  path: string;
}

/** These opaque identities come from the owning text authority; this store does not infer a lifetime. */
export interface ProjectionCheckpoint {
  generation: string;
  revision: string;
  contentSha256: string | null;
  state: Uint8Array | null;
}

export class ProjectionRecoveryError extends Error {}

export const projectionDigest = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");

export const normalizeProjectionAddress = (input: RecordProjectionAddress) => {
  assertOwner(input.owner.ownerId);
  const address = addressSchema.parse({
    owner: {
      projectId: input.owner.projectId,
      ownerId: input.owner.ownerId,
      space: input.owner.space ?? { type: "project" },
    },
    itemId: input.itemId,
    textPath: input.textPath,
    root: resolve(input.root),
    path: normalizeMountRelativePath(input.path),
  });
  if (!address.textPath.startsWith("/") || /~(?![01])|\0/.test(address.textPath))
    throw new Error("Invalid declared text path");
  return address;
};

/** app.db item_id identifies a qualified physical copy, never a bare source item ID. */
export const recordProjectionId = (input: RecordProjectionAddress) =>
  projectionDigest(JSON.stringify(normalizeProjectionAddress(input)));

const checkpointSchema = z.strictObject({
  version: z.literal(1),
  address: addressSchema,
  generation: text,
  revision: text,
  contentSha256: hash.nullable(),
  state: z.string().nullable(),
});

export const encodeProjectionCheckpoint = (address: RecordProjectionAddress, input: ProjectionCheckpoint) => {
  const value = checkpointSchema.parse({
    version: 1,
    address: normalizeProjectionAddress(address),
    generation: input.generation,
    revision: input.revision,
    contentSha256: input.contentSha256,
    state: input.state === null ? null : Buffer.from(input.state).toString("base64"),
  });
  const bytes = Buffer.from(JSON.stringify(value));
  return { bytes, sha256: projectionDigest(bytes), value };
};

export const decodeProjectionCheckpoint = (bytes: Uint8Array, sha256: string, input: RecordProjectionAddress) => {
  if (projectionDigest(bytes) !== sha256) throw new ProjectionRecoveryError("Projection checkpoint checksum mismatch");
  const value = checkpointSchema.parse(JSON.parse(Buffer.from(bytes).toString("utf8")));
  const address = normalizeProjectionAddress(input);
  if (JSON.stringify(value.address) !== JSON.stringify(address))
    throw new ProjectionRecoveryError("Projection checkpoint belongs to a different source or physical copy");
  const state = value.state === null ? null : Buffer.from(value.state, "base64");
  if (state !== null && state.toString("base64") !== value.state)
    throw new ProjectionRecoveryError("Invalid projection checkpoint bytes");
  return {
    address,
    sha256,
    generation: value.generation,
    revision: value.revision,
    contentSha256: value.contentSha256,
    state: state === null ? null : new Uint8Array(state),
  };
};

export const checkpointAddress = (bytes: Uint8Array) =>
  normalizeProjectionAddress(checkpointSchema.parse(JSON.parse(Buffer.from(bytes).toString("utf8"))).address);
