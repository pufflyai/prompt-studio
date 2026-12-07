import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { type ComponentProps, useRef, useState } from "react";
import type { Command, RegisteredCommand } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { CommandParamsDialog } from "./command-params-dialog";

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
    <div
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-lg)", alignItems: "flex-start", padding: "var(--pstdio-space-2xl)" }}
    >
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
          {request?.label}
        </p>
        <p style={{ color: "var(--ui-muted-foreground)" }}>
          The workbench builds the form from the command's parameter schema.
        </p>
      </div>
      <SdkButton data-size="sm" onClick={() => setOpen(true)}>
        Open parameter form
      </SdkButton>
      <CommandParamsDialog
        {...props}
        request={open ? request : null}
        onClose={() => {
          setOpen(false);
          onClose();
        }}
      />
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Commands/Command parameters",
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
        <div style={{ minHeight: "180px" }}>
          <Story />
        </div>
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof CommandParamsDialog>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const NumberParameter: Story = {
  id: "pstdio-workbench-guides-command-parameters--number-parameter",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Bump lab counter",
      record: bumpCounterCommand,
    },
  },
};
export const RefineTicket: Story = {
  id: "pstdio-workbench-guides-command-parameters--refine-ticket",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Refine ticket",
      record: refineTicketCommand,
    },
  },
};
export const EveryControl: Story = {
  id: "pstdio-workbench-guides-command-parameters--every-control",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: {
      label: "Run with every param type",
      record: everyControlCommand,
    },
  },
};
export const FilesParameter: Story = {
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
export const DependentOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--dependent-options",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: dynamicRequest,
    executeOptionCommand: async (_id, args) => [
      { id: args.region === "eu" ? "de" : "en", name: args.region === "eu" ? "German" : "English" },
    ],
  },
};
export const LoadingOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--loading-options",
  ...DependentOptions,
  args: { request: dynamicRequest, executeOptionCommand: () => new Promise(() => {}) },
};
export const FailedOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--failed-options",
  ...DependentOptions,
  args: {
    request: dynamicRequest,
    executeOptionCommand: async () => {
      throw new Error("Could not load locales.");
    },
  },
};
export const EmptyOptions: Story = {
  id: "pstdio-workbench-guides-command-parameters--empty-options",
  ...DependentOptions,
  args: { request: dynamicRequest, executeOptionCommand: async () => [] },
};
// The planner's "Implement ticket": when the ticket cannot start, Run keeps the dialog open
// and shows the command's reason above the actions.
const runAttemptCommand = registerCommand({
  id: "pstdio-planner.run-attempt",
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
export const RunFailed: Story = {
  id: "pstdio-workbench-guides-command-parameters--run-failed",
  render: (args) => <CommandParameterExample {...args} />,
  args: {
    request: { label: "Implement ticket", record: runAttemptCommand },
    onRun: async () => {
      throw new Error("PS-458 can't start: it waits on PS-457, which is not done and has no attempt to build on.");
    },
  },
};

const renameNoteCommand = registerCommand({
  id: "preview.note.rename",
  label: "Rename note",
  params: { title: { type: "text", label: "Title", required: true } },
  resourceMutation: { kind: "rename", resourceType: "note", idParam: "noteId", labelParam: "title" },
});

export const RenameNoteWithPendingSave: Story = {
  render: (args) => {
    const [title, setTitle] = useState("Meeting notes");
    const [pending, setPending] = useState(false);
    const finish = useRef<(() => void) | undefined>(undefined);
    return (
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xl)" }}>
        <p>{title}</p>
        {pending ? (
          <SdkButton
            onClick={() => {
              finish.current?.();
              setPending(false);
            }}
          >
            Confirm save
          </SdkButton>
        ) : null}
        <CommandParameterExample
          {...args}
          request={{
            label: "Rename note",
            record: renameNoteCommand,
            submitLabel: "Rename",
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
      </div>
    );
  },
};
