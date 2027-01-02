import { expect, test } from "bun:test";
import type { ControlValue } from "@pstdio/sdk/extensions";
import { controlParamSchema } from "pst-api-contracts";
import type { CommandParamFieldProps } from "../../shell/command-palette/command-param-field";
import { HarnessControl } from "./harness-control";

test("public native harness controls keep identity and saved-request constraints while forwarding editable settings", () => {
  const param = controlParamSchema.parse({
    id: "provider",
    name: "Provider",
    type: "harness",
    defaultValue: { harnessId: "" },
    lockIdentity: true,
    preserveSettings: true,
    settingsMode: "resolved",
  });
  if (param.type !== "harness") throw new Error("Expected harness control");
  let field: CommandParamFieldProps | undefined;
  let updated: ControlValue | undefined;
  HarnessControl({
    param,
    value: { harnessId: "saved", model: "unadvertised-B", params: { thinking: "high" } },
    readOnly: false,
    renderParamField: (props) => {
      field = props;
      return <span />;
    },
    onChange: (value) => {
      updated = value;
    },
  });
  expect(field?.harness).toEqual({ lockIdentity: true, preserveSettings: true, settingsMode: "resolved" });
  expect(field?.disabled).toBe(false);
  field!.onChange(JSON.stringify({ harnessId: "saved", model: "unadvertised-B", params: { thinking: "low" } }));
  expect(updated).toEqual({ harnessId: "saved", model: "unadvertised-B", params: { thinking: "low" } });
});

test("linked settings can select a preset without supplying a fallback harness", () => {
  const param = controlParamSchema.parse({
    id: "model",
    name: "Model",
    type: "harness",
    defaultValue: { profileId: "saved" },
    profileReferences: true,
  });
  if (param.type !== "harness") throw Error("Expected harness control");
  let value: ControlValue | undefined;
  HarnessControl({
    param,
    value: param.defaultValue,
    readOnly: false,
    onChange: (next) => {
      value = next;
    },
    renderParamField: (field) => {
      expect(field.harness?.profileReferences).toBe(true);
      expect(JSON.parse(String(field.value))).toEqual({ profileId: "saved" });
      field.onChange(JSON.stringify({ profileId: "other" }));
      return <span />;
    },
  });
  expect(value).toEqual({ profileId: "other" });
});
