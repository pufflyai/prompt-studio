import { createLucideIcon, icons, Timer } from "lucide-react";

const customIcons = {
  Clock: Timer,
  MessagesCircle: createLucideIcon("MessagesCircle", [
    [
      "path",
      {
        d: "M15.5 9a6.5 6.5 0 0 1-6.5 6.5 6.4 6.4 0 0 1-3-.7L2 16l1.2-4A6.4 6.4 0 0 1 2.5 9a6.5 6.5 0 0 1 13 0Z",
        key: "front",
      },
    ],
    ["path", { d: "M17 8.8a6.5 6.5 0 0 1 3.8 9.2L22 22l-4-1.2a6.5 6.5 0 0 1-9.2-3.8", key: "back" }],
  ]),
};

export const HomeIcon = ({ name, size = 16 }: { name: string; size?: number }) => {
  if (name.startsWith("data:image/svg+xml;base64,")) return <img src={name} width={size} height={size} alt="" />;
  const key = name
    .replace(/Icon$/, "")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
  const custom = Object.hasOwn(customIcons, key) ? customIcons[key as keyof typeof customIcons] : undefined;
  const Glyph = custom ?? (Object.hasOwn(icons, key) ? icons[key as keyof typeof icons] : undefined);
  return Glyph ? <Glyph width={size} height={size} aria-hidden /> : null;
};
