# Connections

Connect an extension to an external HTTP or MCP service while Prompt Studio keeps the credentials.

## Named connections

Extensions declare remote HTTP and MCP access by name. The host holds credentials and applies the declared request or tool policy. Commands receive data through `ctx.connections`.

```ts
import { defineConnection, defineExtension } from "@pstdio/sdk/extensions";

const controlPlane = defineConnection({
  id: "control-plane",
  label: "Remote control plane",
  transport: "http",
  auth: { type: "bearer" },
  allowedMethods: ["GET", "POST"],
  allowedPathPrefixes: ["/v1/workspaces", "/v1/sessions"],
  check: { method: "GET", path: "/v1/workspaces/health" },
  supportsStreaming: true,
});

export default defineExtension({
  connections: [controlPlane],
  commands: [
    {
      id: "remote-status",
      ref: { kind: "command", id: "remote-status" },
      title: "Read remote status",
      async run(ctx) {
        return ctx.connections.request("control-plane", {
          method: "GET",
          path: "/v1/workspaces/current",
        });
      },
    },
  ],
});
```

Connection requests must use a relative path. The host rejects undeclared methods, paths outside the declared prefixes, cross-origin redirects, oversized bodies, and non-HTTPS URLs outside loopback development. It replaces caller authentication with the stored credential. A declared `check` gives the settings UI, SDK, and `pst connections check` a fixed safe health probe.

For a token-based HTTP connection, set `baseUrl` to an HTTPS server origin
(or a loopback HTTP origin in development) to let users configure it with just
a token. Prompt Studio masks a saved token and applies it only at the declared
origin. Set `auth.valuePrefix` on custom header authentication when the
provider expects a prefix such as `token=`. The host accepts previously saved
credentials that already include that prefix. Both options require extension API
`0.6.6` or later.

Connections use project scope by default. Set `scope: "global"` in `defineConnection`
to share one connection and credential across local projects on the same device.
Configure, check, or revoke it through any project that enables the extension.
New projects can use the existing global connection. Global connection metadata
and credentials stay on the host and are not included in project sync or shared
extension packages. Removing a project does not remove a global connection.

### Browser sign-in for OAuth

Use `auth.type: "oauth"` for a project connection that needs provider consent.
REST connections keep their method and path allowlists. Declare `auth.baseUrl`,
`auth.authorizationEndpoint`, `auth.tokenEndpoint`, and the public OAuth
`auth.clientId` registered with the provider. Add `auth.scopes` and
`auth.revocationEndpoint` as needed. For a path-scoped issuer, declare `auth.issuer`. Register the callback
`/v1/extension-connections/oauth/callback` on the host origin with the provider.
Use an HTTPS host origin or a loopback HTTP origin for local development.

Starting with extension API 0.6.8, providers that support device authorization (RFC 8628) can use `flow: "device"`
and set `authorizationEndpoint` to the device code endpoint. Use a public client ID.
The issuer, verification page, token endpoint and optional `setupUrl` and revocation
endpoint must use the device endpoint’s origin. The API can also use its HTTPS
`api.` subdomain. Use `setupUrl` for the provider’s resource access settings.

Changing only the settings link preserves the existing grant.

With device authorization, the start response includes a short `userCode` and an
opaque `attemptId`. The host status endpoint returns the same ID while that
attempt is active. Hide the code and link when a different attempt takes over.
If cancellation fails, keep them available while the same attempt is active.
Show the code and let the user open `authorizationUrl` in the browser.
Keep checking status until authorization completes, expires or is cancelled.
The host polls the provider at its requested interval and keeps the device code
and tokens private. There is no callback for this flow.

A Streamable HTTP MCP connection declares its resource URL and exact tool names.

```ts
import { defineConnection } from "@pstdio/sdk/extensions";

const crm = defineConnection({
  id: "crm",
  label: "CRM",
  transport: "mcp",
  auth: { type: "oauth", resourceUrl: "https://crm.example.com/mcp" },
  allowedTools: ["read_accounts", "read_agreements"],
});
```

