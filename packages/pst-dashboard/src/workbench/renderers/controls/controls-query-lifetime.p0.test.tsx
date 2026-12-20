import { afterEach, beforeEach, expect, test } from "bun:test";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { CommandParamField } from "@pstdio/ui/command-form";
import { ParamEditor } from "@pstdio/ui/param-editor";
import type { ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers, type WorkbenchCore } from "../../model";
import { getWorkbenchLocalization } from "../../model/shared/localization";
import { settingsLeaveGuard } from "../../shell/settings/settings-leave-guard";
import { type SettingsCredentialFieldsProps, SettingsPageContext } from "../../shell/settings/settings-page-context";
import { useRendererRead } from "../use-renderer-read";
import { WorkbenchControlsView } from "./controls-view";

const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const previous = environment.IS_REACT_ACT_ENVIRONMENT;
const previousFrame = globalThis.requestAnimationFrame,
  previousCancelFrame = globalThis.cancelAnimationFrame;
const frames = new Map<number, FrameRequestCallback>();
beforeEach(() => {
  let next = 0;
  globalThis.requestAnimationFrame = (callback) => {
    frames.set(++next, callback);
    return next;
  };
  globalThis.cancelAnimationFrame = (id) => {
    frames.delete(id);
  };
});
let tree: ReactTestRenderer | undefined;
const cores: WorkbenchCore[] = [],
  releases: (() => void)[] = [];
afterEach(async () => {
  for (const release of releases.splice(0)) release();
  await act(async () => tree?.unmount());
  tree = undefined;
  for (const core of cores.splice(0)) await core.dispose();
  frames.clear();
  globalThis.requestAnimationFrame = previousFrame;
  globalThis.cancelAnimationFrame = previousCancelFrame;
  environment.IS_REACT_ACT_ENVIRONMENT = previous;
});

test("production controls preserve FIFO writes through a failure and unmount, then reconcile accepted values", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  const first = Promise.withResolvers<void>(),
    second = Promise.withResolvers<void>(),
    entered = Promise.withResolvers<void>();
  releases.push(() => {
    first.resolve();
    second.resolve();
  });
  let calls = 0,
    server = "before";
  const writes: string[] = [];
  const registry = getWorkbenchRenderers(core);
  registry.registerControlsRenderer({
    id: "controls",
    title: "Controls",
    executeQuery: () => {
      calls++;
      return {
        params: [{ id: "name", type: "text", name: "Name", singleLine: true, defaultValue: "" }],
        values: { name: server },
      };
    },
    updateValue: async ({ value }) => {
      writes.push(String(value));
      if (value === "first") await first.promise;
      else {
        entered.resolve();
        await second.promise;
        server = String(value);
      }
    },
  });
  const content = () => (
    <ChakraProvider value={psTheme}>
      <SettingsPageContext value={{ workbench: core, title: "Controls" }}>
        <WorkbenchControlsView
          workbench={core}
          contribution={registry.getControlsRenderer("controls")!}
          placement={{ instanceId: "one", panelId: "controls", closable: false }}
        />
      </SettingsPageContext>
    </ChakraProvider>
  );
  const editor = () => tree!.root.findByType(ParamEditor).props as ComponentProps<typeof ParamEditor>;
  await act(async () => {
    tree = create(content());
  });
  expect(calls).toBe(1);
  await act(async () => {
    editor().onChange?.("name", "first");
  });
  await act(async () => {
    editor().onChange?.("name", "second");
  });
  expect(writes).toEqual(["first"]);
  await act(async () => tree!.unmount());
  tree = undefined;
  await act(async () => {
    first.reject(new Error("First save failed"));
    await entered.promise;
  });
  expect(writes).toEqual(["first", "second"]);
  expect(calls).toBe(1);
  await act(async () => {
    second.resolve();
  });
  await act(async () => {
    tree = create(content());
  });
  expect(calls).toBe(2);
  expect(editor().defaultValues).toEqual({ name: "second" });
});

