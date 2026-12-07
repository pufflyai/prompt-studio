/** @jsxImportSource @emotion/react */
import "@ui-sdk/core/web.css";
import "@pstdio/ui-core/base.css";
import "@pstdio/ui-core/fonts.css";
import { css } from "@emotion/react";
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { Button, Input } from "@pstdio/ui-core/components";
import { resolveGalleryTheme } from "@pstdio/ui-core/examples/gallery-theme";
import { applyTheme } from "@pstdio/ui-core/runtime";
import { useLayoutEffect, useState } from "react";

const palette = [
  "--ui-background",
  "--pstdio-surface-subtle",
  "--ui-muted",
  "--pstdio-surface-hover",
  "--pstdio-surface-selected",
  "--pstdio-surface-elevated",
  "--ui-foreground",
  "--ui-muted-foreground",
  "--pstdio-fg-disabled",
  "--pstdio-fg-info",
  "--pstdio-fg-success",
  "--pstdio-fg-warning",
  "--ui-destructive",
  "--ui-border",
  "--pstdio-border-subtle",
  "--ui-primary",
  "--ui-primary-foreground",
  "--ui-ring",
] as const;

const typeScale = [
  ["--pstdio-font-title", "--pstdio-font-interface", 600],
  ["--pstdio-font-heading", "--pstdio-font-interface", 600],
  ["--pstdio-font-subtitle", "--pstdio-font-interface", 500],
  ["--ui-font-size", "--ui-font-sans", 400],
  ["--pstdio-font-label", "--pstdio-font-interface", 500],
  ["--pstdio-font-caption", "--pstdio-font-interface", 400],
] as const;

const families = ["--pstdio-font-interface", "--ui-font-sans", "--ui-font-mono"] as const;
const spacing = ["2xs", "xs", "sm", "md", "lg", "xl", "inset", "2xl", "3xl"] as const;
const radii = [
  "--ui-radius",
  "--pstdio-button-radius",
  "--pstdio-tab-radius",
  "--pstdio-radius-full",
  "--pstdio-radius-pill",
] as const;
const geometry = [
  "--ui-spacing",
  "--pstdio-control-padding",
  "--pstdio-panel-padding",
  "--pstdio-control-height",
  "--pstdio-icon-size",
  "--pstdio-border-width",
  "--pstdio-button-border-style",
  "--pstdio-input-border-style",
  "--pstdio-focus-width",
  "--pstdio-tab-style",
  "--pstdio-tab-padding",
  "--pstdio-tab-border-width",
] as const;

const surface = css({
  display: "grid",
  gap: "var(--pstdio-space-xl)",
  padding: "var(--pstdio-space-lg)",
  "& h1, & h2, & p, & dl, & dd, & figure": { margin: 0 },
  "& h1, & h2": { lineHeight: "var(--pstdio-leading-tight)" },
  "& h1": { fontSize: "var(--pstdio-font-heading)" },
  "& h2": { fontSize: "var(--ui-font-size)" },
  "& code": { fontSize: "var(--pstdio-font-small)", overflowWrap: "anywhere" },
});

