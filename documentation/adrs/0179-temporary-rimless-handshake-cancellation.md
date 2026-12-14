# Temporary Rimless handshake cancellation

Proposed: 2026-12-14

Status: Proposed.

## External limitation

A webview host should be able to cancel a connection from the moment it starts. The pinned Rimless release provides a close handle only after the guest completes the handshake. A frame removed before then can leave message listeners on the host window. [Rimless 0.8.3](https://www.npmjs.com/package/rimless/v/0.8.3) · [PR #3032](https://github.com/pufflyai/prompt-studio/pull/3032)

## Temporary workaround

The [Bun dependency patch](../../patches/rimless@0.8.3.patch) adds a cancellation signal to the pinned Rimless host API. The [frame lifetime](../../packages/pstdio-extensions/src/bridge/host/frame-connection-lifetime.ts) aborts the pending handshake when the browsing context is removed. Cancellation releases handshake listeners and any listeners registered during partial setup. The patch is confined to the pinned host implementation, and connected frames use their existing close handle. The extension runtime maintainers must carry the patch until Rimless publishes a cancellation API.

## Removal

Upgrade to an upstream Rimless release that cancels a pending connection before and after the guest starts its handshake, with all associated listeners released. Switch the frame to the upstream API, remove the patch and its `patchedDependencies` registration, and regenerate the lockfile. Verify a frozen install and run the [browser bridge cases](../../packages/e2e/src/ui/extension-webview-bridge.p1.spec.ts) with the unpatched package. Verify listener cleanup when the guest starts its handshake and the frame closes before the connection completes.
