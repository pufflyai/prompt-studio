import { Box, Text } from "@chakra-ui/react";
import { SettingsContentSkeleton } from "@pstdio/ui";
import { type InputGroup, ParamEditor, type ParamValue } from "@pstdio/ui/param-editor";
import { type ReactNode, useContext } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { RegisteredControlsRendererContribution } from "../../model";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";
import { SettingsPageContext } from "../../shell/settings/settings-page-context";
import type { ControlsViewState } from "./control-draft";
import { HarnessControl } from "./harness-control";

interface ControlsContentProps {
  extras?: ReactNode;
  groupForm: (group: InputGroup) => ReactNode;
  groupFooter: (group: InputGroup) => ReactNode;
  groupActions?: (group: InputGroup) => ReactNode;
  state: ControlsViewState;
  contribution: RegisteredControlsRendererContribution;
  readOnly: boolean;
  onChange(id: string, value: ParamValue): void;
  onPreview?(id: string, value: ParamValue | undefined): void;
  onDismissError(id: string): void;
  renderParamField?: CommandParamFieldRenderer;
}
export const ControlsContent = (props: ControlsContentProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { state, contribution, readOnly, onChange, renderParamField } = props;
  const settingsPage = useContext(SettingsPageContext);
  const editorVariant = contribution.density === "compact" ? "small" : "default";
  if (state.loading) return <SettingsContentSkeleton />;
  if (state.params.length || state.groups.length)
    return (
      <>
        <ParamEditor
          changeDelay={contribution.apply ? 0 : undefined}
          variant={settingsPage ? "settings" : editorVariant}
          fullWidth={!settingsPage}
          params={state.params}
          groups={state.groups}
          renderGroupForm={props.groupForm}
          renderGroupFooter={props.groupFooter}
          renderGroupActions={props.groupActions}
          defaultValues={state.values}
          readOnly={readOnly}
          onChange={onChange}
          onPreview={props.onPreview}
          errors={state.fieldErrors}
          onDismissError={props.onDismissError}
          renderHarnessControl={(param) => (
            <HarnessControl
              presentation={settingsPage ? "settings" : undefined}
              param={param}
              values={state.values}
              value={state.values[param.id] ?? param.defaultValue}
              readOnly={readOnly}
              renderParamField={renderParamField}
              onChange={(value) => onChange(param.id, value)}
            />
          )}
        />
        {props.extras}
      </>
    );
  if (props.extras) return props.extras;
  return (
    <Box p="md">
      <Text textStyle="label/M/medium" color="fg">
        {contribution.emptyTitle || translate("noControls")}
      </Text>
      {contribution.emptyDescription ? (
        <Text textStyle="label/S/regular" color="fg.muted" mt="2xs">
          {contribution.emptyDescription}
        </Text>
      ) : null}
    </Box>
  );
};
