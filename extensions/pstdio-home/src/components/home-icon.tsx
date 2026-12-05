import { resolveIconComponent } from "@pstdio/ui";

export const HomeIcon = ({ name, size = 16 }: { name: string; size?: number }) => {
  if (name.startsWith("data:image/svg+xml;base64,")) return <img src={name} width={size} height={size} alt="" />;
  const Glyph = resolveIconComponent(name);
  return Glyph ? <Glyph width={size} height={size} aria-hidden="true" /> : null;
};
