# Shared board example

This independent example uses the public SDK and UI packages. The owner resolves only the shared board in the current project. Its commands observe one project record and save it on drop. The webview shares optional presence, a temporary card outline and the presented area. A highlight only draws an outline.

## Try it locally

Build the SDK, UI and dashboard and run the installed browser test from the repository root.

~~~sh
bun run build -- --scope pst-dashboard --include-dependencies
bun run --cwd packages/e2e test:ui -- src/ui/resource-live-board.p1.spec.ts
~~~

The test installs the current packed SDK and UI in a separate directory. It checks offline editing first. The two-window exercise simulates the live endpoint and peer identities. It keeps ordinary command streams and project storage connected to the host. This test cannot certify membership or relay delivery.

## Try two signed-in devices

Use an API 0.7.0 host with live resource support and the corresponding published SDK and UI versions. The existing preview pins predate this feature. Update both pins to the matching release before installing the source independently on each device. Use the same explicitly shared project and the same extension ID on both devices.

Open the resource on both devices, substituting the project ID for both occurrences of PROJECT.

~~~
/projects/PROJECT/extensions/example.live-board/boards/shared?resource=pstdio%3A%2F%2Fextension-resource%2Fboard%2Fshared%3FextensionId%3Dexample.live-board%26projectId%3DPROJECT
~~~

1. Join in both windows. Check the people count and move the pointer over the card at different zoom levels.
2. Share a view. Follow, pan away, return, then follow again and stop sharing. Highlight the card and reopen the other window. The highlight should not replay.
3. Drop the card and confirm its position on both devices. Disconnect during another drag, reconnect and check that only the previous drop survived.
4. Leave. Confirm the other person sees the count drop and can still edit.
