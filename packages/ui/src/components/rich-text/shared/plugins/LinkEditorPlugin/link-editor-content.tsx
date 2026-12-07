import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { Check, Pencil, Trash2, X } from "lucide-react";
import type React from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import "../../../theme/markdown-editor-presentation.css";

interface LinkEditorContentProps {
  isActive: boolean;
  isLinkEditMode: boolean;
  editedLinkUrl: string;
  editedLinkUrlIsValid: boolean;
  linkUrl: string;
  href: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onEditedLinkUrlChange: (url: string) => void;
  onInputKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onClose: () => void;
  onSubmit: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

export function LinkEditorContent(props: LinkEditorContentProps) {
  const {
    isActive,
    isLinkEditMode,
    editedLinkUrl,
    editedLinkUrlIsValid,
    linkUrl,
    href,
    inputRef,
    onEditedLinkUrlChange,
    onInputKeyDown,
    onClose,
    onSubmit,
    onEdit,
    onRemove,
  } = props;

  if (!isActive) {
    return null;
  }

  if (isLinkEditMode) {
    return (
      <div className="link-editor-content pstdio-markdown-link-controls">
        <Input
          ref={inputRef}
          className="link-editor-url-field"
          data-size="sm"
          value={editedLinkUrl}
          placeholder="https://"
          aria-label="Link URL"
          aria-invalid={!editedLinkUrlIsValid}
          onChange={(event) => {
            onEditedLinkUrlChange(event.target.value);
          }}
          onKeyDown={onInputKeyDown}
        />
        <Tooltip content="Cancel">
          <Button
            data-variant="ghost"
            data-size="xs"
            aria-label="Cancel link edit"
            onMouseDown={preventFocusLoss}
            onClick={onClose}
          >
            <X size={14} aria-hidden />
          </Button>
        </Tooltip>
        <Tooltip content="Confirm">
          <Button
            data-variant="ghost"
            data-size="xs"
            aria-label="Confirm link edit"
            disabled={!editedLinkUrlIsValid}
            onMouseDown={preventFocusLoss}
            onClick={onSubmit}
          >
            <Check size={14} aria-hidden />
          </Button>
        </Tooltip>
      </div>
    );
  }

  return (
    <div className="link-editor-content pstdio-markdown-link-controls">
      <a href={href} target="_blank" rel="noopener noreferrer" className="link-editor-url-field">
        {linkUrl}
      </a>
      <Tooltip content="Edit link">
        <Button
          data-variant="ghost"
          data-size="xs"
          aria-label="Edit link"
          onMouseDown={preventFocusLoss}
          onClick={onEdit}
        >
          <Pencil size={14} aria-hidden />
        </Button>
      </Tooltip>
      <Tooltip content="Remove link">
        <Button
          data-variant="ghost"
          className="pstdio-markdown-link-remove"
          data-size="xs"
          aria-label="Remove link"
          onMouseDown={preventFocusLoss}
          onClick={onRemove}
        >
          <Trash2 size={14} aria-hidden />
        </Button>
      </Tooltip>
    </div>
  );
}

function preventFocusLoss(event: React.MouseEvent) {
  event.preventDefault();
}
