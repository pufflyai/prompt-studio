# Temporary focus handling for disabled menu explanations

Proposed: 2026-12-07

Status: Accepted.

## Intended behavior

Keyboard focus on a disabled menu action's explanation opens its tooltip. A composer becoming ready must leave that chosen focus in place.

## External limitation

UI SDK Tooltip begins tracking input modality when its first trigger mounts. A keyboard-opened legacy context menu can focus its explanation before the SDK has seen a key in that document. Chromium records the focus as keyboard-visible, while the tooltip still sees its default pointer modality. Moving the SDK's listener from document to window does not recover the earlier key.

## Decision

Use the browser's focus-visible state to open the existing SDK tooltip in the disabled-menu explanation control. Scope this behavior to the focusable explanation icon. The tooltip keeps its existing hover, portal, and dismissal behavior. The regression fixture uses the same explanation control as the dashboard.

## Removal

Remove explicit focus handling once the menu and SDK open the explanation on the first keyboard interaction. Run the disabled-menu-help browser cases and check that pointer hover, first keyboard focus, composer readiness, and Escape still work.
