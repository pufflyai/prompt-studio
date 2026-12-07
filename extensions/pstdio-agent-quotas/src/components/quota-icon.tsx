import { icons } from "lucide-react";

export const QuotaIcon = ({ name, size = 16 }: { name: string; size?: number }) => {
  if (name.startsWith("data:image/svg+xml;base64,")) {
    return <img src={name} width={size} height={size} alt="" />;
  }
  const key = name
    .replace(/Icon$/, "")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
  const Icon = Object.hasOwn(icons, key) ? icons[key as keyof typeof icons] : undefined;
  return Icon ? <Icon size={size} aria-hidden /> : null;
};
