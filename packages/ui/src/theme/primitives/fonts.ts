export const fonts = {
  display: { value: "'Playfair Display', serif" },
  brand: { value: "Onest, sans-serif" },
  heading: { value: "Onest, sans-serif" },
  label: { value: "Onest, sans-serif" },
  body: { value: "Inter, sans-serif" },
  /** Long-form document text, such as the rich text editor. Follows the body typeface unless a theme sets its own. */
  document: { value: "{fonts.body}" },
};

export const fontSizes = {
  "2xs": { value: "0.5rem" }, // 8px
  xs: { value: "0.625rem" }, // 10px
  sm: { value: "0.75rem" }, // 12px
  md: { value: "0.875rem" }, // 14px
  lg: { value: "1rem" }, // 16px
  xl: { value: "1.125rem" }, // 18px
  "2xl": { value: "1.25rem" }, // 20px
  "3xl": { value: "1.5rem" }, // 24px
  "3.5xl": { value: "1.75rem" }, // 28px
  "4xl": { value: "2.25rem" }, // 36px
  "5xl": { value: "3rem" }, // 48px
  "6xl": { value: "4.375rem" }, // 70px
  "7xl": { value: "5.25rem" }, // 84px
  /** Document text, such as the rich text editor. Themes set these with `pstdio.uiCore.document*Size`. */
  document: { value: "{fontSizes.md}" },
  "document-h1": { value: "{fontSizes.4xl}" },
  "document-h2": { value: "{fontSizes.3xl}" },
  "document-h3": { value: "{fontSizes.lg}" },
  "icon-xs": { value: "0.875rem" }, // 14px
  "icon-sm": { value: "1rem" }, // 16px
  "icon-md": { value: "1.25rem" }, // 20px
  "icon-lg": { value: "1.25rem" }, // 20px
};

export const fontWeights = {
  regular: { value: 400 },
  medium: { value: 500 },
  semibold: { value: 600 },
  bold: { value: 700 },
  /** Document headings. Themes set it with `pstdio.uiCore.documentHeadingWeight`. */
  "document-heading": { value: "{fontWeights.medium}" },
};

export const lineHeights = {
  /** Document paragraphs. Themes set it with `pstdio.uiCore.documentLineHeight`. */
  document: { value: "171%" },
};
