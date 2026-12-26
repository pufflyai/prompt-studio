import { icons, type LucideIcon } from "lucide-react";
import { optionIcons } from "@/components/primitives/icon-options";
import { lucideIconAliases } from "./lucide-icon-aliases";
import { MessagesCircle } from "./messages-circle-icon";
import { TextPen } from "./text-pen-icon";

// Source consumers can use the same public exports as the UI build. Published
// bundles include the alias table and only Lucide's canonical icon registry.
declare const PSTDIO_LUCIDE_ICON_ALIASES: Record<string, string>;
const aliases = typeof PSTDIO_LUCIDE_ICON_ALIASES === "undefined" ? lucideIconAliases() : PSTDIO_LUCIDE_ICON_ALIASES;

const lucideName = (candidate: string) => {
  // Lucide publishes each base name in three spellings. Only unwrap once.
  if (candidate.endsWith("Icon")) return candidate.slice(0, -4);
  if (candidate.startsWith("Lucide")) return candidate.slice(6);
  return candidate;
};

const toPascalCase = (value: string) =>
  value
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join("");

export const resolveIconComponent = (name: string) => {
  const option = optionIcons.find((option) => option.value === name);
  if (option) return option.icon;
  const pascalName = toPascalCase(name);
  if (pascalName === "MessagesCircle") return MessagesCircle;
  if (pascalName === "TextPen") return TextPen;
  for (const candidate of [name, pascalName, `${pascalName}Icon`]) {
    const key = lucideName(candidate);
    const canonical = Object.hasOwn(aliases, key) ? aliases[key] : key;
    if (Object.hasOwn(icons, canonical)) return icons[canonical as keyof typeof icons] as LucideIcon;
  }
  return undefined;
};
