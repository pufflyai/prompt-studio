export interface FileIconThemeFont {
  fontFamily: string;
  src: { url: string; format?: string }[];
  weight?: string;
  style?: string;
}

export interface FileIconThemeDefinition {
  fontCharacter?: string;
  fontColor?: string;
  fontId?: string;
}

export interface FileIconThemePreferenceOption {
  id: string;
  /** Historical choices supplied by the registering owner; discovery keeps one canonical option. */
  aliases?: readonly string[];
  title?: string;
  definitions: Record<string, unknown>;
  fileExtensions: Record<string, string>;
  fileNames: Record<string, string>;
  defaults: { file?: string; folder?: string };
  fonts: FileIconThemeFont[];
}

// VS Code matches the longest compound extension first ("d.ts" before "ts").
const extensionCandidates = (filename: string) => {
  const parts = filename.toLowerCase().split(".");
  const candidates: string[] = [];
  for (let i = 1; i < parts.length; i += 1) candidates.push(parts.slice(i).join("."));
  return candidates;
};

const resolveDefinitionKey = (theme: FileIconThemePreferenceOption, filename: string, isDirectory: boolean) => {
  if (isDirectory) return theme.defaults.folder;

  const name = filename.split(/[\\/]/).at(-1)?.toLowerCase() ?? "";
  const named = Object.hasOwn(theme.fileNames, name) ? theme.fileNames[name] : undefined;
  if (named) return named;

  for (const candidate of extensionCandidates(name)) {
    const match = Object.hasOwn(theme.fileExtensions, candidate) ? theme.fileExtensions[candidate] : undefined;
    if (match) return match;
  }

  return theme.defaults.file;
};

const fontFamilyForDefinition = (theme: FileIconThemePreferenceOption, definition: FileIconThemeDefinition) => {
  if (definition.fontId) {
    const matched = theme.fonts.find((font) => font.fontFamily === `${theme.id}-${definition.fontId}`);
    if (matched) return matched.fontFamily;
  }
  return theme.fonts[0]?.fontFamily;
};

export interface ResolvedFileIconGlyph {
  fontFamily: string;
  fontCharacter: string;
  fontColor?: string;
}

// VS Code icon themes store the glyph as a CSS escape ("\\E023"); decode it to the real code point.
const decodeFontCharacter = (value: string) => {
  const match = /^\\([0-9a-fA-F]+)$/.exec(value);
  if (!match) return value;
  const codePoint = Number.parseInt(match[1], 16);
  return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : undefined;
};

export const resolveFileIconGlyph = (
  theme: FileIconThemePreferenceOption | undefined,
  filename: string,
  isDirectory = false,
): ResolvedFileIconGlyph | undefined => {
  if (!theme) return undefined;

  const key = resolveDefinitionKey(theme, filename, isDirectory);
  if (!key || !Object.hasOwn(theme.definitions, key)) return undefined;

  const definition = theme.definitions[key] as FileIconThemeDefinition | undefined;
  if (!definition?.fontCharacter) return undefined;

  const fontFamily = fontFamilyForDefinition(theme, definition);
  const fontCharacter = decodeFontCharacter(definition.fontCharacter);
  if (!fontFamily || !fontCharacter) return undefined;

  return {
    fontFamily,
    fontCharacter,
    fontColor: definition.fontColor,
  };
};
