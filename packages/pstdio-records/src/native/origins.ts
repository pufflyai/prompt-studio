import type { StoreReadView } from "../store/store";
import { nativeHash } from "./binding";
import { type NativeOverlay, nativeRows } from "./metadata";
import type { NativeBasis, NativeContext, NativeOrigin, NativeRequirement } from "./metadata-types";

export interface NativeOriginIdentity {
  version: 1;
  lineage: string;
  source: string;
  family: string;
  producer: string;
  requirement: string;
  body: string;
  graph: string;
  baseline: string;
  baselineMac: string;
  view: string;
  viewMac: string;
  ordinal: number;
}
const prefix = (lineage: string) => `exposure-v1:${lineage}:`;
export const nativeOriginIdentity = (row: NativeOrigin) => {
  const start = row.id.indexOf(":", "exposure-v1:".length) + 1;
  if (!row.id.startsWith("exposure-v1:") || !start) return undefined;
  try {
    const value = JSON.parse(
      Buffer.from(row.id.slice(start), "base64url").toString("utf8"),
    ) as Partial<NativeOriginIdentity>;
    const strings = [
      "lineage",
      "source",
      "family",
      "producer",
      "requirement",
      "body",
      "graph",
      "baseline",
      "baselineMac",
      "view",
      "viewMac",
    ] as const;
    if (
      value.version !== 1 ||
      !strings.every((key) => typeof value[key] === "string") ||
      !Number.isSafeInteger(value.ordinal) ||
      value.ordinal! < 0 ||
      !row.id.startsWith(prefix(value.lineage!))
    )
      return undefined;
    return value as NativeOriginIdentity;
  } catch {
    return undefined;
  }
};
export const nativeOriginBelongs = (row: NativeOrigin, lineage: string) =>
  row.id.startsWith(prefix(lineage)) || row.id.startsWith(`exposure:${lineage}:`);

/** Lookup remains the real producer. The internal ID confines provenance to its receiving lineage. */
export const nativeOrigins = (read: StoreReadView, itemId: string, lineageId: string) => {
  const rows = new Map<string, NativeOrigin>();
  for (const requirement of nativeRows(read, "native-requirement", itemId))
    for (const row of nativeRows(read, "native-origin", requirement.producer))
      if (nativeOriginBelongs(row, lineageId)) rows.set(row.id, row);
  return [...rows.values()];
};

export const catalogueNativeOrigins = (
  overlay: NativeOverlay,
  context: NativeContext,
  sourceId: string,
  baseline: NativeBasis,
  view: NativeBasis,
  requirements: readonly NativeRequirement[],
) => {
  for (const [ordinal, row] of requirements.entries()) {
    const identity: NativeOriginIdentity = {
      version: 1,
      lineage: context.lineageId,
      source: sourceId,
      family: nativeHash(JSON.stringify(context.family)),
      producer: row.producer,
      requirement: row.id,
      body: row.body.saveHash,
      graph: row.graph.file.sha256,
      baseline: baseline.id,
      baselineMac: baseline.mac,
      view: view.id,
      viewMac: view.mac,
      ordinal,
    };
    const id = prefix(context.lineageId) + Buffer.from(JSON.stringify(identity)).toString("base64url");
    if (overlay.get("native-origin", row.producer, id)) continue;
    overlay.put({
      format: 1,
      type: "native-origin",
      id,
      revision: 1,
      binding: row.binding,
      localAuthorityId: row.localAuthorityId,
      producer: row.producer,
      aliases: row.aliases,
      requirementIds: [row.id],
    });
  }
};
