import { Box, Button, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { type ComponentProps, useRef, useState } from "react";
import type { Command, RegisteredCommand } from "../../../model/index";
import { CommandParamsDialog } from "../../../shell/command-palette/command-params-dialog";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { frame, variants } from "../../example-frame";
import * as CommandConfirmationDialogExamples from "./command-confirmation-dialog.examples";
import * as CommandPaletteShortcutsExamples from "./command-palette-shortcuts.examples";
import * as CommandResourceOptionsExamples from "./command-resource-options.examples";
import * as RendererCreateDialogExamples from "./renderer-create-dialog.examples";
import * as ResourceSearchExamples from "./resource-search.examples";

const registerCommand = (command: Command) =>
  ({
    command,
    handler: { execute: () => undefined },
    ownerId: "preview",
    priority: 0,
    source: "module",
  }) satisfies RegisteredCommand;
const bumpCounterCommand = registerCommand({
  id: "extension-lab.counter.bump",
  label: "Bump lab counter",
  params: {
    amount: {
      type: "number",
      label: "Amount",
      defaultValue: 1,
    },
  },
});
// The planner's "Refine ticket" shape: a template picker plus free-form context,
// the two fields that used to be hand-rolled beside the editor-rendered ones.
const refineTicketCommand = registerCommand({
  id: "pstdio-planner.refine-ticket",
  label: "Refine ticket",
  description: "Research the ticket and expand it with implementation detail.",
  params: {
    template: {
      type: "template",
      label: "Template",
      required: false,
      options: [
        { label: "Proposal", value: "proposal", icon: "FileText" },
        { label: "Bug report", value: "bug-report", icon: "FileText" },
      ],
    },
    context: { type: "longtext", label: "Additional context", required: false },
  },
});
const everyControlCommand = registerCommand({
  id: "preview.every-param",
  label: "Run with every param type",
  params: {
    title: { type: "text", label: "Title", required: true },
    mode: {
      type: "select",
      label: "Mode",
      defaultValue: "worktree",
      options: [
        { label: "Worktree", value: "worktree", icon: "GitFork" },
        { label: "Current branch", value: "current_branch", icon: "GitBranch" },
      ],
    },
    labels: {
      type: "multi-select",
      label: "Labels",
      options: [
        { label: "Bug", value: "bug" },
        { label: "Feature", value: "feature" },
      ],
    },
    attempts: { type: "number", label: "Attempts", defaultValue: 2 },
    draft: { type: "boolean", label: "Open as draft" },
    notes: { type: "longtext", label: "Notes" },
  },
});
const filesCommand = registerCommand({
  id: "preview.files-param",
  label: "Import data files",
  params: {
    files: {
      type: "files",
      label: "Data files",
      description: "Choose one or more CSV files to import.",
      required: true,
      multiple: true,
      accept: ".csv",
    },
  },
});
const CommandParameterExample = (props: ComponentProps<typeof CommandParamsDialog>) => {
  const { onClose, request } = props;
  const [open, setOpen] = useState(false);
  return (
    <Stack align="flex-start" gap="sm" p="lg">
      <Stack gap="xs">
        <Text textStyle="heading/S/semibold">{request?.label}</Text>
        <Text color="fg.muted">The workbench builds the form from the command's parameter schema.</Text>
      </Stack>
      <Button size="sm" onClick={() => setOpen(true)}>
        Open parameter form
      </Button>
      <CommandParamsDialog
        {...props}
        request={open ? request : null}
        onClose={() => {
          setOpen(false);
          onClose();
        }}
      />
    </Stack>
  );
};
const meta = {
  component: CommandParamsDialog,
  description:
    "Command parameter schemas in @pstdio/sdk/extensions describe input fields. The host renders the form, validates it, and passes normalized values to the command.",
  args: {
    onClose: () => {},
    onRun: async () => {},
  },
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Box minH="180px">
          <Story />
        </Box>
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof CommandParamsDialog>;

type Story = CanvasFrame<typeof meta>;
const NumberParameterState: Story = {
  id: "pstdio-workbench-guides-command-parameters--number-parameter",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Bump lab counter",
      record: bumpCounterCommand,
    },
  },
};
const RefineTicket: Story = {
  id: "pstdio-workbench-guides-command-parameters--refine-ticket",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Refine ticket",
      record: refineTicketCommand,
    },
  },
};
const EveryControl: Story = {
  id: "pstdio-workbench-guides-command-parameters--every-control",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Run with every param type",
      record: everyControlCommand,
    },
  },
};
const FilesParameter: Story = {
  id: "pstdio-workbench-guides-command-parameters--files-parameter",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Import data files",
      record: filesCommand,
    },
  },
};
const dynamicRequest = {
  label: "Run experiment",
  record: {
    command: {
      id: "run",
      label: "Run experiment",
      params: {
        region: {
          type: "select",
          label: "Region",
          defaultValue: "eu",
          options: [
            { value: "eu", label: "Europe" },
            { value: "us", label: "United States" },
          ],
        },
        locale: {
          type: "select",
          label: "Locale",
          required: true,
          options: {
            commandId: "locales",
            valueField: "id",
            labelField: "name",
            params: { region: { kind: "param-value", key: "region" } },
          },
        },
      },
    },
  },
};
const DependentOptionsState: Story = {
  id: "pstdio-workbench-guides-command-parameters--dependent-options",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: dynamicRequest,
    executeOptionCommand: async (_id, args) => [
      { id: args.region === "eu" ? "de" : "en", name: args.region === "eu" ? "German" : "English" },
    ],
  },
};
const LoadingOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--loading-options",
  ...DependentOptionsState,
  args: { request: dynamicRequest, executeOptionCommand: () => new Promise(() => {}) },
};
const FailedOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--failed-options",
  ...DependentOptionsState,
  args: {
    request: dynamicRequest,
    executeOptionCommand: async () => {
      throw new Error("Could not load locales.");
    },
  },
};
const EmptyOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--empty-options",
  ...DependentOptionsState,
  args: { request: dynamicRequest, executeOptionCommand: async () => [] },
};
// The planner's "Implement ticket": when work cannot start, Run keeps the dialog open
// and shows the command's reason above the actions.
const startWorkCommand = registerCommand({
  id: "pstdio-planner.start-work",
  label: "Implement ticket",
  params: {
    model: {
      type: "select",
      label: "Model",
      defaultValue: "opus",
      options: [{ label: "Claude Opus", value: "opus", icon: "Cpu" }],
    },
    mode: {
      type: "select",
      label: "Mode",
      defaultValue: "worktree",
      options: [{ label: "Worktree", value: "worktree", icon: "GitFork" }],
    },
  },
});
const RunFailed: Story = {
  id: "pstdio-workbench-guides-command-parameters--run-failed",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: { label: "Implement ticket", record: startWorkCommand },
    onRun: async () => {
      throw new Error("PS-458 can't start: attach a project folder in settings first.");
    },
  },
};

