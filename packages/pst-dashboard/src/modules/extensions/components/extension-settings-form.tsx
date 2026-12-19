import type { ExtensionSettingValueRecord } from "@pstdio/sdk/api";
import { SettingsGroup } from "@pstdio/ui";
import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { Fragment } from "react";
import type { ExtensionStringResolver } from "@/shared/extensions/extension-localization";
import { CommandOptionStatus, type ExecuteOptionCommand, useCommandOptions } from "@/workbench/public/react";
import {
  settingChangeValue,
  settingsToOptionValues,
  settingsToParamSchema,
  settingsToParams,
  settingsToValues,
} from "./extension-settings-params";

export interface ExtensionSettingsFormProps {
  settings: ExtensionSettingValueRecord[];
  visibleKeys?: string[];
  resolveString?: ExtensionStringResolver;
  executeOptionCommand: ExecuteOptionCommand;
  /** `undefined` removes the saved value. */
  onChangeSetting: (key: string, value: unknown) => void;
}

// The loader clears a selection its options no longer list. A saved setting must stay
// as it is, so the form ignores that request.
const keepSavedValue = () => {};

// The option loader reads its sources once, so a reload that changes them needs a new loader.
export const ExtensionSettingsForm = (props: ExtensionSettingsFormProps) => (
  <ExtensionSettingsFields key={JSON.stringify(settingsToParamSchema(props.settings, props.visibleKeys))} {...props} />
);

const ExtensionSettingsFields = (props: ExtensionSettingsFormProps) => {
  const { settings, executeOptionCommand, onChangeSetting } = props;
  const visible = settings.filter((setting) => !props.visibleKeys || props.visibleKeys.includes(setting.key));
  const schema = settingsToParamSchema(settings, props.visibleKeys);
  const values = settingsToValues(settings);
  const options = useCommandOptions(schema, settingsToOptionValues(settings), executeOptionCommand, keepSavedValue);

  return (
    <SettingsGroup>
      {settingsToParams(visible, options.states, props.resolveString).map((param) => (
        <Fragment key={param.id}>
          <ParamEditorRow
            variant="settings"
            param={param}
            values={values}
            onChange={(id, value) => onChangeSetting(id, settingChangeValue(settings, id, value))}
          />
          {settings.some((record) => record.key === param.id && record.options) ? (
            <CommandOptionStatus state={options.states[param.id]} onRetry={() => options.retry(param.id)} />
          ) : null}
        </Fragment>
      ))}
    </SettingsGroup>
  );
};
