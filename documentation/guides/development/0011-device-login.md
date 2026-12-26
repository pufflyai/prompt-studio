# Device login development

The native host keeps one device credential per login. The account manager owns Google, Microsoft and GitHub sign-in, accounts, devices, cloud projects and renewal ([0014 · RB 9.A.1](../../requirement-book/book.json), R34, R35, R37). Extensions keep their normal storage, file and editor APIs. The Cloud UI is separate work: PS-784 gives extensions the account, devices and sync status through the SDK, and the bundled Prompt Studio Cloud extension shows them (PS-875, R55).

See [Log in and sync cloud projects](../sdk/0004-device-login.md) for the commands, the native file path and SDK usage.

The native credential file remembers a rejected device ID and a hash of the rejected credential, without retaining the credential itself. The hash lets an in-flight sign-out clear that rejection without clearing a newer login. The public account status exposes `signInRequired` for the same device, so an extension can offer Sign in again after a restart. A successful sign-in or explicit sign-out clears it. A network failure, project removal, and early-access denial do not set it. Sync progress is derived from the workers and document revision metadata; polling status does not load document content. The [Cloud account reference](../../references/extensions/0003-command-and-process-api.md#cloud-account-and-sync-status) defines the document-count units and unknown download totals.

`pst login` and `client.account.login()` use `https://base.prompt.studio/accounts` by default. The native account service resolves the address once per login: an explicit `--manager` or SDK argument first, then `PSTDIO_ACCOUNT_MANAGER_ORIGIN` from the host's environment, then the hosted default. An invalid configured address fails validation; it never silently switches services. Restart the host after changing its environment. Extensions use the same resolution through `ctx.account.login()` and the webview account client.

## Account service setup

Use an owned HTTPS account service configured as described in [account authority development](0007-account-manager.md). Register the manager's full callback URL in each provider's app registration. For example, use `https://accounts.example.test/api/auth/callback/google` for Google and `https://accounts.example.test/api/auth/callback/microsoft` for an enabled Microsoft Entra Web app. Set `MANAGER_ORIGIN` to the account service's HTTPS address and `RELAY_AUDIENCE` to the relay's HTTPS address. Either address may include a path, as described in [account authority development](0007-account-manager.md#addresses-with-a-path).

The commands below use your existing account service and provider registrations.

## Login flow

1. `pst login` uses the first enabled provider in Google, Microsoft, GitHub order. Pass `--provider github` or `--provider microsoft` to choose one explicitly. The SDK accepts the same names. The host opens a random `http://127.0.0.1:<port>/callback` listener and returns the manager's `/v1/native-login` URL.
2. Better Auth signs the user in with the chosen provider. The manager redirects a short-lived, single-use code to the loopback listener. The listener checks its state and exact host.
3. The host exchanges the code for a provider session and calls `POST /v1/device-login` with its environment ID as device ID, the computer's host name and its platform.
4. The manager finds or creates the account from the verified issuer and subject and returns a device credential. The host signs out of the manager's temporary session and saves the device login in `native-account.json` with an atomic private write (mode `0600`).
5. The host loads the account's cloud projects and starts syncing the ones that exist locally.

Closing a pending login stops its in-flight exchange and the write that follows it.
The native account owner serializes starts, cancellation and sign-out across all
clients and projects on this device. Starting another login closes and drains the
previous pending callback before opening its replacement. Signing out also closes
the callback, so an older browser window cannot sign the device in afterward.

`account.status().loginAttempt` exposes only the latest request ID and its
`pending`, `complete` or `failed` state. It contains no URL, callback state or
credential. `accountEvents.changed` announces operation changes, including callback
completion, cancellation and expiry. Views read this owner instead of storing a
second request ID in extension settings. The field is absent before a login starts,
after sign-out and after a runtime restart.

Signing in, registering a device, presence, listing devices, renaming and removing devices stay available without early access. Cloud sync requires the account's `relay` feature. Without it, the manager lists no cloud projects, hands out no encryption keys and issues no relay access. After the first sign-in, an operator can grant or revoke it with `--email` for a verified Google email. For Microsoft and GitHub, take the stable account ID from the signed-in host's `GET /v1/account` response (`login.accountId`) or the private manager inventory. Set `ACCOUNT_ID` to that ID in the manager's operator environment with its private `DATABASE_URL` configured. Replace `REPLACE_WITH_ACCOUNT_ID` before running the example.

```sh
ACCOUNT_ID='REPLACE_WITH_ACCOUNT_ID'
bun run --cwd services/account-manager account-feature grant --account "$ACCOUNT_ID" --feature relay
```

Use `revoke` with the same account ID to remove access. See [Cloud early access](0007-account-manager.md#cloud-early-access).

## Cloud projects on the host

[`createNativeAccount`](../../../packages/pst-api/src/services/account/native-account.ts) keeps the account's cloud project list in memory. It loads the list from `GET /v1/workbenches` at startup, after login, after `pst projects cloud` or `pst projects local`, and when a local project is created or bound. It then hands the relay runtime one connection per cloud project that exists on this device. The relay runtime restarts only the projects whose connection changed.

- If the manager cannot be reached, local work goes on and the host tries again every minute.
- If the manager answers 401 to any account request, another device removed this one. The host clears its login and stops syncing. It clears only the credential that was rejected, so a newer login stays.
- If the relay's access renewal gets a 401, the host refreshes its list. That stops a removed device, and a project that another device stopped syncing.
- A login saved for another environment ID, for example by another database in the same folder, counts as logged out.
- `pst logout` clears the login even when the manager cannot be reached. The device then stays on the account's list until another device removes it.
- Signing out also ends sync locally: each joined extension owner keeps its join and folds its unsent saves into one pending save per record (a private `["ordered-return"]` marker document with state `signed-out`). Once a signed-in account's project list loads, every joined project it does not sync is kept the same way, still joined, so syncing it again sends only this device's changes. See [ADR 0139](../../adrs/0139-devices-that-return-never-override-in-sync-devices.md).
- A project that another device makes a cloud project later starts syncing here at the next start, login, or project create or bind.

The device credential never leaves the native host. Host API responses and extension events do not include it.

## Host and manager APIs

| Host route | Purpose |
| --- | --- |
| `POST /v1/account/login`, `GET /v1/account/login/:id` | Start a login and read its status. |
| `GET /v1/account` | This device's login, without the credential, and the account's cloud projects. |
| `POST /v1/account/logout` | Clear the login and remove this device at the manager. `removed` is false when the manager could not be reached. |
| `GET /v1/account/devices` | The account's devices, with `current` set for this one. |
| `POST /v1/account/devices/:id/rename`, `POST /v1/account/devices/:id/remove` | Rename or remove a device. Removing this device logs out. |
| `PUT /v1/account/projects/:id`, `DELETE /v1/account/projects/:id` | Make a local project a cloud project, or stop syncing it. |

The manager routes are listed in [account authority development](0007-account-manager.md#better-auth-and-http).

The host account response also includes `features: { relay: boolean } | null`. A false `relay` means the account has no early access. `null` means signed out or not yet loaded, rather than a denial. The host reads grants with its cloud project list and updates them on the same refresh cycle. A revoked account stays signed in and stops syncing when discovery refreshes; the manager immediately denies new keys and renewal. Already-issued relay tokens keep their finite expiry.

The public SDK `/client` account methods are additive API changes. API `0.2.1` records that step under [API versioning](../../references/extensions/0014-api-versioning.md#public-sdk-subpaths). Existing `^0.2.0` extension ranges still accept this version; no manifest range changes are needed.

The host-provided account feature field is additive in API `0.2.2`, on `main` after release `0.45.0`.

The browser bridge uses Better Auth's [single-use token plugin](https://better-auth.com/docs/plugins/one-time-token) and [bearer session plugin](https://better-auth.com/docs/plugins/bearer). It adds no auth provider or hosted execution service.

## Local verification

Run the focused Docker checks:

```sh
bun run --cwd services/account-manager test:integration src/native-devices.p1.integration.ts src/native-login.p1.integration.ts src/microsoft-login.p1.integration.ts src/manager-http.p1.integration.ts src/google-library.p1.integration.ts
```

`native-devices.p1.integration.ts` starts an owned HTTPS manager and runs [`native-devices.integration.fixture.ts`](../../../packages/pst-api/src/services/account/native-devices.integration.fixture.ts) against it. Two host fixtures log in as devices of one Google user. Each sees both devices; one renames and removes the other; the removed device stops renewing and stops syncing. A restarted device keeps its login. A cloud project turns on and off, logout clears the login, a second Google user gets a separate account, and local data written before login stays unchanged. Each of the Microsoft and GitHub cases follows the browser callback through the native host, checks the saved account status, and uses the same credential to list the current device after restarting the host.

The relay runtime test checks that adding a cloud project keeps earlier sockets, that a changed credential discards stale in-flight starts, and that removed projects stop syncing. The packaged smoke checks full-host account wiring and that projects stay local without a login.

These checks use owned provider and session fixtures. Verify live browser sign-in separately with owned accounts and the real service URLs. On Google, log in on two devices, list, rename and remove devices, turn a project's sync on and off, and restart. On Microsoft, verify consent and returning sign-in with personal and work or school accounts. Record service URLs, account IDs, device IDs and project IDs without secrets.

## Sync status and presence

`DELETE /v1/account/login/:id` cancels a pending login. `GET /v1/account/projects/:id/sync` returns `state` and `offlineReady` from the relay document and connection owners. `ctx.account`, the `account.read` and `account.manage` webview capabilities, and `accountEvents.projectSyncChanged` expose the same owners to extensions. No caller stores a second sync status.

The document owner verifies blob bytes before marking a download complete. Status compares durable local edits against the relay replica, so later local changes stop reporting synced. The project aggregate waits for the core resource numbers and for every enabled extension's records document and discovered text documents. Quarantined data reports needs attention. A missing account project list is unknown, rather than evidence that every project is local-only.

The relay owners signal when a connection opens or closes, when a sync run ends, and when local storage changes. Account changes signal every project. The host then reads each signalled project's status again and sends `accountEvents.projectSyncChanged` only when the status differs from the last one it read. The first read of each project is not announced, so a runtime start does not send an event to every project. Signals stop when the relay runtime closes.

Each document and resource-number owner remembers that it finished its first download, so a reconnect reports `waiting-to-sync` instead of `first-download-incomplete`. When a ready connection's access reaches its scheduled expiry, the owner renews it and reconnects at once without reporting `offline`; the run after the next `ready` catches up on changes sent in between. Only a connection that fails reports `offline` and retries with backoff. The memory lasts for the owner's relay connection. A runtime restart, or making a project local and syncing it again, starts a new first download.

The native account owner sends `POST /v1/devices/presence` every 15 seconds, even without a Cloud project. The account manager updates its existing `lastSeenAt`; device lists derive `online` from that timestamp and a 45-second lease using the database clock. A successful login or access renewal also proves contact. No separate stored online flag or new table is needed. Removal rejects future heartbeats; logout stops them. Other manager replicas see the same presence because PostgreSQL owns the timestamp.

The packaged document sync smoke checks the `local`, `synced` and `needs-attention` states on a compiled host. The packaged two-device smoke runs two compiled hosts against a wire-level relay peer. It checks that an interrupted first download stays `first-download-incomplete` while offline, that a connected device goes `offline` and back to `synced`, and that edits made on both devices while the project is local merge when it syncs again. The packaged account smoke checks sign-in cancellation and presence.

## Sign in once for personal and team projects

The Google session links to one stable user. The same device credential can request access to its personal account and eligible teams. Team project renewal includes the owning team account ID. Device presence, signing keys and device removal remain scoped to the signed-in user.
