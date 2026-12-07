import type { ComponentType, CSSProperties, HTMLAttributes } from "react";
// Package-relative on purpose: every host that resolves `@pstdio/ui` from source
// would otherwise need its own `$fonts` alias.
import generatedGlyphStyles from "../../../public/font/css/prompt-studio-icons.css?raw";
import "./glyph-icon.css";

// The generated stylesheet is the source of truth for glyph codepoints; reading
// them here keeps `@pstdio/ui` from bundling its legacy @font-face formats.
const GLYPH_RULE = /\.icon-([\w-]+)::before\s*\{\s*content:\s*"(\\[0-9a-f]+)"/g;

const glyphContent = new Map(
  Array.from(generatedGlyphStyles.matchAll(GLYPH_RULE), ([, name, content]) => [name, content]),
);

type GlyphIconProps = Omit<HTMLAttributes<HTMLSpanElement>, "children">;

export interface GlyphIconOptions {
  /**
   * Optical size relative to a round glyph. Every glyph is normalised to the same
   * ink box, so square marks such as the level bars need trimming to carry the
   * same visual weight as the status rings.
   */
  scale?: number;
}

/**
 * Builds a component for one `prompt-studio-icons` glyph so lucide icons and
 * font glyphs share a single component type in the icon registry.
 */
export const createGlyphIcon = (glyph: string, options: GlyphIconOptions = {}): ComponentType<GlyphIconProps> => {
  const GlyphIcon = ({ style, ...props }: GlyphIconProps) => (
    <span
      aria-hidden
      {...props}
      data-pstdio-glyph=""
      style={
        {
          "--glyph-content": `"${glyphContent.get(glyph) ?? ""}"`,
          "--glyph-size": `${(89.5 * (options.scale ?? 1)).toFixed(1)}cqmin`,
          ...style,
        } as CSSProperties
      }
    />
  );

  GlyphIcon.displayName = `GlyphIcon(${glyph})`;
  return GlyphIcon;
};