test("native mutation admission spans peer cores and parameter variants for one source resource", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const queries = createScopedQueryClient({ runtimeId: "runtime", projectId: "project", extensionId: "notes" });
  const a = createWorkbench({ queries }),
    b = createWorkbench({ queries });
  cores.push(a, b);
  const saved = Promise.withResolvers<void>();
  releases.push(saved.resolve);
  let server = "before";
  const values: Record<string, ReturnType<typeof useRendererRead<string>>> = {};
  const calls = { a: 0, b: 0 };
  const Capture = ({ name, core }: { name: "a" | "b"; core: WorkbenchCore }) => {
    values[name] = useRendererRead({
      workbench: core,
      ownerKey: name,
      queryKey: name,
      sourceId: "same",
      queryScope: { projectId: "project", extensionId: "notes" },
      dependency: { resourceKey: "same-resource" },
      load: () => {
        calls[name]++;
        return server;
      },
    });
    return null;
  };
  try {
    await act(async () => {
      tree = create(
        <>
          <Capture name="a" core={a} />
          <Capture name="b" core={b} />
        </>,
      );
    });
    let writing: Promise<void>;
    await act(async () => {
      writing = values.a!.mutate(
        () => "preview",
        () => saved.promise,
      );
    });
    server = "after";
    await act(async () => {
      saved.resolve();
      await writing;
    });
    expect(calls).toEqual({ a: 2, b: 2 });
    expect([values.a!.value, values.b!.value]).toEqual([server, server]);
  } finally {
    await act(async () => tree?.unmount());
    tree = undefined;
    queries.dispose();
  }
});

test("refresh updates untouched controls while keeping the revision of an unsaved settings edit", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  const registry = getWorkbenchRenderers(core);
  let language: string | undefined;
  let saved = { channel: "first", branch: "main", revision: "a" };
  const writes: unknown[] = [];
  const saving = Promise.withResolvers<void>();
  registry.registerControlsRenderer({
    id: "settings",
    title: "Settings",
    executeQuery: (_resource, _signal, _params, _credentials, locale) => {
      language = locale;
      return {
        params: [{ id: "channel", type: "text", name: "Channel", singleLine: true, defaultValue: "" }],
        groups: [
          {
            id: "workflow",
            title: "Workflow",
            params: [{ id: "branch", name: "Branch", type: "text", singleLine: true, defaultValue: "main" }],
          },
        ],
        values: saved,
      };
    },
    apply: async ({ values }) => {
      writes.push(values);
      await saving.promise;
    },
  });
  const editor = () => tree!.root.findByType(ParamEditor).props as ComponentProps<typeof ParamEditor>;
  await act(async () => {
    tree = create(
      <ChakraProvider value={psTheme}>
        <SettingsPageContext value={{ workbench: core, title: "Settings" }}>
          <WorkbenchControlsView
            workbench={core}
            contribution={registry.getControlsRenderer("settings")!}
            placement={{ instanceId: "one", panelId: "settings", closable: false }}
          />
        </SettingsPageContext>
      </ChakraProvider>,
    );
  });
  await act(async () => {
    editor().onChange?.("channel", "mine");
  });
  const localization = getWorkbenchLocalization();
  const previous = localization.language;
  try {
    await act(async () => {
      await localization.changeLanguage("fr");
    });
    expect(language).toBe("fr");
    expect(editor().defaultValues?.channel).toBe("mine");
  } finally {
    await act(async () => {
      await localization.changeLanguage(previous);
    });
  }
  saved = { channel: "other", branch: "trunk", revision: "b" };
  await act(async () => registry.refreshControlsRenderer("settings"));
  let submitted: void | Promise<void>;
  await act(async () => {
    submitted = settingsLeaveGuard(core).getActions()!.save();
  });
  const blockedDuringSave = editor().readOnly;
  await act(async () => {
    saving.resolve();
    await submitted;
  });
  expect(blockedDuringSave).toBe(true);
  expect(editor().readOnly).toBe(false);
  expect(writes).toEqual([{ channel: "mine", branch: "trunk", revision: "a" }]);
  expect(editor().defaultValues).toEqual(saved);
});

