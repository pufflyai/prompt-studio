import { Button } from "@ui-sdk/react/button";
import { CircleAlert, CircleCheck, Clock3, LoaderCircle, Paperclip } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AttachmentChip } from "@/components/overlays/attachment-chip";
import type { FileUploadValue } from "../param-editor.types";
import { ParamEditorControlItem } from "../param-editor-control-item";
import { createFileUploadValues, getFileUploadSummary } from "./file-upload-value";
import "./param-editor-controls.css";

interface FileUploadInputProps {
  id: string;
  name: string;
  description?: string;
  defaultValue: FileUploadValue[];
  accept?: string;
  multiple?: boolean;
  uploadLabel?: string;
  onChange: (id: string, value: FileUploadValue[]) => void;
  readOnly?: boolean;
  presentation?: "stacked" | "horizontal";
}

const statusIcons = { queued: Clock3, complete: CircleCheck, error: CircleAlert };

const UploadStatus = (props: { values: FileUploadValue[] }) => {
  const { values } = props;
  const summary = getFileUploadSummary(values);
  if (summary.state === "empty") return null;

  const noun = summary.count === 1 ? "file" : "files";
  const labels = {
    queued: `${summary.count.toString()} ${noun} queued`,
    uploading: `Uploading ${summary.count.toString()} ${noun}`,
    complete: `${summary.count.toString()} ${noun} uploaded`,
    error: `${summary.count.toString()} ${noun} failed`,
    empty: "",
  };
  const Icon = summary.state === "uploading" ? LoaderCircle : statusIcons[summary.state];

  return (
    <div
      className="pstdio-flex"
      role="status"
      style={{
        alignItems: "center",
        gap: "var(--pstdio-space-xs)",
        color: summary.state === "error" ? "var(--pstdio-fg-error)" : "var(--ui-muted-foreground)",
      }}
    >
      <Icon
        size={12}
        className={summary.state === "uploading" ? "pstdio-param-upload-spinner" : undefined}
        aria-hidden
      />
      <span style={{ fontSize: "var(--pstdio-font-caption)", fontWeight: 500 }}>{labels[summary.state]}</span>
    </div>
  );
};

const UploadQueue = (props: { readOnly?: boolean; values: FileUploadValue[]; onRemove: (valueId: string) => void }) => {
  const { readOnly, values, onRemove } = props;
  if (values.length === 0) return null;

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0 }}>
      <UploadStatus values={values} />
      <div className="pstdio-row" style={{ flexWrap: "wrap", gap: "var(--pstdio-space-2xs)" }}>
        {values.map((value) => (
          <AttachmentChip
            key={value.id}
            file={value.file}
            disabled={readOnly}
            removeLabel={`Remove ${value.file.name}`}
            onRemove={() => onRemove(value.id)}
          />
        ))}
      </div>
    </div>
  );
};

export const FileUploadInput = (props: FileUploadInputProps) => {
  const {
    id,
    name,
    description,
    defaultValue,
    accept,
    multiple = true,
    uploadLabel = "Attach files",
    onChange,
    readOnly,
    presentation = "stacked",
  } = props;
  const [values, setValues] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValues(defaultValue);
  }, [defaultValue]);

  const commit = (next: FileUploadValue[]) => {
    setValues(next);
    onChange(id, next);
  };
  const remove = (valueId: string) => commit(values.filter((value) => value.id !== valueId));
  const button = readOnly ? null : (
    <Button data-size="xs" data-variant="ghost" style={{ flexShrink: 0 }} onClick={() => inputRef.current?.click()}>
      <Paperclip size={14} aria-hidden />
      {uploadLabel}
    </Button>
  );
  const input = (
    <input
      ref={inputRef}
      hidden
      type="file"
      accept={accept}
      multiple={multiple}
      onChange={(event) => {
        commit(createFileUploadValues(Array.from(event.currentTarget.files ?? []), values, multiple));
        event.currentTarget.value = "";
      }}
    />
  );

  if (presentation === "horizontal") {
    return (
      <div
        className="pstdio-flex"
        style={{ alignItems: "center", gap: "var(--pstdio-space-lg)", minWidth: 0, width: "100%" }}
      >
        {input}
        {button}
        <UploadQueue readOnly={readOnly} values={values} onRemove={remove} />
      </div>
    );
  }

  return (
    <ParamEditorControlItem name={name} description={description} orientation="stacked">
      <div className="pstdio-stack" style={{ alignItems: "start", gap: "var(--pstdio-space-md)", minWidth: 0 }}>
        {input}
        {button}
        <UploadQueue readOnly={readOnly} values={values} onRemove={remove} />
      </div>
    </ParamEditorControlItem>
  );
};
