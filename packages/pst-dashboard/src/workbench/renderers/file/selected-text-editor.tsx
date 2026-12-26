import type { PageParams } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import type { ReactNode } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { FileRendererContent, RegisteredFileRendererContribution, WorkbenchPanelRenderInput } from "../../model";

export const selectedTextEditorInput = (
  input: WorkbenchPanelRenderInput,
  fileRendererId: string,
  ownerId: string,
  content: FileRendererContent,
  pageParams?: PageParams,
) => {
  const editor = content.textEditor;
  if (!editor || !content.textDocument) throw new Error("A selected text editor requires a declared text source");
  const viewId = `${editor.extensionId ?? ownerId}.view.${editor.id}`;
  return {
    ...input,
    viewId,
    instance: { ...input.instance, viewId },
    textTarget: { fileRendererId, resource: input.instance.resource, pageParams },
  };
};

interface SelectedTextEditorProps {
  presentationInput?: WorkbenchPanelRenderInput;
  contribution: RegisteredFileRendererContribution;
  open: boolean;
  content: FileRendererContent;
  pageParams?: PageParams;
}

export const SelectedTextEditor = (props: SelectedTextEditorProps) => {
  const { t: translate } = useWorkbenchTranslation();
  if (!props.open) return null;
  if (!props.presentationInput)
    return <AlertMessage status="error" dismissible={false} title={translate("textSourceNotOpen")} />;
  const input = selectedTextEditorInput(
    props.presentationInput,
    props.contribution.id,
    props.contribution.ownerId,
    props.content,
    props.pageParams,
  );
  const view = input.workbench.views.getView(input.instance.viewId);
  if (view?.body.kind !== "react" && view?.body.kind !== "webview")
    return <AlertMessage status="error" dismissible={false} title={translate("selectedEditorUnavailable")} />;
  return view.body.render(input) as ReactNode;
};