test("forgetting credentials skips apply only when no other settings changed", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  const writes: string[] = [];
  const Fields = (_props: SettingsCredentialFieldsProps) => null;
  getWorkbenchRenderers(core).registerControlsRenderer({
    id: "settings",
    title: "Settings",
    queryScope: { projectId: "project", extensionId: "example" },
    executeQuery: () => ({
      params: [{ id: "channel", type: "text", name: "Channel", defaultValue: "first" }],
      credentialFields: { TOKEN: "Token" },
    }),
    apply: async ({ validateOnly }) => {
      writes.push(validateOnly ? "validate" : "apply");
      throw new Error("invalid settings");
    },
  });
  await mountSettings(core, Fields);
  const remove = (hasCredentials = false) =>
    act(async () => {
      tree!.root.findByType(Fields).props.onDraft({
        removeOnly: true,
        save: async () => {
          writes.push("remove");
          return { hasCredentials };
        },
      });
    });
  const save = () => settingsLeaveGuard(core).getActions()!.save();
  await remove();
  await act(async () => save());
  expect(writes).toEqual(["remove"]);
  await remove(true);
  await act(async () => save());
  expect(settingsLeaveGuard(core).getActions()!.dirty).toBe(false);
  expect(writes).toEqual(["remove", "remove"]);
  await act(async () => {
    tree!.root.findByType(ParamEditor).props.onChange("channel", "invalid");
  });
  await remove();
  await act(async () => {
    await expect(Promise.resolve(save())).rejects.toThrow("invalid settings");
  });
  expect(writes).toEqual(["remove", "remove", "validate"]);
});

test("settings save and reset credential-only edits outside extension values", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  const registry = getWorkbenchRenderers(core);
  const writes: unknown[] = [];
  let readOnly = false;
  let rejectApply = true;
  let labels: Record<string, string> = { GH_TOKEN: "Token" };
  let showAction = true;
  let grouped = true;
  const CredentialFields = (_props: SettingsCredentialFieldsProps) => null;
  registry.registerControlsRenderer({
    id: "settings",
    title: "Settings",
    toolbarActions: [{ id: "inbound", label: "Socket Mode", run: () => undefined }],
    queryScope: { projectId: "project", extensionId: "example" },
    executeQuery: () => ({
      groups: [
        {
          id: "slack",
          title: "Slack",
          collapsible: grouped,
          params: [
            { id: "channel", type: "text", name: "Channel", singleLine: true, defaultValue: "", readOnly: !grouped },
          ],
        },
      ],
      values: { channel: grouped ? "first" : "updated" },
      readOnly,
      credentialFields: labels,
      actionBindings: showAction ? [{ id: "inbound" }] : [],
    }),
    apply: async ({ values, validateOnly }) => {
      if (validateOnly) {
        writes.push(["validate", values]);
        return;
      }
      if (rejectApply) throw new Error("apply failed");
      writes.push(values);
    },
  });
  await mountSettings(core, CredentialFields);
  const fields = () => tree!.root.findByType(CredentialFields);
  const actions = () => settingsLeaveGuard(core).getActions()!;
  const enter = () =>
    act(async () => {
      fields().props.onDraft({
        save: async () => {
          writes.push("host");
          return { hasCredentials: true };
        },
      });
    });
  const original = fields();
  const group = tree!.root.findByType("section");
  expect(group.findAllByType(CredentialFields)).toHaveLength(1);
  const toggleButton = () =>
    group.findAllByType("button").find((button) => button.props["aria-expanded"] !== undefined)!;
  const setupButton = () => group.findAllByType("button").find((button) => button.children.includes("Socket Mode"));
  expect(setupButton()).toBeDefined();
  const toggle = () => act(async () => toggleButton().props.onClick());
  await enter();
  expect(setupButton()?.props.disabled).toBe(true);
  await toggle();
  expect(toggleButton().props["aria-expanded"]).toBe(false);
  expect(actions().dirty).toBe(true);
  await toggle();
  expect(fields()).toBe(original);
  expect(original.props).toMatchObject({ projectId: "project", extensionId: "example" });
  await enter();
  expect(actions().dirty).toBe(true);
  await act(async () => actions().reset());
  expect(fields()).not.toBe(original);
  expect(actions().dirty).toBe(false);
  expect(writes).toEqual([]);
  await enter();
  const beforeRefresh = fields();
  showAction = false;
  await act(async () => registry.refreshControlsRenderer("settings"));
  expect(setupButton()).toBeUndefined();
  expect(fields()).toBe(beforeRefresh);
  expect(actions().dirty).toBe(true);
  showAction = true;
  await act(async () => registry.refreshControlsRenderer("settings"));
  expect(fields()).toBe(beforeRefresh);
  grouped = false;
  await act(async () => registry.refreshControlsRenderer("settings"));
  expect(tree!.root.findByType(ParamEditor).props.groups[0].params[0].readOnly).toBe(true);
  expect(fields()).toBe(beforeRefresh);
  expect(actions().dirty).toBe(true);
  await act(async () => {
    await expect(Promise.resolve(actions().save())).rejects.toThrow("apply failed");
  });
  expect(writes).toEqual([["validate", { channel: "updated" }], "host"]);
  expect(actions().dirty).toBe(true);
  // An optional token can prevent the initial connection. Removing it must leave the retry available.
  await act(async () => {
    fields().props.onDraft({
      removeOnly: true,
      save: async () => {
        writes.push("forget optional");
        return { hasCredentials: true };
      },
    });
  });
  await act(async () => actions().save());
  expect(actions().dirty).toBe(true);
  rejectApply = false;
  await act(async () => actions().save());
  expect(writes).toEqual([["validate", { channel: "updated" }], "host", "forget optional", { channel: "updated" }]);
  expect(actions().dirty).toBe(false);
  await enter();
  readOnly = true;
  await act(async () => registry.refreshControlsRenderer("settings"));
  expect(actions().disabled).toBe(true);
  await act(async () => actions().reset());
  expect(actions().dirty).toBe(false);
  expect(writes).toHaveLength(4);
  labels = {};
  await act(async () => registry.refreshControlsRenderer("settings"));
  expect(tree!.root.findAllByType(CredentialFields)).toHaveLength(0);
});

