import { resolveIconComponent } from "@pstdio/ui";
import { ToolCase } from "lucide-react";

interface ExtensionIconProps {
  name?: string;
  size?: "xs" | "sm" | "md";
}

const extensionIconSizes = { xs: 14, sm: 20, md: 24 } as const;

export const ExtensionIcon = ({ name, size = "sm" }: ExtensionIconProps) => {
  const dimension = extensionIconSizes[size];
  if (name?.startsWith("data:image/svg+xml;base64,")) {
    return <img src={name} alt="" width={dimension} height={dimension} />;
  }
  const Glyph = (name && resolveIconComponent(name)) || ToolCase;
  return <Glyph aria-hidden="true" style={{ width: dimension, height: dimension }} />;
};
