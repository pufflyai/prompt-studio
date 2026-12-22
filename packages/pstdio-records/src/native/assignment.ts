import type { Save } from "../core/types";
import type { Meta, PendingEntry } from "../store/types";
import type { NativeOverlay } from "./metadata";
import { nativeSaveIdentity } from "./save-identity";

/** Assignment records the actual pending body before any ordinary mixed-batch push can occur. */
export const sealNativeAssignments = (overlay: NativeOverlay, entries: PendingEntry[], counter: number, meta: Meta) => {
  for (const { save } of entries) {
    const carrier = overlay.get("native-carrier", save.id, save.id);
    if (!carrier) continue;
    const identity = nativeSaveIdentity(save);
    if (identity.saveHash !== carrier.body.saveHash)
      throw new Error("Native pending body differs from its admitted certificate");
    if (carrier.everAssigned) {
      if (
        carrier.seal?.counter !== counter ||
        carrier.seal.epoch !== meta.epoch ||
        carrier.seal.bodyHash !== identity.saveHash
      )
        throw new Error("An assigned native carrier requires a new continuation identity");
      continue;
    }
    overlay.put({
      ...carrier,
      revision: carrier.revision + 1,
      phase: "assigned",
      everAssigned: true,
      seal: {
        counter,
        epoch: meta.epoch,
        manifest: meta.manifest,
        bodyHash: identity.saveHash,
        aliases: [...(save.supersedes ?? [])],
      },
    });
  }
};

/** Resend authenticates stored body identity only; it performs no room/key/evidence eligibility work. */
export const assertNativeResend = (overlay: NativeOverlay, saves: Save[], counter: number) => {
  for (const save of saves) {
    const carrier = overlay.get("native-carrier", save.id, save.id);
    if (!carrier) continue;
    if (
      !carrier.everAssigned ||
      carrier.seal?.counter !== counter ||
      carrier.seal.bodyHash !== nativeSaveIdentity(save).saveHash
    )
      throw new Error("Stored native resend differs from its immutable assignment");
  }
};
