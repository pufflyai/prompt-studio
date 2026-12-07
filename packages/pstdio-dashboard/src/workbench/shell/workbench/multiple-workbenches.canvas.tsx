import { ChakraProvider } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import {
  ScopedDialog as Dialog,
  ScopedMenu as Menu,
  ScopedPopover as Popover,
  Portal,
  psTheme,
  UiScopeActivity,
  useFileIconThemePreference,
  useThemePreference,
} from "@pstdio/ui";
import { ColorInput } from "@pstdio/ui/param-editor";
import { MarkdownEditor } from "@pstdio/ui/rich-text";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useEffect, useState } from "react";
import { createWorkbench, createWorkbenchStore, type WorkbenchCore } from "../../model";
import { createLocalStorageWorkbenchPersistence } from "../../persistence/local-storage-persistence";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "./workbench";

const Editor = (props: {
  name: string;
  calls: ReturnType<typeof createWorkbenchStore<{ count: number }>>;
  richText?: boolean;
}) => {
  const { name, calls, richText } = props;
  const { fileIconThemePreference, setFileIconThemePreference } = useFileIconThemePreference();
  const [draft, setDraft] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const count = useWorkbenchStore(calls, (state) => state.count);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xl)" }}>
      <p>{name}</p>
      <p>
        {name} icons: {fileIconThemePreference}
      </p>
      <SdkButton data-size="sm" onClick={() => setFileIconThemePreference("icons.two")}>
        {name} choose icons
      </SdkButton>
      <SdkInput aria-label={`${name} draft`} value={draft} onChange={(event) => setDraft(event.target.value)} />
      <ColorInput id="color" name={`${name} color`} defaultValue="#ff0000" description="" onChange={() => {}} />
      {richText ? (
        <fieldset aria-label={`${name} rich text`} style={{ minHeight: "var(--pstdio-space-md)" }}>
          <MarkdownEditor defaultState="" isEditable fullWidth scrollable={false} />
        </fieldset>
      ) : null}
      <p role="status">
        {name} shortcut calls: {count}
      </p>
      <Menu.Root closeOnSelect={false}>
        <Menu.Trigger asChild>
          <SdkButton data-size="sm">{name} menu</SdkButton>
        </Menu.Trigger>
        <Portal>
          <Menu.Positioner>
            <Menu.Content aria-label={`${name} menu`}>
              <Menu.Item value="action">{name} action</Menu.Item>
            </Menu.Content>
          </Menu.Positioner>
        </Portal>
      </Menu.Root>
      <UiScopeActivity active>
        <Popover.Root>
          <Popover.Trigger asChild>
            <SdkButton data-size="sm">{name} popover</SdkButton>
          </Popover.Trigger>
          <Portal>
            <Popover.Positioner>
              <Popover.Content aria-label={`${name} popover`}>
                <Popover.Body>
                  <SdkInput aria-label={`${name} popover draft`} />
                </Popover.Body>
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      </UiScopeActivity>
      <SdkButton data-size="sm" onClick={() => setDialogOpen(true)}>
        {name} dialog
      </SdkButton>
      <Dialog.Root open={dialogOpen} onOpenChange={(details) => setDialogOpen(details.open)}>
        <Portal>
          <Dialog.Backdrop />
          <Dialog.Positioner>
            <Dialog.Content>
              <Dialog.Header>
                <Dialog.Title>{name} dialog</Dialog.Title>
              </Dialog.Header>
              <Dialog.Body>
                <SdkInput aria-label={`${name} dialog draft`} />
              </Dialog.Body>
              <Dialog.Footer>
                <SdkButton data-size="sm" onClick={() => setDialogOpen(false)}>
                  Close dialog
                </SdkButton>
              </Dialog.Footer>
            </Dialog.Content>
          </Dialog.Positioner>
        </Portal>
      </Dialog.Root>
    </div>
  );
};

const createExampleStorage = () => {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
};

