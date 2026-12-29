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

1. Choose **Join live → Join live view** in both windows. For two accounts the count shows **2 here** and a member alias. Two windows on one account show **1 here · 2 views**. Move the pointer across the card at different zoom levels. An arrow at the edge points toward a teammate outside your view.
2. Share a view. Follow, pan away, return, then follow again and stop sharing. Highlight the card and reopen the other window. The highlight should not replay.
3. Drop the card. It should stay at the drop point while Saving is visible. Confirm its saved position on both devices. Disconnect during another drag, reconnect and check that only the previous drop survived.
4. Leave. Confirm the other person sees the count drop and can still edit.

The last shared pointer stays visible when its owner opens the people menu. **Hide my pointer** clears it. Leaving removes the view. Choose **Join live view** again to rejoin. If the connection is unavailable, **Retry now** requests a fresh session. A hidden panel suspends sharing until it is visible again.
