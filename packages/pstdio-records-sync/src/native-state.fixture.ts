import { createHmac, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  LocalOrderer,
  NativeEngine,
  NativeEvidenceFiles,
  type NativeFieldBinding,
  type NativeSigner,
  nativeAuthorityId,
  nativeEvidenceScope,
  nativeHash,
  openStore,
  Replica,
  type Save,
  textEdit,
} from "pstdio-records";

/** This relay case owns its real Core/file setup; only its prepared signing capability is injected. */
export const nativeStateFixture = async (scope: {
  projectId: string;
  spaceKey: string;
  device: string;
  changes?: Save["changes"];
}) => {
  const root = await mkdtemp(join(tmpdir(), "records-native-relay-"));
  const schema = { "example/item": { text: ["/body"] } };
  const binding: NativeFieldBinding = {
    projectId: scope.projectId,
    spaceKey: scope.spaceKey,
    ownerId: "example",
    itemId: "source",
    kind: "example/item",
    path: "/body",
    lifetime: "source-lifetime",
  };
  const store = openStore({ path: join(root, "records.db"), schema });
  const files = new NativeEvidenceFiles(root);
  const replica = new Replica({ store, device: scope.device, schema, nativeEvidence: files, foldThreshold: 1 });
  const controller = new AbortController();
  const admission = { signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() };
  const engine = new NativeEngine({
    replica,
    files,
    finalize: async (request, mutate) => {
      request.admission.assertCurrent();
      return mutate({ assertCurrent: admission.assertCurrent, validateChanges() {} });
    },
  });
  const key = randomBytes(32);
  let active = true;
  const homeId = nativeHash(root);
  const localAuthorityId = nativeAuthorityId(homeId, binding.spaceKey, scope.device);
  const assertActive = () => {
    if (!active) throw new Error("Injected relay signer is closed");
  };
  const mac = (body: string) => createHmac("sha256", key).update(body).digest("hex");
  const signer: NativeSigner = {
    ref: {
      format: 1,
      homeId,
      localAuthorityId,
      scopeId: nativeEvidenceScope({ field: binding, localAuthorityId }),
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
    verify<T>(signed: Parameters<NativeSigner["verify"]>[0]) {
      assertActive();
      if (mac(signed.body) !== signed.mac) throw new Error("Injected relay signature differs");
      return JSON.parse(signed.body) as T;
    },
  };
  const close = async () => {
    try {
      controller.abort();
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
      admission,
      binding,
      signer,
      lineageId: "writer",
      familyId: "family",
      draftUUID: crypto.randomUUID(),
    });
    const update = textEdit(opened.state, "abcA", opened.context.writer.clientID);
    const ready = await engine.submit({
      admission,
      context: opened.context,
      signer,
      memberSequence: 1,
      update,
      changes: scope.changes,
    });
    if (ready.kind !== "ready") throw new Error("Expected the ordinary native relay carrier");
    return {
      root,
      store,
      replica,
      binding,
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
