import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { FileEditControllerState } from "./file-renderer-edit-state";
import { FileRendererErrorNotice } from "./file-renderer-error-notice";

interface FileRendererStatusNoticeProps {
  state: FileEditControllerState;
  loadError: string | undefined;
  retryRead: () => void;
  retrySave: () => void;
}

export const FileRendererStatusNotice = (props: FileRendererStatusNoticeProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { state, loadError, retryRead, retrySave } = props;
  if (state.removed) return <FileRendererErrorNotice message={translate("removedResourceDraft")} />;
  if (loadError) return <FileRendererErrorNotice message={loadError} onRetry={retryRead} />;
  if (state.saveError)
    return (
      <FileRendererErrorNotice message={state.saveError} onRetry={state.saveUnconfirmed ? undefined : retrySave} />
    );
  return null;
};
