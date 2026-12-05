import type { ReactNode } from "react";

export interface TagEditorValue {
  id: string;
  name: string;
  color: string;
  icon?: string | null;
  actions?: string[];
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
}

export interface TagEditorProps {
  title: string;
  onTitleChange?: (title: string) => void;
  values: readonly TagEditorValue[];
  onValuesChange: (values: TagEditorValue[]) => void;
  colors: readonly TagEditorColor[];
  icons?: readonly TagEditorIcon[];
  actions?: readonly TagEditorAction[];
  actionsLabel?: string;
  defaultValue?: { id: string | null; onChange: (id: string) => void };
  addLabel?: string;
  addName?: string;
  readOnly?: boolean;
  headerActions?: ReactNode;
}