const mountSettings = async (
  core: WorkbenchCore,
  fields: (props: SettingsCredentialFieldsProps) => null,
  renderParamField?: ComponentProps<typeof WorkbenchControlsView>["renderParamField"],
) => {
  await act(async () => {
    tree = create(
      <ChakraProvider value={psTheme}>
        <SettingsPageContext value={{ workbench: core, title: "Settings", credentialFields: fields }}>
          <WorkbenchControlsView
            workbench={core}
            renderParamField={renderParamField}
            contribution={getWorkbenchRenderers(core).getControlsRenderer("settings")!}
            placement={{ instanceId: "one", panelId: "settings", closable: false }}
          />
        </SettingsPageContext>
      </ChakraProvider>,
    );
  });
};

test("a settings command remains available when the panel has no editable fields", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  getWorkbenchRenderers(core).registerControlsRenderer({
    id: "settings",
    title: "Settings",
    queryScope: { projectId: "project", extensionId: "example" },
    toolbarActions: [{ id: "connect", label: "Connect", run: () => undefined }],
    executeQuery: () => ({ groups: [{ id: "connection", title: "Connection", params: [] }], values: {} }),
  });
  await mountSettings(core, () => null);
  const connect = tree!.root.findAllByType("button").find((button) => button.children.includes("Connect"));
  expect(connect).toBeDefined();
  expect(connect?.props.disabled).toBeFalsy();
});

