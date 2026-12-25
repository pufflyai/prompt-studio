# Multiple workbenches in one window

A host can retain several `Workbench` instances and show one at a time. A hidden workbench keeps its views, editors, subscriptions, and local state. Activation controls window effects; it does not pause extension work.

## Host ownership

`createWorkbench()` starts active. A host with several workbenches creates background instances with `active: false`. On a switch, deactivate the previous instance before activating the next:

```ts
import { createWorkbench } from "@/workbench/public/index";

const first = createWorkbench();
const second = createWorkbench({ active: false });

first.activation.setActive(false);
second.activation.setActive(true);
```

Render each instance with `Workbench` from `@/workbench/public/react`. Keep those components mounted during a switch. The component hides its inactive surface and makes it inert. Only the active workbench handles shortcuts, forwards iframe keyboard events, publishes browser navigation, and applies the window theme. Background navigation updates its own location. Activating it publishes that location without remounting its views.

When several workbenches share window navigation, pass the same `pageLocationBrowser` object to each `createWorkbench` call. The shared adapter coordinates native Back and Forward with each owner's private history. Separate adapter objects represent separate navigation surfaces, even if their implementation uses the same browser window.

The host must keep exactly one workbench active. Closing a workbench is a separate operation: unmount its component and call `dispose()` after completing the host's save flow.

## Saved view state

Pass a distinct, stable `scope` to `createLocalStorageWorkbenchPersistence` for each retained project. Use the same storage object and namespace for the window. Tree expansion, status order, and layout write generations belong to that scope. User preferences remain shared. Explicit scopes, including `"global"`, have distinct status-order and write-generation keys; leaving the scope unset preserves the existing host keys.

`createLocalStorageWorkbenchPersistence` supplies `storageScope` to `createWorkbench`. `Workbench` uses that identity to scope UI host storage. Hosts with other persistence adapters can set `storageScope` directly on `createWorkbench`. Leaving it unset preserves existing standalone storage keys. This covers collection filters, table settings, and tab visibility. Continue to supply `HostStorageProvider` when the host stores UI state outside browser storage. Diff viewers own their transient selection, search, and expansion state per component.

## Theme ownership

An enclosing `WorkbenchThemeProvider` owns its preference storage, contributions, and controls. Nested workbenches reuse that context and apply it to their own roots. Remounting a workbench does not reset the enclosing choice. Only an active surface applies document styling.

The dashboard does not enclose its workbenches, because an outer provider hides each mode's default theme and the extension themes. Only its sign-in and error screens bring their own provider.

Without an enclosing provider, providers using the same theme storage adapter and preference key share one live choice per window. Mode preference keys remain separate. File-icon choices are shared per window. A provider whose contributions do not include the chosen theme displays a fallback without saving it over the choice. Failed browser storage writes preserve the choice for the current window session.

## Custom views and overlays

Use the exported UI components. For a custom overlay, use `ScopedDialog`, `ScopedMenu`, `ScopedPopover`, and `Portal` from `@pstdio/ui`. Use `useScopedMenu` with a menu root provider. These roots release document listeners and focus traps while hidden, and retain their open state for activation. Standalone callers outside a workbench keep their usual behavior.

Keep action feedback in its originating view. Each workbench owns its status-bar notices and dismissal state, so a matching ID in another workbench has an independent lifecycle.

See [the workbench API](0002-api.md), [navigation](0004-navigation.md), and [webview hosts](0005-webview-hosts.md). The Prompt Studio desktop app keeps one workbench per open project tab.

*Updated at: 2026-11-11*