const renameNoteCommand = registerCommand({
  id: "preview.note.rename",
  label: "Rename note",
  params: { title: { type: "text", label: "Title", required: true } },
  resourceMutation: { kind: "rename", resourceType: "note", idParam: "noteId", labelParam: "title" },
});

const RenameNoteWithPendingSaveState: Story = {
  args: { onClose: () => false },
  render: (args) => {
    const [title, setTitle] = useState("Meeting notes");
    const [customLabel, setCustomLabel] = useState(false);
    const [pending, setPending] = useState(false);
    const finish = useRef<(() => void) | undefined>(undefined);
    return (
      <Stack gap="sm" p="md">
        <Text>{title}</Text>
        <Button variant="outline" aria-pressed={customLabel} onClick={() => setCustomLabel((value) => !value)}>
          Use extension-provided label
        </Button>
        {pending ? (
          <Button
            onClick={() => {
              finish.current?.();
              setPending(false);
            }}
          >
            Confirm save
          </Button>
        ) : null}
        <CommandParameterExample
          {...args}
          request={{
            label: "Rename note",
            record: renameNoteCommand,
            submitLabel: customLabel ? "Enregistrer" : undefined,
            args: { title },
          }}
          onRun={({ args: values, context }) => {
            const nextTitle = (values as { title: string }).title;
            setTitle(nextTitle);
            setPending(true);
            context?.onAdmitted?.();
            return new Promise<void>((resolve) => {
              finish.current = resolve;
            });
          }}
        />
      </Stack>
    );
  },
};

export default { title: "Product/Commands/Dialogs" };

export const NumberParameter = {
  name: "Fields",
  ...variants(meta, {
    "Number parameter": NumberParameterState,
    "Refine ticket": RefineTicket,
    "Every control": EveryControl,
    "Files parameter": FilesParameter,
  }),
};

export const DependentOptions = {
  name: "Option loading",
  ...variants(meta, {
    "Dependent options": DependentOptionsState,
    "Loading options": LoadingOptions,
    "Failed options": FailedOptions,
    "Empty options": EmptyOptions,
    "Run failed": RunFailed,
  }),
};

export const RenameNoteWithPendingSave = {
  name: "Rename note with pending save",
  ...frame(meta, RenameNoteWithPendingSaveState),
};

export const DeleteSession = {
  name: "Confirmation",
  ...variants(CommandConfirmationDialogExamples.default, {
    "Delete session": CommandConfirmationDialogExamples.DeleteSession,
    "Archive queued session": CommandConfirmationDialogExamples.ArchiveQueuedSession,
    "Retry failure": CommandConfirmationDialogExamples.RetryFailure,
    "Delete file": CommandConfirmationDialogExamples.DeleteFile,
  }),
};

export const HiddenResourceDependency = {
  name: "Resource options",
  ...frame(CommandResourceOptionsExamples.default, CommandResourceOptionsExamples.HiddenResourceDependency),
};

export const SharedCreationForm = {
  name: "Create a resource",
  fullscreen: true,
  ...frame(RendererCreateDialogExamples.default, RendererCreateDialogExamples.SharedCreationForm),
};

export const FullHistory = {
  name: "Resource search",
  ...variants(ResourceSearchExamples.default, {
    "Full history": ResourceSearchExamples.FullHistory,
    Empty: ResourceSearchExamples.Empty,
    "Status indicators": ResourceSearchExamples.StatusIndicators,
    "Owner icons": ResourceSearchExamples.OwnerIcons,
  }),
};

export const AssignedShortcuts = {
  name: "Assigned shortcuts",
  ...frame(CommandPaletteShortcutsExamples.default, CommandPaletteShortcutsExamples.AssignedShortcuts),
};
