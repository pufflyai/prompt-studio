---
"pstdio": minor
"@pstdio/ui": minor
---

Themes can now choose a display typeface, a document typeface and a link color. Set `displayFontFamily` and `documentFontFamily` in `pstdio.uiCore`, and `textLink.foreground` in the theme's colors. Rich text uses the document typeface and the link color. Themes without them look the same as before, except that links in Markdown tables now use the link color (blue by default) instead of gray, like other links.
