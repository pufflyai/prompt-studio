import {
  createNativeEvidenceIO,
  LocalOrderer,
  NativeEngine,
  NativeEvidenceFiles,
  type NativeEvidenceIO,
  Replica,
  textEdit,
} from "pstdio-records";
import * as Y from "yjs";
import { nativeFixtureAdmission } from "./finalizer.fixture";
import { issuerFixture, issuerScope } from "./issuer.fixture";

export const nativeEngineFixture = async (wrapEvidenceIO?: (io: NativeEvidenceIO) => NativeEvidenceIO) => {
  const fixture = await issuerFixture();
  const schema = { "example/item": { text: ["/body"] } };
  fixture.store.registerKinds(schema);
  const files = new NativeEvidenceFiles(
    fixture.root,
    wrapEvidenceIO ? wrapEvidenceIO(createNativeEvidenceIO(fixture.root)) : undefined,
  );
  const replica = new Replica({
    store: fixture.store,
    device: issuerScope.replicaId,
    schema,
    nativeEvidence: files,
  });
  replica.orderer = new LocalOrderer();
  replica.save([
    {
      id: issuerScope.field.itemId,
      kind: issuerScope.field.kind,
      set: { "/title": "original" },
      text: { "/body": textEdit(undefined, "abc", 17) },
    },
  ]);
  await fixture.store.durable();
  replica.orderer = null;
  const owner = fixture.open();
  const signer = await owner.prepareAbsent(issuerScope);
  const source = nativeFixtureAdmission();
  const engine = new NativeEngine({ replica, files, finalize: source.finalize });
  const open = async (label: string) => {
    const result = await engine.open({
      binding: issuerScope.field,
      admission: source.admission,
      signer,
      lineageId: label,
      draftUUID: crypto.randomUUID(),
      familyId: "ordinary-editing-family",
    });
    await owner.markPublished(signer);
    return result;
  };
  return {
    ...fixture,
    replica,
    engine,
    files,
    signer,
    admission: source.admission,
    finalize: source.finalize,
    binding: issuerScope.field,
    openNative: open,
    async assign() {
      const pushed = Promise.withResolvers<{ counter: number; saves: import("pstdio-records").Save[] }>();
      replica.orderer = {
        push(counter, saves) {
          pushed.resolve({ counter, saves: structuredClone(saves) });
        },
      };
      replica.online = true;
      replica.flush();
      return pushed.promise;
    },
    async close() {
      source.close();
      try {
        await engine.close();
      } finally {
        try {
          await files.close();
        } finally {
          await fixture.close();
        }
      }
    },
  };
};

export const nativeFrame = (state: string, clientID: number, edit: (text: Y.Text) => void) => {
  const document = new Y.Doc({ gc: false });
  try {
    Y.applyUpdate(document, Buffer.from(state, "base64"));
    document.clientID = clientID;
    const vector = Y.encodeStateVector(document);
    edit(document.getText("t"));
    return Buffer.from(Y.encodeStateAsUpdate(document, vector)).toString("base64");
  } finally {
    document.destroy();
  }
};
