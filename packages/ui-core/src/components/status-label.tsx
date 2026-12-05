/** @jsxImportSource @emotion/react */
const signals = {
  neutral: "var(--ui-muted-foreground)",
  info: "var(--pstdio-fg-info)",
  review: "var(--pstdio-fg-review)",
  success: "var(--pstdio-fg-success)",
  danger: "var(--pstdio-fg-error)",
};

export type Signal = keyof typeof signals;

export const signalColor = (tone: Signal) => signals[tone];

export const StatusLabel = ({ label, tone }: { label: string; tone: Signal }) => (
  <span
    css={{
      display: "inline-flex",
      alignItems: "center",
      alignSelf: "start",
      paddingInline: "var(--pstdio-space-sm)",
      minBlockSize: "var(--pstdio-icon-size)",
      borderRadius: "var(--ui-radius)",
      backgroundColor: `color-mix(in srgb, ${signals[tone]} 14%, var(--ui-background))`,
      color: signals[tone],
      whiteSpace: "nowrap",
      fontSize: "var(--pstdio-font-caption)",
      fontWeight: "var(--pstdio-font-medium)",
    }}
  >
    {label}
  </span>
);
