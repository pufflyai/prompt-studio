import { expect, test } from "bun:test";
import { HarnessModelPicker } from "./harness-model-picker";
import { profileMenuLists } from "./harness-profile-menu";

test("the selected model leads the list so long model lists keep it visible", () => {
  const field = HarnessModelPicker({
    label: "Model",
    harnessId: "saved",
    model: "C",
    harnesses: [{ id: "saved", name: "Saved" }],
    models: [
      { id: "A", name: "A" },
      { id: "B", name: "B" },
      { id: "C", name: "C" },
    ],
    onHarnessChange: () => {},
    onModelChange: () => {},
  });
  expect(field.props.param.options.map((option: { id: string }) => option.id)).toEqual(["C", "A", "B"]);
});

test("locking an existing harness keeps model selection enabled", () => {
  const changes: string[] = [];
  const field = HarnessModelPicker({
    label: "Model",
    harnessId: "saved",
    model: "A",
    lockHarness: true,
    harnesses: [
      { id: "saved", name: "Saved" },
      { id: "other", name: "Other" },
    ],
    models: [
      { id: "A", name: "A" },
      { id: "B", name: "B" },
    ],
    onHarnessChange: (id) => {
      changes.push(`harness:${id}`);
    },
    onModelChange: (id) => {
      changes.push(`model:${id}`);
    },
  });
  expect(field.props.param.group.disabled).toBe(true);
  expect(field.props.param.disabled).toBeFalsy();
  field.props.onChange("model", "B");
  expect(changes).toEqual(["model:B"]);
});

test("each harness shows its own icon and falls back to the terminal icon", () => {
  const field = HarnessModelPicker({
    label: "Model",
    harnessId: "custom",
    harnesses: [
      { id: "custom", name: "Custom", icon: "data:image/svg+xml;base64,PHN2Zy8+" },
      { id: "plain", name: "Plain" },
    ],
    models: [],
    onHarnessChange: () => {},
    onModelChange: () => {},
  });
  expect(field.props.param.group.options.map((option: { icon?: string }) => option.icon)).toEqual([
    "data:image/svg+xml;base64,PHN2Zy8+",
    "Terminal",
  ]);
});

test("profiles and harnesses are siblings and browsing never selects a model", () => {
  const changes: string[] = [];
  const props = {
    agentOptions: [
      { value: "profiles", label: "Codex" },
      { value: "other", label: "Other" },
    ],
    selectedAgent: "profiles",
    selectedModel: "review",
    modelOptions: [{ value: "review", label: "Review model" }],
    presets: [
      { id: "review", name: "Light", description: "Quick", icon: "zap", color: "orange" },
      { id: "missing", name: "Missing", description: "Missing", disabled: true },
    ],
    selectedPreset: "review",
    onSelectAgent: () => {},
    onSelectModel: (id: string) => changes.push(id),
    onPresetChange: (id: string) => changes.push(`profile:${id}`),
  };
  const root = profileMenuLists(props, "profiles");
  expect(root.items.map((item) => item.label)).toEqual(["Profiles", "Codex", "Other"]);
  const models = profileMenuLists(props, root.items[1].id);
  expect(models.children[0].isSelected).toBe(false);
  expect(root.children[0]).toMatchObject({ label: "Light", iconColor: "orange.fg", isSelected: true });
  expect(changes).toEqual([]);
  root.children[1].onSelect?.();
  root.children[0].onSelect?.();
  models.children[0].onSelect?.();
  expect(changes).toEqual(["profile:review", "review"]);
  const locked = profileMenuLists({ ...props, isAgentSwitchDisabled: true }, "profiles");
  expect(locked.items.map((item) => item.label)).toEqual(["Profiles", "Codex"]);
});
