/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import {
  createFileInputController,
  FileInput,
  FileInputDropzone,
  FileInputItem,
  FileInputItemRemove,
  FileInputList,
  FileInputTrigger,
} from "@ui-sdk/react/file-input";
import { FileText, Paperclip, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { BrowserModal } from "../../components/browser-modal";
import { IconButton, IconButtonTooltip } from "../../components/icon-button";
import { row, stack } from "../../components/layout";

const nameOf = (path: string) => path.split("/").at(-1) ?? path;
const localChoice = "local-file-picker";
const list = css(row, { padding: 0, margin: 0, listStyle: "none", gap: "var(--pstdio-space-xs)" });
const chip = css(row, {
  flexWrap: "nowrap",
  minInlineSize: 0,
  border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  borderRadius: "var(--ui-radius)",
  paddingInlineStart: "var(--pstdio-space-xs)",
  "& > span": { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  "& > button": { flex: "none" },
});

const dropzone = css(stack, {
  alignItems: "stretch",
  padding: 0,
  border: 0,
  color: "inherit",
  font: "inherit",
  textAlign: "start",
  "&[data-dragging]": {
    outline: "var(--pstdio-focus-width) solid var(--ui-ring)",
    outlineOffset: "var(--pstdio-focus-inset)",
  },
  '& > :is([data-slot="file-input-trigger"], :has(> [data-slot="file-input-trigger"]))': {
    marginBlockStart: 0,
  },
});

interface LocalFiles {
  value: File[];
  onChange: (value: File[]) => void;
  accept?: string;
  multiple?: boolean;
  required?: boolean;
}

interface WorkspaceFiles {
  paths: readonly string[];
  value: readonly string[];
  onChange: (value: string[]) => void;
}

export interface FileSelectorProps {
  id?: string;
  label?: string;
  compact?: boolean;
  disabled?: boolean;
  local?: LocalFiles;
  workspace?: WorkspaceFiles;
  children?: (parts: { trigger: ReactNode; selection: ReactNode }) => ReactNode;
}

export const FileSelector = ({
  id,
  label = "Choose files",
  compact,
  disabled,
  local,
  workspace,
  children,
}: FileSelectorProps) => {
  const [controller] = useState(createFileInputController);
  const [open, setOpen] = useState(false);
  const icon = <Paperclip aria-hidden="true" />;
  const detail = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : undefined);
  const trigger = workspace ? (
    <BrowserModal
      title="Attach files"
      open={open && !disabled}
      onOpenChange={setOpen}
      trigger={{
        label,
        render: (
          <IconButton
            aria-label={label}
            id={id}
            disabled={disabled}
            className={compact ? "pstdio-action-quiet" : undefined}
          >
            {icon}
            {!compact && label}
          </IconButton>
        ),
      }}
      searchLabel="Search workspace files"
      emptyMessage="No matching files."
      groups={[
        {
          label: "Workspace files",
          items: workspace.paths
            .filter((path) => !workspace.value.includes(path))
            .map((path) => ({
              id: `file:${path}`,
              label: nameOf(path),
              detail: detail(path),
              keywords: [path],
              icon: <FileText aria-hidden="true" />,
            })),
        },
        ...(local
          ? [
              {
                label: "This device",
                items: [
                  {
                    id: localChoice,
                    label: "Choose files from this device",
                    icon,
                  },
                ],
              },
            ]
          : []),
      ]}
      onSelect={(item) => {
        if (item.id === localChoice && local) controller.open();
        else workspace.onChange([...workspace.value, item.id.slice("file:".length)]);
      }}
    />
  ) : (
    local && (
      <FileInputTrigger
        id={id}
        type="button"
        aria-label={label}
        className={compact ? "pstdio-action-quiet" : undefined}
      >
        {icon}
        {!compact && label}
      </FileInputTrigger>
    )
  );

  const selection = (
    <>
      {!!workspace?.value.length && (
        <ul aria-label="Workspace attachments" css={list}>
          {workspace.value.map((path) => (
            <li key={path} title={path} css={chip}>
              <FileText data-pstdio-icon="base" aria-hidden="true" />
              <span>{nameOf(path)}</span>
              <IconButton
                type="button"
                disabled={disabled}
                aria-label={`Remove ${nameOf(path)}`}
                className="pstdio-action-quiet"
                onClick={() => workspace.onChange(workspace.value.filter((file) => file !== path))}
              >
                <X aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {!!local?.value.length && (
        <FileInputList css={list} aria-label="Local attachments">
          <FileInputItem
            css={chip}
            render={(props, { file }) => (
              <div {...props} title={file.name}>
                <FileText data-pstdio-icon="base" aria-hidden="true" />
                <span>{file.name}</span>
                <IconButtonTooltip label={`Remove ${file.name}`}>
                  <FileInputItemRemove className="pstdio-action-quiet">
                    <X aria-hidden="true" />
                  </FileInputItemRemove>
                </IconButtonTooltip>
              </div>
            )}
          />
        </FileInputList>
      )}
    </>
  );
  const control =
    compact && !workspace && trigger ? <IconButtonTooltip label={label}>{trigger}</IconButtonTooltip> : trigger;
  const content = children ? (
    children({ trigger: control, selection })
  ) : (
    <>
      {control}
      {selection}
    </>
  );

  return local ? (
    <FileInput
      css={{ maxInlineSize: "none", maxWidth: "none" }}
      controller={controller}
      value={local.value}
      onValueChange={local.onChange}
      accept={local.accept}
      multiple={local.multiple}
      required={local.required}
      disabled={disabled}
    >
      <FileInputDropzone css={dropzone}>{content}</FileInputDropzone>
    </FileInput>
  ) : (
    <div css={stack}>{content}</div>
  );
};
