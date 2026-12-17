# Themes

Use light, dark, or your own theme across all your tools.

## What themes give you

You pick one theme, and every tool in Prompt Studio follows it: the sidebar, panels, editors, and the pages your tools add. You never set colors per tool. The theme applies to every project.

Prompt Studio has its own light and dark themes. New projects include the **Themes** extension, which adds the Monokai, Solarized Light, Solarized Dark, and Dracula color themes and the Seti file icon theme. Any extension can add more themes, so you can bring your own.

## Choose a theme in Prompt Studio

- Press **Alt+Shift+T** (Option+Shift+T on macOS) to open the theme list in search. Light themes are listed first.
- Or open **Settings → Workbench → Appearance** and choose a **Theme**.
- In shortcut mode (**Alt+Shift+Space**), **S → I** opens the appearance settings.

Every theme appears in the same list, whichever extension adds it.

## Themes and your tool

Tables, boards, forms, and other native views are drawn by Prompt Studio, so they follow the theme without extra work. Tools built with `@pstdio/ui` use the shared theme tokens, so their custom pages change with the theme too. A webview receives the current `themePreference` in its render props.

## Add a theme to your tool

An extension contributes color themes with `defineTheme` in the `themes` contribution, and file icon themes with `defineFileIconTheme` in the `fileIconThemes` contribution. Color themes use the VS Code color theme format, so you can start from an existing VS Code theme file:

```ts
import { defineExtension, defineTheme, packageAsset } from "@pstdio/sdk/extensions";

const monokai = defineTheme({
  id: "monokai",
  title: "Monokai",
  format: "vscode-color-theme",
  mode: "dark",
  source: packageAsset("./themes/monokai.json", import.meta.url),
});

export default defineExtension({ themes: [monokai] });
```

Prompt Studio maps the VS Code colors to its own roles and sends editor colors and syntax rules to the code editor. A `pstdio.colors` section in the theme file overrides individual roles. Set `mode` to `light` or `dark`. Inline any `include` files first; Prompt Studio does not load them. An invalid theme is skipped with a diagnostic, and the other themes still load.

### Typefaces and link color

A `pstdio.uiCore` section in the theme file sets typefaces. Each one is a font stack: a list of font names, ending with a generic family such as `serif` or `sans-serif`. Names may use letters, numbers, single spaces, hyphens and underscores; a stack with anything else is ignored.

| Key | Sets |
| --- | --- |
| `fontFamily` | Interface text. Headings, labels, display text and documents follow it unless you set them separately. |
| `monoFontFamily` | Code and other monospaced text. |
| `displayFontFamily` | Large display text, such as hero titles. |
| `documentFontFamily` | Document text, such as notes and other rich text. Defaults to the interface typeface. |

Links in document text use the VS Code `textLink.foreground` color. Without it they stay blue. `fg.link` in `pstdio.colors` overrides it.

```json
{
  "colors": { "textLink.foreground": "#8A3FFC" },
  "pstdio": {
    "uiCore": {
      "fontFamily": ["Inter", "sans-serif"],
      "documentFontFamily": ["Georgia", "serif"]
    }
  }
}
```

Tools built with `@pstdio/ui` read these as the `fonts.display`, `fonts.document` and `colors.fg.link` tokens.

### Document text sizes

The same section sets the size of document text. Sizes are CSS pixels. Without them, document text keeps 14px paragraphs and medium-weight headings. Chat messages keep their own compact sizes.

| Key | Sets |
| --- | --- |
| `documentFontSize` | Paragraphs and lists. Defaults to 14. |
| `documentLineHeight` | Paragraph line height, as a multiple of the font size from 0.5 to 5, such as `1.75`. |
| `documentHeading1Size`, `documentHeading2Size`, `documentHeading3Size` | The three heading levels. Default to 36, 24 and 16. |
| `documentHeadingWeight` | Heading weight, from 1 to 1000, such as `600`. Defaults to 500. |

An invalid value, such as a negative size or a string, is ignored and the default stays.

```json
{
  "pstdio": {
    "uiCore": {
      "documentFontSize": 16,
      "documentLineHeight": 1.75,
      "documentHeading2Size": 22,
      "documentHeadingWeight": 600
    }
  }
}
```

Tools built with `@pstdio/ui` read these as the `fontSizes.document`, `fontSizes.document-h1` to `document-h3`, `lineHeights.document` and `fontWeights.document-heading` tokens.

A theme extension does not add its own shortcut. All themes share Alt+Shift+T. A mode can name a theme as its `defaultTheme`.

## Learn more

- [Appearance contributions](../../references/extensions/0004-contribution-api.md#appearance-contributions) explains the color mapping and supported theme files.
- [Themes concept](../concepts/0009-themes.md) summarizes how themes apply.
- [Themes extension source](../../../extensions/pstdio-base-themes/extension.ts) shows four color themes and a file icon theme.

*Updated at: 2026-12-11*
