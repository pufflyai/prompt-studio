import {
  type NativeContext,
  type NativeEngine,
  type NativeFieldBinding,
  NativeOperations,
  type NativeSourceAdmission,
  type NativeSubmitInput,
  nativeBindingKey,
} from "pstdio-records";

import type { createAppRecordsServices } from "../records/service";
import type { RecordsOwner } from "../records/types";
import type { NativeIssuerBackendInput } from "./backend";
import { editorProof, readEditorProof } from "./editor-proof";
import { NativeIssuerSecrets } from "./issuer-secrets";
import { type FieldDraft, registerFieldDraft } from "./register-draft";
import type { NativeSignerLease } from "./types";

type Manager = Pick<ReturnType<typeof createAppRecordsServices>, "nativeEngine" | "records">;
interface Request {
  owner: RecordsOwner;
  id: string;
  path: string;
  admission: NativeSourceAdmission;
  context?: NativeContext;
  resume?: string;
  draft?: FieldDraft;
}

const start = async (
  engine: NativeEngine,
  binding: NativeFieldBinding,
  signer: NativeSignerLease,
  admission: NativeSourceAdmission,
  context?: NativeContext,
) => {
  if (!context)
    return engine.open({
      binding,
      signer,
      admission,
      lineageId: crypto.randomUUID(),
      draftUUID: crypto.randomUUID(),
      familyId: crypto.randomUUID(),
    });
  const snapshot = await engine.resume({ signer, admission, context });
  if (snapshot.kind !== "snapshot") throw new Error(snapshot.reason);
  return snapshot;
};

// Only the initial source lookup and issuer publication share an admission lane.
// The manager still orders every edit with ordinary Records commits.
export const createNativeFieldSessions = ({ manager, ...backend }: NativeIssuerBackendInput & { manager: Manager }) => {
  const operations = new NativeOperations();
  let secrets: NativeIssuerSecrets | undefined;
  const track = async <T>(admission: NativeSourceAdmission, job: () => Promise<T>) => {
    const call = operations.begin([], admission.signal);
    try {
      return await job();
    } finally {
      call.finish();
    }
  };
  const prepare = async (
    owner: RecordsOwner,
    field: NativeFieldBinding,
    admission: NativeSourceAdmission,
    context?: NativeContext,
    resume?: string,
    draft?: FieldDraft,
  ) => {
    if (context && nativeBindingKey(context.binding) !== nativeBindingKey(field))
      throw new Error("Cannot resume a different native field");
    const engine = await manager.nativeEngine(owner);
    secrets ??= new NativeIssuerSecrets(backend);
    const issuers = secrets;
    const { homeId } = await issuers.status();
    const { replicaId, issuer } = engine.issuerFor(field, homeId, admission);
    if ((context || resume !== undefined) && !issuer) throw new Error("Native history no longer has a local issuer");
    const scope = { field, replicaId };
    const signer = issuer
      ? await issuers.prepareExisting(scope, issuer, admission.signal)
      : await issuers.prepareAbsent(scope, admission.signal);
    try {
      const proof = resume === undefined ? undefined : readEditorProof(signer, field, resume);
      const child = draft && proof && (await registerFieldDraft(engine, signer, admission, proof, draft));
      const initial = await start(engine, field, signer, admission, child ?? proof?.context ?? context);
      if (!issuer) await issuers.markPublished(signer);
      admission.signal.throwIfAborted();
      admission.assertCurrent();
      return { initial, engine, signer, next: child ? 1 : (proof?.next ?? 1) };
    } catch (error) {
      signer.release();
      throw error;
    }
  };
  return {
    async open(request: Request) {
      const { id, path, resume } = request;
      const draft = request.draft && structuredClone(request.draft);
      if (draft && !resume) throw new Error("Cannot register a draft without its parent");
      const context = request.context && structuredClone(request.context);
      const grant = request.admission;
      const upstream = request.owner.signal ? AbortSignal.any([request.owner.signal, grant.signal]) : grant.signal;
      const operation = operations.begin([], upstream);
      const admission = {
        signal: operation.signal,
        assertCurrent: () => {
          operation.assertActive();
          return grant.assertCurrent();
        },
      };
      const owner = {
        ...request.owner,
        space: request.owner.space && { ...request.owner.space },
        signal: operation.signal,
      };
      const { projectId } = owner;
      try {
        admission.assertCurrent();
        const current = await manager.records.nativeField(owner, id, path);
        if (!current) throw new Error("Native field record is unavailable");
        const field = current.binding;
        const { initial, engine, signer, next } = await manager.records.withProjectAdmission(
          projectId,
          `native-field:${field.lifetime}`,
          () => prepare(owner, field, admission, context, resume, draft),
        );
        operation.ready(signer.release);
        const lineageId = initial.context.lineageId;
        const authorize = (value: NativeContext) => {
          admission.assertCurrent();
          if (value.lineageId !== lineageId || nativeBindingKey(value.binding) !== nativeBindingKey(field))
            throw new Error("Native editor lineage changed");
          return { context: value, signer, admission };
        };
        return {
          initial,
          next,
          proof: (sequence: number) => editorProof(signer, initial.context, sequence),
          async snapshot(value: NativeContext) {
            return track(admission, () => engine.snapshot(authorize(value)));
          },
          async submit(input: Pick<NativeSubmitInput, "context" | "memberSequence" | "update">) {
            return track(admission, () =>
              engine.submit({
                ...authorize(input.context),
                memberSequence: input.memberSequence,
                update: input.update,
              }),
            );
          },
          release: operation.release,
        };
      } catch (error) {
        operation.finish();
        throw error;
      }
    },
    async close() {
      await operations.close();
      await secrets?.close();
    },
  };
};