const grid = css({
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: "var(--pstdio-space-lg)",
  "@media (max-width: 32rem)": { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
});

const stack = css({ display: "grid", gap: "var(--pstdio-space-md)" });
const row = css({ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "var(--pstdio-space-md)" });
const muted = css({ color: "var(--ui-muted-foreground)" });
const swatch = css({
  blockSize: "var(--pstdio-row-height)",
  border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  borderRadius: "var(--ui-radius)",
  marginBlockEnd: "var(--pstdio-space-xs)",
});

const useFoundationTheme = (canvasTheme: CanvasTheme) => {
  const theme = resolveGalleryTheme(canvasTheme);
  useLayoutEffect(() => applyTheme(document.documentElement, theme), [theme]);
  return theme;
};

const ColorSample = ({ name, color }: { name: string; color: string }) => (
  <figure>
    <div aria-hidden="true" css={swatch} style={{ backgroundColor: color }} />
    <figcaption>
      <code>{name}</code>
      <div css={muted}>
        <code>{color}</code>
      </div>
    </figcaption>
  </figure>
);

const DraftControl = () => {
  const [draft, setDraft] = useState("Draft release notes");
  const [savedDraft, setSavedDraft] = useState<string>();
  return (
    <form
      css={stack}
      onSubmit={(event) => {
        event.preventDefault();
        setSavedDraft(draft.trim());
      }}
    >
      <label htmlFor="ui-core-draft">Prompt draft</label>
      <div css={row}>
        <Input id="ui-core-draft" value={draft} onChange={(event) => setDraft(event.currentTarget.value)} />
        <Button type="submit" data-variant="solid" disabled={!draft.trim()}>
          Save draft
        </Button>
      </div>
      <p role="status" css={muted}>
        {savedDraft && `Saved in this preview: ${savedDraft}`}
      </p>
    </form>
  );
};

export default {
  title: "Foundation (UI Core)/Theme",
  description: "Inspect colors, typography, and spacing from the active Prompt Studio theme.",
} satisfies CanvasMeta;

export const ThemeFoundation = {
  name: "Colors",
  render: function Colors(_, { theme: canvasTheme }) {
    const theme = useFoundationTheme(canvasTheme);
    const ansiGreen = theme.tokens["colors.vscode.terminal.ansiGreen"];
    return (
      <main css={surface}>
        <h1>Colors</h1>
        <div css={grid}>
          {palette.map((name) => (
            <ColorSample key={name} name={name} color={theme.variables[name]} />
          ))}
          {ansiGreen && <ColorSample name="terminal.ansiGreen" color={ansiGreen} />}
        </div>
        <DraftControl />
      </main>
    );
  },
} satisfies CanvasFrame;

export const FoundationTypography = {
  name: "Typography",
  render: function Typography(_, { theme: canvasTheme }) {
    const { variables } = useFoundationTheme(canvasTheme);
    return (
      <main css={surface}>
        <h1>Typography</h1>
        <dl css={stack}>
          {typeScale.map(([size, family, weight]) => (
            <div key={size}>
              <dt css={muted}>
                <code>{size}</code>
              </dt>
              <dd style={{ fontSize: `var(${size})`, fontFamily: `var(${family})`, fontWeight: weight }}>
                Compose, test and ship prompts
              </dd>
            </div>
          ))}
        </dl>
        <h2>Font families</h2>
        <dl css={stack}>
          {families.map((name) => (
            <div key={name}>
              <dt css={muted}>
                <code>{name}</code>
              </dt>
              <dd css={{ overflowWrap: "anywhere" }} style={{ fontFamily: `var(${name})` }}>
                {variables[name]}
              </dd>
            </div>
          ))}
        </dl>
      </main>
    );
  },
} satisfies CanvasFrame;

export const FoundationSpacing = {
  name: "Spacing & radius",
  render: function Spacing(_, { theme: canvasTheme }) {
    const { variables } = useFoundationTheme(canvasTheme);
    return (
      <main css={surface}>
        <h1>Spacing &amp; radius</h1>
        <ul css={[stack, { listStyle: "none", margin: 0, padding: 0 }]}>
          {spacing.map((step) => {
            const name = `--pstdio-space-${step}`;
            return (
              <li key={name} css={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                <code>{name}</code>
                <span
                  aria-hidden="true"
                  css={{ blockSize: "var(--pstdio-space-md)", backgroundColor: "var(--ui-muted-foreground)" }}
                  style={{ inlineSize: `var(${name})` }}
                />
              </li>
            );
          })}
        </ul>
        <div css={grid}>
          {radii.map((name) => (
            <figure key={name}>
              <div
                aria-hidden="true"
                css={[swatch, { backgroundColor: "var(--ui-muted)" }]}
                style={{
                  borderRadius: `var(${name})`,
                  inlineSize: name === "--pstdio-radius-full" ? "var(--pstdio-row-height)" : undefined,
                }}
              />
              <figcaption>
                <code>{name}</code>
                <div css={muted}>
                  <code>{variables[name]}</code>
                </div>
              </figcaption>
            </figure>
          ))}
        </div>
        <h2>Layout and borders</h2>
        <dl css={stack}>
          {geometry.map((name) => (
            <div key={name} css={[row, { justifyContent: "space-between" }]}>
              <dt>
                <code>{name}</code>
              </dt>
              <dd css={muted}>
                <code>{variables[name]}</code>
              </dd>
            </div>
          ))}
        </dl>
      </main>
    );
  },
} satisfies CanvasFrame;
