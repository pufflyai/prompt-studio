import { expect, test } from "bun:test";
import { HarnessModelPicker } from "./harness-model-picker";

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

test("presets and models with colliding IDs remain separate choices in the same picker", () => {
  const changes: string[] = [];
  const field = HarnessModelPicker({
    label: "Model",
    harnessId: "saved",
    harnesses: [{ id: "saved", name: "Saved" }],
    models: [{ id: "preset:review", name: "Ordinary model" }],
    presets: [
      { id: "review", name: "Reviewer", description: "saved" },
      { id: "missing", name: "Missing", description: "Unavailable", disabled: true },
    ],
    selectedPreset: "review",
    onHarnessChange: () => {},
    onModelChange: (id) => changes.push(id),
    onPresetChange: (id) => changes.push(id),
  });
  const [review, missing, model] = field.props.param.options;
  expect(field.props.values.model).toBe(review.id);
  expect([review.section, model.section]).toEqual(["Presets", "Models"]);
  for (const option of [missing, review, model]) field.props.onChange("model", option.id);
  expect(changes).toEqual(["review", "preset:review"]);
});

test("copying a preset for the same model never leaves a synthetic selection in the form", async () => {
  const { act, create } = await import("react-test-renderer");
  const { SelectionInput } = await import("./inputs/selection-input");
  const field = HarnessModelPicker({
    label: "Model",
    harnessId: "code",
    model: "medium",
    harnesses: [{ id: "code", name: "Code" }],
    models: [{ id: "medium", name: "Medium" }],
    presets: [{ id: "review", name: "Review", description: "Low effort" }],
    onPresetChange: () => {},
    onHarnessChange: () => {},
    onModelChange: () => {},
  });
  let selected: string[] = [];
  let toggle!: (id: string) => void;
  const Capture = () => {
    const input = SelectionInput({ ...field.props.param, fullWidth: true, onChange: field.props.onChange });
    const menu = input.props.children[1];
    selected = menu.props.selectedIds;
    toggle = menu.props.onToggle;
    return null;
  };
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let view!: ReturnType<typeof create>;
  await act(async () => {
    view = create(<Capture />);
  });
  try {
    await act(async () => toggle(field.props.param.options[0].id));
    expect(selected).toEqual(["medium"]);
  } finally {
    await act(async () => view.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
