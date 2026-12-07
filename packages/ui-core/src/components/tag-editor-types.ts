import type { ReactNode } from "react";

export interface TagEditorValue {
  id: string;
  name: string;
  color: string;
  icon?: string | null;
  actions?: string[];
  isDefault?: boolean;
}

export interface TagEditorColor {
  id: string;
  label: string;
  color: string;
}

export interface TagEditorIcon {
  id: string;
  label: string;
  icon: ReactNode;
}

export interface TagEditorAction {
  id: string;
  label: string;
  icon?: ReactNode;
}

export interface TagEditorProps {
  title?: string;
  description?: string;
  hasChanges?: boolean;
  disabled?: boolean;
  framed?: boolean;
  showColumnHeaders?: boolean;
  valueColumnLabel?: string;
  container?: HTMLElement | null;
  className?: string;
  emptyIcon?: Omit<TagEditorIcon, "id">;
  onTitleChange?: (title: string) => void;
  values: readonly TagEditorValue[];
  onValuesChange: (values: TagEditorValue[]) => void;
  colors: readonly TagEditorColor[];
  icons?: readonly TagEditorIcon[];
  actions?: readonly TagEditorAction[];
  actionsLabel?: string;
  defaultValue?: { id: string | null; label?: string; onChange: (id: string) => void };
  addLabel?: string;
  addName?: string;
  createValue?: (name: string) => TagEditorValue;
  initiallyEditingId?: string;
  onDeleteValue?: (value: TagEditorValue) => void;
  deleteTitle?: string;
  deleteLabel?: string;
  deleteDescription?: (value: TagEditorValue) => string;
  readOnly?: boolean;
  headerActions?: ReactNode;
}
