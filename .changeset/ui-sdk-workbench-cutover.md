---
"pstdio": minor
"@pstdio/ui": minor
---

Use the same UI SDK Workbench in the dashboard and standalone preview. Shared UI components no longer require a Chakra provider. Extension authors can use `ThemePreferenceProvider`, the UI SDK overlay primitives, and the [UI SDK migration guide](https://github.com/pufflyai/prompt-studio/blob/main/packages/ui/README.md#ui-sdk-migration) to replace `psTheme`, `ChakraProvider`, and the Chakra-based scoped overlays.