test("expanded rows share settings save and reset, including collapsed drafts", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  const runs: unknown[] = [];
  let rows = ["first", "second"];
  let retiring = false;
  let canRename = false;
  let hideTitle = false;
  let version = "";
  const refresh = () => act(async () => getWorkbenchRenderers(core).refreshControlsRenderer("settings"));
  getWorkbenchRenderers(core).registerControlsRenderer({
    id: "settings",
    title: "Settings",
    toolbarActions: [
      {
        id: "edit",
        label: "Edit",
        params: { name: { type: "text", label: "Name" } },
        submitLabel: "Apply",
        run: (args) => {
          runs.push(args);
        },
      },
      { id: "rename", label: "Rename", params: { name: { type: "text", label: "Name" } }, run: () => undefined },
      { id: "remove", label: "Remove", icon: "Trash2", run: () => undefined },
    ],
    executeQuery: () => ({
      groups: rows.map((id) => ({
        id,
        title: hideTitle ? "" : id,
        params: [],
        collapsible: !retiring,
        defaultCollapsed: true,
      })),
      actionBindings: rows.flatMap((groupId) => [
        ...(retiring ? [] : [{ id: "edit", groupId, params: { name: groupId + version } }]),
        ...(canRename ? [{ id: "rename", groupId, params: {} }] : []),
        { id: "remove", groupId, params: {} },
      ]),
    }),
  });
  await mountSettings(core, () => null);
  const button = (label: string) => tree!.root.findAllByType("button").find((b) => b.children.includes(label))!;
  expect(tree!.root.findAllByType("button").filter((b) => b.props["aria-label"] === "Remove")).toHaveLength(2);
  await act(async () => button("second").props.onClick());
  expect(button("first").props["aria-expanded"]).toBe(false);
  expect(button("second").props["aria-expanded"]).toBe(true);
  expect(tree!.root.findAllByProps({ role: "dialog" })).toHaveLength(0);
  const actions = () => settingsLeaveGuard(core).getActions()!;
  const fields = () => tree!.root.findAllByType(CommandParamField);
  expect(button("Apply")).toBeUndefined();
  expect(button("Cancel")).toBeUndefined();
  expect(actions().dirty).toBe(false);
  await act(async () => fields()[0]!.props.onChange("discard"));
  expect(actions().dirty).toBe(true);
  await act(async () => actions().reset());
  expect(runs).toEqual([]);
  expect(settingsLeaveGuard(core).isDirty()).toBe(false);
  if (!button("second").props["aria-expanded"]) await act(async () => button("second").props.onClick());
  expect(fields()[0]!.props.value).toBe("second");
  await act(async () => button("second").props.onClick());
  version = "-refreshed";
  await refresh();
  await act(async () => button("second").props.onClick());
  expect(fields()[0]!.props.value).toBe("second-refreshed");
  await act(async () => fields()[0]!.props.onChange("updated second"));
  await act(async () => button("second").props.onClick());
  await act(async () => button("first").props.onClick());
  await act(async () => fields()[0]!.props.onChange("updated first"));
  hideTitle = true;
  await refresh();
  expect(fields()[0]?.props.value).toBe("updated first");
  expect(actions().dirty).toBe(true);
  hideTitle = false;
  retiring = true;
  await refresh();
  expect(actions().dirty).toBe(true);
  expect(fields()[0]!.props.value).toBe("updated first");
  retiring = false;
  rows = [];
  await refresh();
  expect(actions().dirty).toBe(true);
  rows = ["first", "second"];
  canRename = true;
  await refresh();
  expect(actions().disabled).toBe(false);
  expect(fields()[0]!.props.value).toBe("updated first");
  await act(async () => actions().save());
  expect(runs).toHaveLength(2);
  expect(runs).toContainEqual({ name: "updated first" });
  expect(runs).toContainEqual({ name: "updated second" });
  expect(settingsLeaveGuard(core).isDirty()).toBe(false);
  expect(fields()).toHaveLength(0);
  canRename = false;
  await refresh();
  if (!button("first").props["aria-expanded"]) await act(async () => button("first").props.onClick());
  await act(async () => fields()[0]!.props.onChange("discard on reset"));
  canRename = true;
  await refresh();
  expect(fields()[0]?.props.value).toBe("discard on reset");
  await act(async () => actions().reset());
  expect(settingsLeaveGuard(core).isDirty()).toBe(false);
  expect(fields()).toHaveLength(0);
});

test("opening a row with an unavailable target does not stage a change", async () => {
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const core = createWorkbench();
  cores.push(core);
  core.commands.registerCommand(
    { id: "choices", label: "Choices" },
    { execute: () => [{ id: "available", label: "Available" }] },
  );
  getWorkbenchRenderers(core).registerControlsRenderer({
    id: "settings",
    title: "Settings",
    toolbarActions: [
      {
        id: "edit",
        label: "Edit",
        run: () => {},
        params: {
          target: {
            type: "select",
            label: "Target",
            required: true,
            options: { commandId: "choices", valueField: "id", labelField: "label" },
          },
        },
      },
    ],
    executeQuery: () => ({
      groups: [
        { id: "heading", title: "Sources", params: [] },
        { id: "row", title: "Row", collapsible: true, defaultCollapsed: true, params: [] },
      ],
      actionBindings: [{ id: "edit", groupId: "row", params: { target: "old" } }],
    }),
  });
  await mountSettings(
    core,
    () => null,
    ({ value, disabled }) => <input value={String(value)} disabled={disabled} readOnly />,
  );
  const row = tree!.root.findAllByType("button").find((b) => b.children.includes("Row"))!;
  await act(async () => row.props.onClick());
  const field = tree!.root.findByType("input");
  expect(field.props.disabled).toBe(false);
  expect(settingsLeaveGuard(core).isDirty()).toBe(false);
  expect(field.props.value).toBe("old");
});
