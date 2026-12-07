import { spacing } from "../../theme/primitives/sizes";

export const documentPadding = (padding: string | undefined, inset = true) => {
  if (padding === undefined) return inset ? "var(--pstdio-space-lg)" : undefined;
  if (Object.hasOwn(spacing, padding)) return spacing[padding as keyof typeof spacing].value;
  if (/^\d+(?:\.\d+)?$/.test(padding)) return `calc(var(--pstdio-space-2xs) * ${padding})`;
  return padding;
};
