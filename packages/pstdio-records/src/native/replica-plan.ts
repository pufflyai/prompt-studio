import { checkAdmission } from "../engine/admissions";
import { planAuthoredSave } from "../engine/author-plan";
import type { OrderedPolicy } from "../engine/ordered-policy";
import type { StoreReadView } from "../store/store";
import { planNativeAuthor, planUnknownNativeDraft } from "./author";
import type { NativeEvidenceFiles } from "./evidence-files";
import type { NativeMutationGuard } from "./host-turn";
import type { NativeAuthorPreparation } from "./preparation";
import { nativeIntentId } from "./preparation";

export const planReplicaNative = (
  read: StoreReadView,
  device: string,
  prepared: NativeAuthorPreparation,
  guard: NativeMutationGuard,
  immediate: boolean,
  policy?: OrderedPolicy,
  evidence?: NativeEvidenceFiles,
) => {
  guard.assertCurrent();
  const native =
    prepared.kind !== "prepared"
      ? planUnknownNativeDraft(read, device, prepared)
      : planNativeAuthor(read, device, prepared);
  if (native.kind === "needs-preparation") return { batch: {}, value: { result: native } };
  if (native.kind !== "ready") return { batch: native.overlay.patch(), value: { result: native.result } };
  checkAdmission(read, native.authored.next, native.authored.save.id);
  guard.assertCurrent();
  guard.validateChanges(native.authored.save.changes);
  const authored = planAuthoredSave(
    read,
    device,
    native.authored,
    {},
    immediate,
    policy,
    evidence,
    native.overlay,
    native.replaced,
  );
  const intent = native.overlay.get("native-intent", prepared.input.context.lineageId, nativeIntentId(prepared.input));
  if (intent && intent.disposition !== "ready") {
    return {
      batch: authored.batch,
      value: {
        authored: authored.value,
        result: {
          kind: intent.disposition === "retired" ? ("retired" as const) : ("unknown" as const),
          reason: "ordered-native-effect",
          recovery: intent.rawFrame,
        },
      },
    };
  }
  return { batch: authored.batch, value: { authored: authored.value, result: native.result } };
};
