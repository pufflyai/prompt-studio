import { icons, ToolCase } from "lucide-react";

interface ExtensionIconProps {
  name?: string;
  size?: "xs" | "sm" | "md";
}

export const ExtensionIcon = ({ name, size = "sm" }: ExtensionIconProps) => {
  const length = { xs: 14, sm: 20, md: 24 }[size];
  if (name?.startsWith("data:image/svg+xml;base64,")) {
    return <img className="onboarding-extension-icon" src={name} width={length} height={length} alt="" />;
  }
  const key = name
    ?.replace(/Icon$/, "")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
  const Glyph = key && Object.hasOwn(icons, key) ? icons[key as keyof typeof icons] : ToolCase;
  return <Glyph size={length} aria-hidden />;
};
