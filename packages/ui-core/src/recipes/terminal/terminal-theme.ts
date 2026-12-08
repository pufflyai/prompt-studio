import type { ITheme } from "@xterm/xterm";
import type { ResolvedTheme } from "../../theme";

const palettes = {
  light: {
    background: "#f4f4f5",
    foreground: "#171717",
    cursor: "#171717",
    cursorAccent: "#000000",
    selectionBackground: "#d4d4d8",
    black: "#27272a",
    red: "#dc2626",
    green: "#16a34a",
    yellow: "#ca8a04",
    blue: "#2563eb",
    magenta: "#c026d3",
    cyan: "#0891b2",
    white: "#e4e4e7",
    brightBlack: "#52525b",
    brightRed: "#ef4444",
    brightGreen: "#22c55e",
    brightYellow: "#eab308",
    brightBlue: "#3b82f6",
    brightMagenta: "#d946ef",
    brightCyan: "#06b6d4",
    brightWhite: "#fafafa",
  },
  dark: {
    background: "#0a0a0a",
    foreground: "#fafafa",
    cursor: "#fafafa",
    cursorAccent: "#000000",
    selectionBackground: "#3f3f46",
    black: "#27272a",
    red: "#f87171",
    green: "#4ade80",
    yellow: "#facc15",
    blue: "#60a5fa",
    magenta: "#e879f9",
    cyan: "#22d3ee",
    white: "#e4e4e7",
    brightBlack: "#52525b",
    brightRed: "#fca5a5",
    brightGreen: "#86efac",
    brightYellow: "#fde047",
    brightBlue: "#93c5fd",
    brightMagenta: "#f0abfc",
    brightCyan: "#67e8f9",
    brightWhite: "#fafafa",
  },
};

export const terminalTheme = (preference: Pick<ResolvedTheme, "mode" | "tokens">) => {
  const tokens = preference.tokens;
  const theme: ITheme = { ...palettes[preference.mode] };
  const foreground = tokens["colors.vscode.terminal.foreground"] ?? tokens["colors.fg"];
  const background = tokens["colors.vscode.terminal.background"] ?? tokens["colors.bg"];
  const colors = {
    background,
    foreground,
    cursor: tokens["colors.vscode.terminalCursor.foreground"] ?? foreground,
    cursorAccent: tokens["colors.vscode.terminalCursor.background"] ?? background,
    selectionBackground: tokens["colors.vscode.terminal.selectionBackground"],
    selectionForeground: tokens["colors.vscode.terminal.selectionForeground"],
  };
  for (const name of Object.keys(colors) as (keyof typeof colors)[]) {
    const value = colors[name];
    if (value) theme[name] = value;
  }
  for (const name of ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const) {
    const ansiName = `${name[0].toUpperCase()}${name.slice(1)}` as Capitalize<typeof name>;
    const normal = tokens[`colors.vscode.terminal.ansi${ansiName}`];
    const bright = tokens[`colors.vscode.terminal.ansiBright${ansiName}`];
    if (normal) theme[name] = normal;
    if (bright) theme[`bright${ansiName}`] = bright;
  }
  return theme;
};
