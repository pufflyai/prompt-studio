import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { textEdit } from "../core/text";
import type { Save } from "../core/types";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore } from "../store/store";
import type { NativeFieldBinding } from "./binding";
import { nativeAuthorityId, nativeEvidenceScope, nativeHash } from "./binding";
import { NativeEngine } from "./engine";
import { NativeEvidenceFiles } from "./evidence-files";
import { createNativeEvidenceIO } from "./evidence-io";
import type { NativeEvidenceIO } from "./evidence-types";
import type { NativeHostFinalize, NativeMutationGuard } from "./host-turn";
import type { NativeSigned, NativeSigner } from "./metadata-types";

/** Real Core/file owners, with only the external prepared signer capability injected. No OS keychain. */
export const coreNativeFixture = async (
  wrapEvidenceIO?: (io: NativeEvidenceIO) => NativeEvidenceIO,
  scope: { projectId?: string; spaceKey?: string; device?: string } = {},
) => {
  const root = await mkdtemp(join(tmpdir(), "records-native-core-"));
  const schema = { "example/item": { text: ["/body"] } };
  const device = scope.device ?? "core-device";
  const binding: NativeFieldBinding = {
    projectId: scope.projectId ?? "project",
    spaceKey: scope.spaceKey ?? JSON.stringify(["https://manager.invalid", "account", "private"]),
    ownerId: "example",
    itemId: "source",
    kind: "example/item",
    path: "/body",
    lifetime: "source-lifetime",
  };
  const store = openStore({ path: join(root, "records.db"), schema });
  const files = new NativeEvidenceFiles(
    root,
    wrapEvidenceIO ? wrapEvidenceIO(createNativeEvidenceIO(root)) : undefined,
  );
  const replica = new Replica({ store, device, schema, nativeEvidence: files, foldThreshold: 1 });
  const controller = new AbortController();
  const admission = { signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() };
  const guard: NativeMutationGuard = { assertCurrent: admission.assertCurrent, validateChanges() {} };
  const finalize: NativeHostFinalize = async (request, mutate) => {
    request.admission.assertCurrent();
    return mutate(guard);
  };
  const engine = new NativeEngine({ replica, files, finalize });
  const key = randomBytes(32);
  let active = true;
  const homeId = nativeHash(root);
  const localAuthorityId = nativeAuthorityId(homeId, binding.spaceKey, device);
  const scopeId = nativeEvidenceScope({ field: binding, localAuthorityId });
  const assertActive = () => {
    if (!active) throw new Error("Injected signer is closed");
  };
  const mac = (body: string) => createHmac("sha256", key).update(body).digest("hex");
  const signer: NativeSigner = {
    ref: {
      format: 1,
      homeId,
      localAuthorityId,
      scopeId,
      issuerId: crypto.randomUUID(),
      keyId: crypto.randomUUID(),
      secretRef: crypto.randomUUID(),
      keyCheck: nativeHash(key),
    },
    assertActive,
    sign(value) {
      assertActive();
      const body = JSON.stringify(value);
      return { body, mac: mac(body) };
    },
    verify<T>(signed: NativeSigned<T>) {
      assertActive();
      if (mac(signed.body) !== signed.mac) throw new Error("Injected native signature differs");
      return JSON.parse(signed.body) as T;
    },
  };
  const close = async () => {
    try {
      await engine.close();
    } finally {
      active = false;
      key.fill(0);
      try {
        await files.close();
      } finally {
        store.close();
        await rm(root, { force: true, recursive: true });
      }
    }
  };
  try {
    replica.orderer = new LocalOrderer();
    replica.save([{ id: binding.itemId, kind: binding.kind, text: { "/body": textEdit(undefined, "abc", 17) } }]);
    await store.durable();
    replica.orderer = null;
    const opened = await engine.open({
      binding,
      admission,
      signer,
      lineageId: "writer",
      familyId: "family",
      draftUUID: crypto.randomUUID(),
    });
    const update = textEdit(opened.state, "abcA", opened.context.writer.clientID);
    const ready = await engine.submit({ context: opened.context, signer, admission, memberSequence: 1, update });
    if (ready.kind !== "ready") throw new Error("Expected a real ready native carrier");
    return {
      root,
      admission,
      guard,
      finalize,
      store,
      files,
      replica,
      engine,
      signer,
      binding,
      ready,
      opened,
      update,
      close,
      async assign() {
        const pushed = Promise.withResolvers<{ counter: number; saves: Save[] }>();
        replica.orderer = { push: (counter, saves) => pushed.resolve({ counter, saves: structuredClone(saves) }) };
        replica.online = true;
        replica.flush();
        return pushed.promise;
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
};
