import * as lucide from "lucide-react";

// Lucide exports historical names alongside its canonical icon registry. Build
// the list from component identity so an upgrade cannot leave stale aliases.
export const lucideIconAliases = () => {
  const names = new Map<unknown, string>(Object.entries(lucide.icons).map(([name, component]) => [component, name]));
  const aliases: Record<string, string> = {};
  for (const [name, component] of Object.entries(lucide)) {
    const canonical = names.get(component);
    if (!canonical || canonical === name) continue;
    if (name.startsWith("Lucide") || name.endsWith("Icon")) continue;
    aliases[name] = canonical;
  }
  return aliases;
};