Add this declaration to `defineExtension({ connections: [...] })`. The host
discovers the MCP resource and authorization server metadata and registers an
OAuth client with the provider. The token request is bound to the MCP resource.
Call `ctx.connections.callTool("crm", { name: "read_accounts", arguments: { cursor } })`
from a command or schedule. The call returns the MCP tool result without a model turn.
HTTPS endpoints must stay on HTTPS throughout discovery. Resource metadata is read
on the declared MCP origin. If the authorization server has a separate origin,
declare that exact origin in `auth.authorizationServerOrigin`. Discovered OAuth
endpoints must use the trusted authorization server origin. OAuth and resource
requests never follow redirects.

In **Settings → Extensions**, select the extension and find the provider under
**Connections**. **Connect** and **Reconnect** open the provider in the browser.
For device sign-in, copy the code and follow the provider link. **Disconnect**, in
the **…** menu, removes the current account's grant from this host.
Use the host event
`eventRef({ extensionId: "pstdio.host", id: "connection-oauth.changed" })`
to refresh views when a grant is saved, disconnected, or invalidated.

The host SDK exposes management on `client.extensions`:

- `startConnectionOAuth(projectId, extensionId, connectionId)` returns an
  `authorizationUrl` to open in the browser. Provider consent returns the browser
  to the callback. A new sign-in replaces any pending attempt for the same owner.
- `connectionOAuthStatus(projectId, extensionId, connectionId)` returns
  `disconnected`, `authorizing`, `connected`, or `reconnect_required`.
  Commands read the same typed state with `ctx.connections.oauthStatus(connectionId)`.
  The connected status contains the granted scopes, expiry if known, and an opaque
  `grantId`. Scope cached data to this grant ID. Check it before and after the read
  and store the result only if the grant is still connected and its ID matches.
- `disconnectConnectionOAuth(projectId, extensionId, connectionId)` discards pending
  authorization and the current owner's local grant. The start and disconnect
  methods accept the displayed account as a fourth argument, or `null` when
  using the local principal. The host rejects an operation if the account has since
  changed. Disconnect also requests provider
  revocation when the provider advertises or declares that endpoint.

Grants belong to the project, extension, connection and active Prompt Studio
account on the executing host. A local host without an account uses its local
principal. A scheduled command on that host can use the same owner's grant
after restart. The host refreshes on demand and retains rotated credentials.
When consent is revoked or the grant cannot be renewed, sign in again.
Tokens and registered client secrets stay behind the host connection secret
store. See [RB 5.A.7](../../requirement-book/book.json) and
[ADR 0034](../../adrs/0034-temporary-file-connection-secret-store.md) for the
default storage's deployment limits.

Harnesses that can use a remote execution target set `cwdRequirement: "optional"`. Their start, resume, reattach, and message inputs receive `workspace.executionTarget`. A remote target contains the provider id and its opaque provider reference. It does not contain a local path.

Command outcomes are a validated union. `ok: true` requires `status: "success"`; rejection and
error outcomes have `ok: false`. Both failure variants carry `code?`, `reason`, `data?`, `cause?`,
`error?`, `diagnostics?` and `notices?`. Serialized errors keep nested causes. Notices and diagnostics
also apply to successful outcomes. The kernel, HTTP and webview use this same contract.

A recoverable rejection, such as `stale_revision`, keeps its data on every path. Commands inspect
`ctx.commands.execute(...).status`. The SDK HTTP client returns `{ commandId, extensionId, outcome }`.
Webview `client.commands` returns the value or throws `CommandOutcomeError`; read its `outcome`
for the complete rejection. `getCommandValue(outcome)` provides the same throwing behavior.

`unwrapCommandOutcome` is deprecated. Use `getCommandValue` or check the outcome explicitly.
The SDK `execute` result retains the old optional fields for source compatibility.
New code narrows `outcome.ok` or `outcome.status` before reading variant-specific fields.

*Updated at: 2026-12-27*
