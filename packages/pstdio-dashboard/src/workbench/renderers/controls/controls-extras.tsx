import { Stack } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { workbenchText } from "../../model/shared/localization";
import { ViewToolbarActions } from "../view-toolbar-actions";
import type { WorkbenchControlsViewProps } from "./controls-view";

export const credentialPlacement = ({
  params,
  groups,
}: {
  params?: unknown[];
  groups?: { id: string; collapsible?: boolean }[];
}) => {
  if (!params?.length && groups?.length === 1 && groups[0]?.collapsible) return `group/${groups[0].id}`;
  return params?.length || groups?.length ? "footer" : "standalone";
};

export const controlsExtras = (
  props: WorkbenchControlsViewProps,
  credentials: ReactNode,
  settingsPage: boolean,
  disabled: boolean,
) => {
  const { contribution } = props;
  const toolbar = contribution.toolbarActions?.length ? (
    <ViewToolbarActions
      workbench={props.workbench}
      actions={contribution.toolbarActions}
      context={{ resource: props.placement.resource }}
      renderParamField={props.renderParamField}
      settings={
        settingsPage
          ? {
              menuLabel: workbenchText("actionsFor", { name: contribution.title }),
              disabled,
            }
          : undefined
      }
    />
  ) : null;
  if (!toolbar) return credentials;
  return (
    <Stack gap="sm">
      {credentials}
      {toolbar}
    </Stack>
  );
};
