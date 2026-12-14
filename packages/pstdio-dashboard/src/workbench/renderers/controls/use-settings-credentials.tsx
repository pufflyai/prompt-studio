import { useContext, useState } from "react";
import type { ControlsApplyInput, RegisteredControlsRendererContribution } from "../../model";
import { SettingsPageContext } from "../../shell/settings/settings-page-context";

// Only the host renders and submits credential inputs. Never put secrets into a
// renderer query, extension command, undo record or optimistic projection.
export const useSettingsCredentials = (
  contribution: RegisteredControlsRendererContribution,
  pending: boolean,
  labels?: Record<string, string>,
) => {
  const page = useContext(SettingsPageContext);
  const Fields = page?.credentialFields;
  const { projectId, extensionId } = contribution.queryScope ?? {};
  const [draft, setDraft] = useState<{ save: () => Promise<void> }>();
  const [revision, setRevision] = useState(0);
  const reset = () => {
    setDraft(undefined);
    setRevision((n) => n + 1);
  };
  const fields =
    Fields && labels && projectId && extensionId && contribution.apply && !contribution.updateValue ? (
      <Fields
        key={JSON.stringify([projectId, extensionId, revision])}
        projectId={projectId}
        extensionId={extensionId}
        disabled={pending}
        labels={labels}
        onDraft={setDraft}
      />
    ) : null;
  return {
    fields,
    reset,
    dirty: Boolean(draft),
    async save(resetForm: boolean, input: ControlsApplyInput) {
      if (!draft || resetForm || !fields || !contribution.apply) return false;
      await contribution.apply({ ...input, validateOnly: true });
      await draft.save();
      reset();
      return true;
    },
  };
};