const createExample = (
  storage: ReturnType<typeof createExampleStorage>,
  name: string,
  active: boolean,
  richText = false,
) => {
  const page = { kind: "page", extensionId: "multiple", id: "editor" } as const;
  const workbench = createWorkbench({
    active,
    defaultPage: page,
    ...createLocalStorageWorkbenchPersistence({ namespace: "multiple-workbenches", scope: name, storage }),
  });
  workbench.fileIconThemes.register(
    ["icons.one", "icons.two"].map((id) => ({
      id,
      definitions: {},
      fileExtensions: {},
      fileNames: {},
      defaults: {},
      fonts: [],
    })),
  );
  const calls = createWorkbenchStore({ initialState: { count: 0 } });
  workbench.commands.registerCommand(
    { id: "increment", label: "Increment" },
    {
      execute: () => calls.setState({ count: calls.getState().count + 1 }),
    },
  );
  workbench.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "increment" },
    keybinding: "Alt+J",
    allowInInputs: true,
  });
  workbench.modes.registerMode({
    id: name,
    defaultTheme: name === "A" ? "pstdio-dark" : "pstdio-light",
    activate() {},
  });
  workbench.views.registerView({
    id: "editor",
    title: name,
    body: { kind: "react", render: () => <Editor name={name} calls={calls} richText={richText} /> },
  });
  workbench.pages.registerPage({
    id: "editor",
    ref: page,
    title: name,
    path: "editor",
    modeId: name,
    main: { kind: "view", view: { kind: "view", id: "editor" }, cardinality: "one" },
    slots: [],
  });
  workbench.pageLocations.boot(name);
  return workbench;
};

const MultipleWorkbenches = (props: { richText?: boolean; height?: "full" | "100dvh" }) => {
  const [workbenches, setWorkbenches] = useState<WorkbenchCore[]>([]);
  useEffect(() => {
    const storage = createExampleStorage();
    const examples = [
      createExample(storage, "A", true, props.richText),
      createExample(storage, "B", false, props.richText),
    ];
    setWorkbenches(examples);
    return () => {
      for (const workbench of examples) void workbench.dispose();
    };
  }, [props.richText]);
  const select = (selected: WorkbenchCore) => {
    for (const workbench of workbenches) if (workbench !== selected) workbench.activation.setActive(false);
    selected.activation.setActive(true);
  };
  return (
    <ChakraProvider value={psTheme}>
      <div className="dashboard-stack" style={{ gap: 0, height: props.height ?? "100dvh" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-lg)" }}>
          {workbenches.map((workbench, index) => (
            <SdkButton key={index} data-size="sm" onClick={() => select(workbench)}>
              Select {index ? "B" : "A"}
            </SdkButton>
          ))}
          <SdkButton
            data-size="sm"
            onClick={() =>
              workbenches[0]?.notifications.show({
                id: "same-error",
                level: "error",
                title: "A background failure",
                message: "This error belongs to A.",
              })
            }
          >
            Report A error
          </SdkButton>
        </div>
        <div style={{ flex: "1", minHeight: 0 }}>
          {workbenches.map((workbench, index) => (
            <Workbench key={index} workbench={workbench} />
          ))}
        </div>
      </div>
    </ChakraProvider>
  );
};

const meta = {
  title: "UI V1/Product/Workbench/Multiple workbenches",
  component: MultipleWorkbenches,
  fullscreen: true,
  description: "Switch projects while a popover is open; its unfinished input stays intact when the project returns.",
} satisfies CanvasMeta<typeof MultipleWorkbenches>;
export default meta;
type Story = CanvasFrame<typeof meta>;

export const RetainedProjects: Story = {
  id: "pstdio-workbench-reference-core-api-multiple-workbenches--retained-projects",
};

const StandaloneExample = () => {
  const [workbench, setWorkbench] = useState<WorkbenchCore>();
  useEffect(() => {
    const example = createExample(createExampleStorage(), "A", true);
    setWorkbench(example);
    return () => {
      void example.dispose();
    };
  }, []);
  return workbench ? <Workbench workbench={workbench} /> : null;
};

export const Standalone: Story = {
  id: "pstdio-workbench-reference-core-api-multiple-workbenches--standalone",
  render: () => <StandaloneExample />,
};

export const RichTextEditors: Story = {
  id: "pstdio-workbench-reference-core-api-multiple-workbenches--rich-text-editors",
  args: { richText: true },
};

const ThemeControls = () => {
  const { themePreference, toggleThemePreference } = useThemePreference();
  return <SdkButton onClick={toggleThemePreference}>Outer theme: {themePreference}</SdkButton>;
};

const InheritedThemeExample = () => {
  const [generation, setGeneration] = useState(0);
  const [storage] = useState(createExampleStorage);
  return (
    <WorkbenchThemeProvider themeStorage={storage}>
      <div className="dashboard-stack" style={{ gap: 0, height: "100dvh" }}>
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", flexShrink: "0" }}>
          <ThemeControls />
          <SdkButton onClick={() => setGeneration(generation + 1)}>Remount workbenches</SdkButton>
        </div>
        <div style={{ flex: "1", minHeight: 0 }}>
          <MultipleWorkbenches key={generation} height="full" />
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};

export const InheritedTheme: Story = {
  id: "pstdio-workbench-reference-core-api-multiple-workbenches--inherited-theme",
  render: () => <InheritedThemeExample />,
};
