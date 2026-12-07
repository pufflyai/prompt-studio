import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Circle,
  File,
  Folder,
  Menu,
  Plus,
  Search,
  Settings,
  X,
} from "lucide-react";
import { type FileIconThemePreferenceOption, resolveFileIconGlyph } from "pstdio-theme";
import { createContext, type ElementType, type ReactNode, useContext } from "react";

export { type FileIconThemePreferenceOption, resolveFileIconGlyph } from "pstdio-theme";

const defaults = {
  arrowDown: ArrowDown,
  arrowUp: ArrowUp,
  check: Check,
  chevronDown: ChevronDown,
  file: File,
  folder: Folder,
  menu: Menu,
  plus: Plus,
  search: Search,
  settings: Settings,
  close: X,
};
export type IconName = keyof typeof defaults | (string & {});
export type IconGlyph = ElementType<{ "aria-hidden"?: boolean; strokeWidth?: string | number }>;
export interface IconTheme {
  fileIconTheme?: FileIconThemePreferenceOption;
  glyphs?: Readonly<Record<string, IconGlyph>>;
  files?: Readonly<Record<string, string>>;
  extensions?: Readonly<Record<string, string>>;
  folder?: string;
}

const Theme = createContext<IconTheme>({});
export const IconThemeProvider = ({ theme, children }: { theme: IconTheme; children: ReactNode }) => (
  <Theme.Provider value={theme}>{children}</Theme.Provider>
);

export interface IconProps {
  name: IconName;
  label?: string;
  size?: "small" | "base" | "large";
  tone?: "muted" | "primary" | "success" | "warning" | "danger";
  className?: string;
}

export const Icon = ({ name, label, size = "base", tone, className }: IconProps) => {
  const { glyphs } = useContext(Theme);
  const Glyph = glyphs?.[name] ?? (Object.hasOwn(defaults, name) ? defaults[name as keyof typeof defaults] : Circle);
  return (
    <span
      className={className ? `pstdio-icon ${className}` : "pstdio-icon"}
      data-pstdio-icon={size}
      data-tone={tone}
      role="img"
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <Glyph aria-hidden strokeWidth="var(--pstdio-icon-stroke-width)" />
    </span>
  );
};

export const resolveFileIconName = (theme: IconTheme, path: string, directory = false): string => {
  if (directory) return theme.folder ?? "folder";
  const name = path.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  if (theme.files && Object.hasOwn(theme.files, name)) return theme.files[name];
  for (let dot = name.indexOf("."); dot >= 0; dot = name.indexOf(".", dot + 1)) {
    const extension = name.slice(dot + 1);
    if (theme.extensions && Object.hasOwn(theme.extensions, extension)) return theme.extensions[extension];
  }
  return "file";
};

export const FileIcon = ({
  path,
  directory,
  ...props
}: Omit<IconProps, "name"> & { path: string; directory?: boolean }) => {
  const theme = useContext(Theme);
  const glyph = resolveFileIconGlyph(theme.fileIconTheme, path, directory);
  if (!glyph) return <Icon {...props} name={resolveFileIconName(theme, path, directory)} />;
  return (
    <span
      role="img"
      aria-label={props.label}
      aria-hidden={!props.label}
      className={props.className ? `pstdio-icon pstdio-file-glyph ${props.className}` : "pstdio-icon pstdio-file-glyph"}
      data-pstdio-icon={props.size ?? "base"}
      data-tone={props.tone}
      style={{ fontFamily: glyph.fontFamily, color: glyph.fontColor }}
    >
      {glyph.fontCharacter}
    </span>
  );
};
