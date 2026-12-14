import { useContext, useLayoutEffect, useRef, useState } from "react";
import type { ControlsApplyInput, RegisteredControlsRendererContribution } from "../../model";
import { workbenchText } from "../../model/shared/localization";
import { SettingsPageContext } from "../../shell/settings/settings-page-context";

// Only the host renders and submits credential inputs. Never put secrets into a
// renderer query, extension command, undo record or optimistic projection.
export const useSettingsCredentials = (
  contribution: RegisteredControlsRendererContribution,
  pending: boolean,
  readOnly: boolean,
  labels?: Record<string, string>,
) => {
  const page = useContext(SettingsPageContext);
  const Fields = page?.credentialFields;
  const { projectId, extensionId } = contribution.queryScope ?? {};
  const [draft, setDraft] = useState<{ save: () => Promise<void> }>();
  const [awaitingApply, setAwaitingApply] = useState(false);
  const [revision, setRevision] = useState(0);
  const clearInputs = () => {
    setDraft(undefined);
    setRevision((n) => n + 1);
  };
  const fields =
    Fields &&
    labels &&
    Object.keys(labels).length > 0 &&
    projectId &&
    extensionId &&
    contribution.apply &&
    !contribution.updateValue ? (
      <Fields
        key={JSON.stringify([projectId, extensionId, revision])}
        projectId={projectId}
        extensionId={extensionId}
        disabled={pending || readOnly}
        labels={labels}
        onDraft={setDraft}
      />
    ) : null;
  const current = useRef(draft);
  useLayoutEffect(() => {
    current.current = readOnly || !fields ? undefined : draft;
    return () => {
      current.current = undefined;
    };
  }, [draft, readOnly, fields]);
  return {
    fields,
    reset() {
      clearInputs();
      setAwaitingApply(false);
    },
    applied: () => setAwaitingApply(false),
    dirty: Boolean(draft) || awaitingApply,
    async save(resetForm: boolean, input: ControlsApplyInput) {
      if (!draft || resetForm || !fields || !contribution.apply) return awaitingApply;
      await contribution.apply({ ...input, validateOnly: true });
      if (current.current !== draft) throw new Error(workbenchText("correctInvalidSettings"));
      await draft.save();
      clearInputs();
      setAwaitingApply(true);
      return true;
    },
  };
};
