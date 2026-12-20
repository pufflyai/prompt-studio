import { expect, test } from "bun:test";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import type { TextEditingRequest } from "pst-api-contracts/extension-kernel";
import { deriveTextWriterId } from "pst-sync-contracts";
import * as Y from "yjs";
import type { GuestHost } from "./guest-host";
import { createTextEditingClient } from "./text-editing-client";
import { decodeTextBytes, encodeTextBytes } from "./text-editing-codec";

test("the draft preserves its original parent prefix, authors a separate writer and refreshes the parent", async () => {
  const doc = new Y.Doc({ gc: false });
  doc.getText("t").insert(0, "start");
  const family = { body: "family", mac: "sig" };
  const exposure = { body: "original", mac: "sig" };
  const parent = 2 ** 44;
  let revision = 0;
  let refreshes = 0;
  const snapshot = (writerId = parent) => ({
    recordEditor: { family, exposure, writerId, resume: String(revision) },
    state: encodeTextBytes(Y.encodeStateAsUpdate(doc)),
    seedId: "s",
    sourceSeedId: "s",
    revision,
    editable: true,
  });
  const host = {
    onEvent: () => () => {},
    call: async (_: string, input: TextEditingRequest) => {
      if (input.operation === "submit") {
        Y.applyUpdate(doc, decodeTextBytes(input.update));
        revision++;
        return snapshot();
      }
      if (input.operation === "snapshot") {
        refreshes++;
        return snapshot();
      }
      if (input.operation !== "open") return;
      if (!input.pendingUpdate) return { handle: "parent", snapshot: snapshot() };
      expect(input.recordResume).toBe("0");
      expect(input.recordDraft).toEqual({ exposure, pendingBatches: 1 });
      const writer = deriveTextWriterId(family, input.memberId, (value) =>
        bytesToHex(sha256(new TextEncoder().encode(value))),
      );
      const delta = decodeTextBytes(input.pendingUpdate);
      expect(Y.decodeUpdate(delta).structs[0]?.id.client).toBe(writer);
      Y.applyUpdate(doc, delta);
      return { handle: "child", snapshot: snapshot(writer) };
    },
  } as GuestHost;
  const session = await createTextEditingClient(host).open({ sourceId: "body", params: {} });
  try {
    session.transact((t) => t.insert(5, "A"));
    const draft = session.createDraft();
    expect(draft.text.toString()).toBe("startA");
    draft.text.insert(0, "B");
    await draft.commit();
    expect(refreshes).toBe(1);
    expect(session.getSnapshot().text.toString()).toBe("BstartA");
    await session.close();
  } finally {
    doc.destroy();
  }
});
