# Account authority development

The private account manager owns durable account and device authority separately from synchronized project content.

## Boundary

`services/account-manager/` is a private Bun workspace. `createAccountManager(databaseUrl)` receives a separate manager PostgreSQL connection from the trusted manager process. Run `migrateAccountManager(databaseUrl, migrationsFolder)` with its generated migrations before opening authority operations. The manager and relay use separate databases and roles on the shared PostgreSQL server.

The data owner's lifecycle methods remain internal. `createManagerAuthentication(config)` embeds Better Auth 1.7.10 for Google and Microsoft sign-in, persisted human sessions and signing keys. `createManagerHandler(auth, origin)` serves auth, device login and device management. Never expose private lifecycle methods directly to untrusted bodies or send the manager connection to extensions or native clients. A supplied provider subject or account ID is not permission.

The component implements part of PS-735. The relay verifies the manager's signed access tokens: `bun run --cwd services/relay test:integration` runs the relay against the actual manager with fixture keys and an owned HTTPS fixture. Live Google configuration, deployed role/network isolation, backups and production recovery remain separate proof. See [ADR 0124](../../adrs/0124-separate-account-authority-from-content.md).

## Devices and cloud projects

A device is one client runtime. Its environment ID is its device ID. Logging in on a client registers it as a device of the user's account and gives it one device credential. That credential renews access to every cloud project of the account. There is no step per project ([0014 · RB 9.A.1](../../requirement-book/book.json), R34, R35, R37).

- `manager_devices` holds each device: account, ID, name, platform, created, last seen, removed, and the SHA-256 digest of its current credential. The plaintext credential is never stored.
- Logging in again on the same device replaces its credential and undoes an earlier removal. The device keeps its name.
- `manager_workbenches` lists the account's cloud projects. A device renews access only for those.
- Removing a device stops its renewal. Removing a cloud project stops renewal for it on every device. Access already issued stays valid until it expires.
- `manager_space_keys` holds the encryption keys of each cloud project: a project key and the key for the owner's private project data, one row per generation. The first key request for a cloud project creates generation 1. Removing a device adds the next generation of every key of the account, so the removed device cannot read data written afterward. Older generations stay. See [ADR 0085](../../adrs/0085-encrypt-sync-data-with-account-manager-keys.md).
- Every renewal updates the device's last-seen time.

Renewal prepares its signed token before opening the account transaction. Signing reads persisted keys through the connection pool, so holding an account transaction during signing can deadlock when waiting requests occupy the other connections. Before delivering the prepared token, renewal rechecks the current credential, account state, device, project membership and relay grant under the account lock. Its scope must still match the prepared claims, and the presence update must commit. A removal or credential replacement that commits during signing denies delivery. An expired preparation fails rather than returning expired access. Clients may retry that service failure normally.

## Cloud early access

Signing in and managing devices work for every active account. Cloud projects, encryption keys and new relay access require the account's `relay` feature. `manager_account_features` stores one row per account and feature, with `grantedAt`. With the default setting there is no grant, including for existing accounts after migration. A [subscription](#payments) turns Cloud on without a grant.

To skip grants, set `CLOUD_ACCESS=everyone`. Every active account and team then has the `relay` feature. This is the usual choice for a [self-hosted service](0012-portable-cloud-deployment.md#who-gets-cloud). The default is `granted`; any other value stops the manager from starting. Helm uses `manager.cloudAccess`, and the Terraform app module uses `cloud_access`.

With `granted`, an operator grants or revokes early access by the verified Google email after the person signs in once. Run these commands with the manager's private `DATABASE_URL` already set in the operator environment:

```sh
bun run --cwd services/account-manager account-feature grant --email person@example.com --feature relay
bun run --cwd services/account-manager account-feature revoke --email person@example.com --feature relay
```

For Microsoft accounts, pass the stable ID to `--account`. Read `login.accountId` from the signed-in host’s `GET /v1/account` response or use the private manager inventory. Microsoft email claims are optional and can change. [Feature grant example](0011-device-login.md#login-flow)

The production manager image includes the same command at `bun dist/account-feature.js`. An unknown, unverified or ambiguous email fails without creating an account. The command follows the stored Google subject to the product account; email itself is not the account identity. Repeating a grant keeps its original timestamp. Repeating a revoke succeeds.

Without the feature, `GET /v1/workbenches` returns an empty list, adding a cloud project returns 403, key requests return 404 and access renewal returns 401. Revoking keeps project membership and keys so a later grant resumes access. `pausedProjects` in `GET /v1/account` lists these projects, so an app can show them as paused. It does not remove devices. Tokens already issued remain valid until their existing expiry. The relay continues to verify only the manager's tokens and never reads feature grants.

`GET /v1/account` with a device credential returns `{ features: { relay: boolean } }`. The host refreshes this with project discovery. Its account status exposes the last loaded grants, or `null` before discovery or when signed out. The manager checks the current grant for every new Cloud request; cached host status is never authorization.

## Payments

The hosted service can sell Cloud per person. A service without a payment provider has no payments: every `/v1/billing` request returns 404, and grants or `CLOUD_ACCESS` decide who has Cloud.

One subscription belongs to the personal account of the person who pays. It covers that person, every team they own and everyone in those teams. The payer buys a number of seats. Each different person in those teams uses one, and so does the payer. While a subscription is paid, `relay` is on for all these accounts. Operator grants keep working next to it, and the people in a team with a grant need no seat.

### Turn payments on

Payments work only in Stripe's test mode until Teams launches. The manager refuses to start with a live key.

1. In Stripe's test mode, create a product with a monthly price for one seat. Set the tax behavior of the price to inclusive or exclusive. Without it, payments are not available. Turn on Stripe Tax, because the payment page calculates it. Turn on only payment methods that support [pending updates](https://docs.stripe.com/billing/subscriptions/pending-updates), such as cards, Link and PayPal. With others, such as SEPA debit, nobody can add seats.
2. In the customer portal settings, allow changing the payment method and reading invoices. Turn off changing quantities and plans, because the manager checks that everyone keeps a seat.
3. Add a webhook for `https://<manager address>/v1/billing/events` with the events `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid` and `invoice.payment_failed`.
4. In the settings for failed payments, let Stripe retry for longer than 14 days before it cancels a subscription. Cancelling ends Cloud at once, also when some of the 14 days are left.
5. Set these values with the manager's other secrets. Helm reads them from `manager.runtimeSecret`, Terraform from `manager_secrets`.

| Setting | Value |
| --- | --- |
| `BILLING_PROVIDER` | `stripe` |
| `BILLING_SECRET` | The secret or restricted test key |
| `BILLING_EVENT_SECRET` | The signing secret of the webhook |
| `BILLING_SEAT_PRICE_ID` | The ID of the price for one seat |

A missing value, or a provider together with `CLOUD_ACCESS=everyone`, stops the manager from starting.

To change the price, create a new price on the same product and set its ID. People who subscribed before keep paying their old price. The payment page always uses the currency of the price, so it asks for the same amount as the app. Amounts exist only at the provider. Do not write them in code, documentation or tests.

If a request answers 503, the log entry `billing.unavailable` names the reason.

### Requests

All requests except the last two carry a device credential and act for its personal account.

| Request | Result |
| --- | --- |
| `GET /v1/billing` | State, currency, interval, whether tax is included, lines, total, used seats, and the date of the next payment, the end or the pause. Without a subscription, the lines show what one costs now. |
| `POST /v1/billing/checkout` `{ seats }` | `{ url }` of the payment page. An open page is used again while its number of seats is right. After a failed payment, it is the page that repairs the payment. |
| `GET /v1/billing/seats?seats=<number>` | What this number of seats costs now and with each next payment, and how many seats are paid already |
| `POST /v1/billing/seats` `{ seats }` | Changes the number of seats. `url` in the answer is a payment page. The new seats start after the person paid there. |
| `POST /v1/billing/portal` | `{ url }` of the page for the payment method and invoices |
| `POST /v1/billing/cancellation` `{ cancel }` | Ends the subscription after the paid month, or keeps it |
| `POST /v1/billing/events` | Receives signed events from the provider |
| `GET /v1/billing/return` | The page that the browser shows after paying |

### Seats

- Inviting and joining need a free seat. Someone who has a seat through another team of the same owner can always join. Without a free seat, these requests return 402, and the join page says to ask the owner. The link works again after the owner adds a seat.
- A new link has a place for each person who can still join, up to ten.
- A new team owner needs a seat for everyone in the team if they have a subscription.
- More seats are paid at once, for the rest of the month. Fewer seats are not refunded and lower the next payment. They can come back in the same month without another charge. The provider keeps the number of paid seats, so a restore does not charge for them again.
- If the bank wants the person to confirm a payment for more seats, the old number stays until they do. One case has no page to confirm on: the person has fewer seats than they paid for this month, and asks for more than that. If that payment does not go through at once, nothing changes, and the manager answers 402 and asks them to go back to the paid number first. If the provider gives no clear answer, the manager answers 503 and takes nothing back, because the payment can still go through. The number can then stay at the seats that are already paid, and the next payment is for that number until the person lowers it.
- Someone who leaves frees their seat. The bill changes only when the payer changes the number of seats, which cannot be lower than the people who use one.
- The manager checks the stored number of seats and never waits for the provider when someone joins. While a payment page is open, the number on that page is the limit. After the subscription ended, or the page closed without a payment, nothing limits the teams, but Cloud is off for them.
- One device changes the seats at a time, and another one gets 423. During a change, the lower one of the old and the new number is the limit.
- If you remove the operator grant of a team, its people stay. They need seats from then on, so nobody new can join until the owner has bought enough.

### How the state stays correct

`manager_subscriptions` stores what the provider said last. An event only names the customer to read again, so events may arrive late, twice or in another order.

- After a failed payment, the state is `late` and Cloud stays on until 14 days after the start of the period that was not paid. Later failures and a restored database do not extend this. When the 14 days are over or the subscription has ended, new Cloud access is refused. Projects, memberships and keys stay, and paying resumes sync.
- Every hour and at each start, the manager reads all subscriptions. If the provider cannot list them, it tries again every minute. One customer that cannot be read is reported as `billing_sync_failed` and does not hold up the others. This repairs missed events, and finds subscriptions again after a [restore](#recovery), because snapshots do not include them.

Several services can share one Stripe account. Each customer stores the address of its service, and other services ignore it. To end a subscription by hand, cancel it in Stripe. Do not delete the customer. The log entry `billing.subscription.duplicate` names an account with more than one subscription. Cancel and refund the extra one in Stripe.

## Internal operations

| Method | Behavior |
| --- | --- |
| `provision(intent)` | Create a stable account with its current canonical issuer/subject owner. Reprovisioning cannot silently replace that owner or activate a disabled account. |
| `registerDevice(input)` | Register or log in again a device of an active account. Returns `{ accountId, deviceId, token }`. The token is returned only here. |
| `removeDevice(input)` | Remove a device. Its credential stops renewing access, and every key of the account gets a new generation. |
| `addWorkbench(input)` / `removeWorkbench(input)` | Make a project a cloud project of the account, or stop syncing it. Removing keeps the project's keys. |
| `devices(accountId)` / `workbenches(accountId)` | List the account's active devices or cloud projects, without credential material. |
| `authorize(token, workbenchId)` | Read current account, device and cloud project state. Return `{ accountId, workbenchId, deviceId }` or `null`. |
| `setFeature({ accountId, feature, enabled })` | Private operator/fixture operation. Grant or revoke a feature under the same account lock used by renewal. Never expose it as a client API. |
| `disable(intent)` | Disable account authorization and new logins. |
| `reconcile(intent)` | Apply explicit current operator ownership/lifecycle and remove every device of the account, which adds a new key generation. This is the private recovery boundary, not a user-facing ownership-transfer API. |
| `snapshot()` | Capture a consistent, versioned private manager snapshot (version 3). It includes encryption keys and excludes devices and credential digests. |
| `restore(requestId, snapshot)` | Import missing history, preserve known identities and receipts, remove every device and disable all accounts atomically. An exact completed retry preserves authority established afterward; changed input cannot reuse its ID. |
| `close()` | Close this owner's PostgreSQL connections. |

`provision`, `disable` and `reconcile` carry a stable `requestId` and `accountId`. The mutation and its safe result commit together. The same request ID cannot name another action or changed input within that account. Device and cloud project changes need no request ID because repeating them has the same result. A lost login response leaves no usable secret; the client logs in again, which replaces the credential.

The manager uses current product authority for renewal. Ordinary relay requests instead use finite signed access through the database-free `pst-account-manager/access` export. They validate signature, issuer/audience, product type, expiry and exact scope. The token's `environmentId` claim is the device ID. Removal denies renewal; issued access remains usable until its expiry. Subscriptions must close or validly renew by then. No manager-per-request/hint call or idle revocation polling is required.

## Better Auth and HTTP

Better Auth owns `/api/auth/*`, including Google, Microsoft and GitHub sign-in/callback, sessions, sign-out and public JWKS. The generic human `/token` route is disabled. Product access comes only from current device renewal authority. Account linking is disabled, so matching email cannot transfer provider identity. Device login maps the verified issuer and subject to its account. Microsoft uses its tenant-specific v2 issuer and application-scoped `sub`. Its internal Better Auth email value is scoped to that identity, so Google and Microsoft may hold separate accounts even if they report the same email.

| Route | Caller and result |
| --- | --- |
| GET /v1/native-login, /v1/native-callback | Browser. Starts the selected provider’s sign-in (Google by default) and returns a single-use code to the native loopback callback. |
| POST /v1/device-login | Provider session and the manager's exact Origin. Body `{ deviceId, name, platform, provider? }`. If supplied, `provider` must match the session. Finds or creates the user's account, registers the device, and returns its credential and the relay origin. |
| POST /v1/environment-access | Device credential plus JSON workbenchId; returns finite token and expiresAt. |
| GET /v1/account | Device credential. Returns the account's feature grants. |
| GET /v1/devices | Device credential. Returns this device's account and device IDs and the account's devices. |
| POST /v1/devices/:id/rename, /v1/devices/:id/remove | Device credential. Rename or remove a device of the same account. |
| GET /v1/workbenches | Device credential. Lists the account's cloud projects. |
| POST /v1/workbenches/:id, /v1/workbenches/:id/remove | Device credential. Make a project a cloud project, or stop syncing it. |
| GET /v1/workbenches/:id/keys | Device credential. Returns `{ project, personal }`, each a list of `{ generation, secret }` from oldest to newest, and creates generation 1 on the first request. 404 when the account has no such cloud project. |

The provider session is needed only to log in. Login uses the account that provider identity already owns. New accounts derive their ID from the verified issuer and subject. Continue using the same provider and, for Microsoft, the same account and application registration to return to that account. Devices of one account manage each other. A device can never see or change the devices or cloud projects of another account. Operator lifecycle and recovery remain private. See [device login development](0011-device-login.md) for the supported browser and CLI flow. Errors discard sensitive causes and responses use no-store.

The Bun listener requires DATABASE_URL, MANAGER_ORIGIN, RELAY_AUDIENCE, BETTER_AUTH_SECRET, SESSION_LIFETIME_SECONDS, SESSION_UPDATE_AGE_SECONDS and ACCESS_LIFETIME_SECONDS. Configure at least one complete Google, Microsoft or GitHub credential pair. Omit unused providers. Google requires GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Lifetimes are positive explicit policy, with update age below session lifetime. Origins use HTTPS. MANAGER_HOST/PORT select the listener; optional paired MANAGER_TLS_CERT/KEY paths supply TLS when it terminates in this process. A trusted HTTPS ingress can terminate TLS instead. Configure Google's callback as MANAGER_ORIGIN followed by /api/auth/callback/google.

### Workspace preview links

Open a preview link in a signed-out browser to see the configured sign-in providers. If the current account lacks access (403), select **Sign out to switch accounts**. This ends the browser’s Account Manager session and reopens the same link so you can sign in again. Opening a link never creates an account or registers a device.

An expired link (410) needs a new link. A missing or ended preview from Workspaces (404 or 410) requires a running preview. A preview that is still starting or has stopped can return 409. Retry temporary service failures (503) later. The error page shows only the current session’s email and provider when available. It omits workspace details, credentials and upstream response bodies.

### GitHub sign-in

1. [Register a GitHub OAuth app](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app). Use the deployment URL as the homepage. Append `/api/auth/callback/github` to MANAGER_ORIGIN for the callback, for example `https://cloud.example.org/accounts/api/auth/callback/github`. Leave device flow off.
2. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` on Account Manager only. For GitHub-only use, omit both Google variables. The Compose example forwards configured values from the deployment environment. Keep secrets out of source control.
3. For organization checks, set both `GITHUB_ORGANIZATION` to the organization login and `GITHUB_ORGANIZATION_ID` to its stable numeric ID. This adds the [read:org scope](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps). The organization may require approval. Pending invitations and failed membership checks deny sign-in. Optionally restrict access further with `GITHUB_USER_IDS`, a comma-separated list of numeric GitHub IDs. Both restrictions apply when configured. Without either restriction, any GitHub user with a verified profile email can sign in.
4. Choose **Sign in with GitHub** in Cloud settings or run `pst login --provider github`. The provider and stable numeric ID determine ownership. The same verified address on Google and GitHub produces separate accounts. GitHub login and verified email are display fields. The internal address ending in `@github.invalid` isolates the authentication record. A GitHub address cannot satisfy a Google invitation. For GitHub recipients, share a team invitation code privately. Grant relay access by account ID using `--account`.

Run the generated manager migrations before deploying the new image. Keep the existing authentication secret stable for encrypted OAuth tokens. Preserve owner issuer `https://github.com` and the decimal user ID for recovery. After a restore, reconcile the owner and sign in again to enroll a fresh device. Never remap ownership from the current login or email. Keep the additive profile table during image rollback and restore the matching provider configuration. Older versions cannot serve GitHub owners.

Check `GET /v1/sign-in-providers` under the manager address. Expect a boolean for each provider. On a disposable deployment, verify an approved account, a denied account, consent cancellation, preview sign-in, device restart and revocation. Test equal addresses with separate providers. Confirm that team invitations and relay grants stay with their intended accounts.

These settings restrict **new GitHub logins**. Organization changes do not import teams or revoke sessions and devices. For offboarding, disable the personal account, revoke devices and sessions, remove team memberships and grants, and cancel outstanding invitations. Remove the user from admission on every provider they can use. Verify that sign-in and device renewal fail and allow previously issued access tokens to expire.

### Restrict sign-in

Set `SIGN_IN_ALLOWLIST` in the Account Manager runtime Secret to a nonempty JSON array. This list controls Google and Microsoft sign-ins. Each entry identifies either a verified Google email address or a Microsoft Entra user by tenant ID and user object ID. If GitHub is enabled alongside this list, explicitly configure `GITHUB_USER_IDS` as well.

```json
[
  { "email": "operator@example.org" },
  { "microsoft": { "tenantId": "11111111-1111-4111-8111-111111111111", "objectId": "22222222-2222-4222-8222-222222222222" } }
]
```

Microsoft email addresses can change. Use the directory IDs from the user's Entra record. An entry for a Google email grants no Microsoft access. An unlisted identity cannot start a new session. Existing sessions and enrolled devices retain their current access.

For Helm deployments, set `manager.restrictSignIn` to `true` so Kubernetes requires the key. To migrate, replace `manager.restrictGoogleSignIn` and `ALLOWED_GOOGLE_SIGN_IN_EMAILS` together with the new setting and a versioned Secret. Include each previously approved Google address and any approved Microsoft identities. Roll out the new manager image and chart with the new Secret. Restart the manager after editing the list. Leaving the list unset allows unrestricted Google and Microsoft sign-in when enabled. GitHub restrictions still apply independently.

Keep the previous image, chart and Secret together for rollback. Older images ignore `SIGN_IN_ALLOWLIST`, so rolling back the image alone can open sign-in to everyone.

### Microsoft Web application registration

1. In Microsoft Entra **App registrations**, register a Web app for **Accounts in any organizational directory and personal Microsoft accounts**. Prompt Studio uses the public Microsoft cloud with the v2 `common` authority. Organization consent and Conditional Access policies still apply. [Microsoft OpenID Connect](https://learn.microsoft.com/en-us/entra/identity-platform/v2-protocols-oidc)
2. Under **Authentication**, register the Web redirect URI `<MANAGER_ORIGIN>/api/auth/callback/microsoft`. Include the full HTTPS service path, for example `https://base.prompt.studio/accounts/api/auth/callback/microsoft`. Add a separate exact callback for any staging manager you intend to use. Keep the platform type Web and use standard Microsoft signing keys. App-specific claims-mapping signing keys are outside this registration.
3. Set `MICROSOFT_CLIENT_ID` to the public Application (client) ID and put the client secret **value** in the account-manager secret store as `MICROSOFT_CLIENT_SECRET`. Configure both or leave both unset. The manager requests only `openid profile email`; it needs neither Microsoft Graph permissions nor implicit flow. Device and relay renewal use Prompt Studio credentials.
4. Deploy the updated manager before the Cloud UI and check both the existing Google path and Microsoft consent from a personal account and a work or school account using Cloud settings. Record the manager origin, callback, app client ID, account class and outcome. Keep secret values, tokens, and sign-in URLs out of evidence.

The Application (client) ID forms part of the Microsoft subject’s stability. Rotate the secret on the existing registration to preserve ownership.

## Addresses with a path

MANAGER_ORIGIN and RELAY_AUDIENCE are HTTPS addresses and may include a path, so both services can share one host, for example `https://base.prompt.studio/accounts` and `https://base.prompt.studio/relay`. The proxy in front of each service removes that path before forwarding, so the services keep serving at `/`. The manager uses its full address for the provider callbacks, the native sign-in callback and the token issuer, and adds its path back before Better Auth handles a request. Browser `Origin` checks still compare the origin without the path. Clients join every request path under the address they were given.

Build the production image with `docker build -f infra/account-manager/Dockerfile .`. Apply generated migrations through operator tooling first. The slim runtime needs no source mount or dependency install. Never put secrets in command arguments, URLs or logs.

The independent verifier receives only issuer, audience and a public JWKS. It imports no manager database or signing configuration. Keep public keys available for all unexpired access they cover. The library persists signing material outside content; deploying or rotating trust is an operator responsibility. See [Google configuration](https://better-auth.com/docs/authentication/google), [JWT/session separation](https://better-auth.com/docs/plugins/jwt) and [Drizzle integration](https://better-auth.com/docs/adapters/drizzle).

## Recovery

Keep manager and content recovery separate. Restoring content must not call manager restore. Preserve current manager state when it survives recovery.

An owned manager restore uses a new immutable operator request ID. It first validates snapshot account/workbench relationships and receipt result ownership. It rejects a snapshot receipt whose fingerprint or result conflicts with a known request, and a snapshot key whose secret differs from a stored key. Its transaction imports missing account/workbench identities, encryption keys and receipts, retains all known history and current owner metadata, removes every device and disables every known or imported account. Historical identities are not permission. Even an account created after the snapshot stays disabled, and replaying its completed provision cannot create new authority.

The operator then establishes current ownership/lifecycle with a new reconciliation intent. Every device then signs in again with its original provider. Owned restore preserves known completion history; it does not recover unknown history absent from an external backup.

Feature grants are current operator access policy and are excluded from historical snapshots, like device credentials. A restore preserves surviving feature rows; restoring into an empty database grants no features. After recovery, the operator checks current early access and grants it again when needed. Full database backups include the feature table.

Restore receipts live outside account snapshots. Existence records committed completion, so a retry after a lost response cannot disable fresh registrations. Another intentional restore needs another request ID. Shared/exclusive PostgreSQL transaction locks serialize restore and authority mutations; snapshot reads use repeatable-read isolation.

Restore inserts account, workbench, key and receipt history in bounded SQL batches inside that same transaction. Snapshot size does not change the atomic recovery boundary. Credential lookups use the unique digest index on `manager_devices`.

This snapshot is private operator data. It contains account identities, request metadata and every encryption key, so losing the manager database never makes relay data unreadable (R14). Store it apart from relay backups: together they can read project data. It excludes credentials and library signing keys, and is not encrypted backup tooling or a public content export. Owned restore deletes library sessions and pending verifications, preserves provider identity/signing material and denies fresh renewal until reconciliation. Already issued access retains its expiry; preserve public verification trust accordingly. A complete stale database/key backup recovery remains a separate validation gate.

## Validate in Docker

From the repository root:

```sh
bun install --frozen-lockfile
bun run --cwd services/account-manager test:integration
bun run --cwd services/account-manager lint
bun run --cwd services/account-manager build
```

The isolated command starts its own PostgreSQL container, creates distinct manager and relay roles/databases, runs real-store tests, then builds and runs `Dockerfile.smoke`. It checks stable provider mapping with actual Better Auth verification against an owned HTTP key fixture, sessions/logout, device login, renewal/removal/expiry, scope, recovery and the original authority workload. The Google fixture routes only public-key transport to an owned server; it is not live Google evidence.

The smoke imports the actual bundled authority, starts the actual bundled HTTPS manager with run-owned TLS, and runs a separately bundled verifier with an empty environment. No manager DB or secret enters that verifier. Issuance, denied renewal after device removal, retained unexpired access during manager outage and clean shutdown are proved without source mounts or runtime installs. Only the smoke image includes OpenSSL for fresh fixture certificates; the production image stays slim.

The Linux isolated infrastructure CI job runs the source suite and built image explicitly, alongside the relay checks. Manager changes select that job. Cross-platform package checks still build and lint this private owner; it has no ordinary `test` target that would launch Linux containers from Windows. Existing allowances and workloads remain unchanged. For a focused source file, append its path to `test:integration`, such as `src/recovery.p1.integration.ts`; the built smoke still follows a passing source run.

Each run prints `manager-authority-<uuid>`. Its PostgreSQL data, containers and internal network belong to that run and are removed in cleanup. It publishes no host ports and mounts source read-only only in the source tester. The built smoke has no source mount. Fixture credentials are test-only. The developer application's database and unrelated Docker projects are never opened or changed.

Docker allocates the fixture network automatically. `MANAGER_TEST_SUBNET` remains an explicit diagnostic override; local review clears inherited overrides. Role-denial success proves this fixture's permissions; live hosting must configure and validate its own manager/relay separation.

## Team accounts

A personal account ID remains the stable user ID for existing devices and private spaces. Team accounts have a separate ID and explicit team and project grants. The relay token carries the owning account ID and the signed-in user ID. The relay routes shared data by account and project, and checks private spaces by user.

With `CLOUD_ACCESS=granted`, a team starts with early access disabled. Grant or revoke Cloud relay access for a specific team with `account-feature grant --account-id <team-account-id> --feature relay` or the matching `revoke` command. Email lookup continues to target a verified personal account.

Snapshots keep team ownership, project grants and key history. Restoring an existing team preserves its current membership. Restored accounts remain disabled until operator reconciliation. For a team, reconcile its state without supplying a Google owner.

## Team invitations and member authority

A Google invitation matches the verified email associated with the signed-in Google subject. A Microsoft invitation matches the Entra tenant and user object IDs from a verified Microsoft ID token. The manager stores a digest of each invitation secret. Microsoft sign-in still uses issuer and subject as the stable Prompt Studio account identity. The link carries the secret in the URL fragment. The landing page exchanges it in same-origin POST bodies after sign-in. Team membership operations take the team account lock, the same lock used before issuing scoped renewal and keys.

Snapshots capture the current team members. Invitation links are excluded from backups, and a restore cancels outstanding invitations on the surviving manager. A historical snapshot leaves the current roster on surviving teams intact.

The manager records the latest verified address from the Google sign-in claim separately from the cached auth profile. Older claims cannot overwrite it. People with older sessions may need to sign in again before accepting an invitation. Removing a member closes earlier invitations for that person, including links issued to a former address.

### Desktop invitation codes

The owner can create a code with `POST /v1/teams/:teamId/invite-codes` and an empty JSON object. The response contains its ID, secret code and expiry. The secret is returned once; `GET` on the same route lists only IDs and expiries. Codes contain 256 random bits, expire after 24 hours and store only their SHA-256 digest. Cancel a code through the existing invitation cancellation route. Targeted Google and Microsoft invitations retain their recipient checks and seven-day lifetime.

A code can be transferred to any signed-in person. Inspect and accept it through the existing invitation endpoints, putting the code in the JSON `secret` field. Acceptance consumes it under the team lock. A retry by its successful recipient returns the same team; a different recipient cannot reuse it. Joining grants team membership only, with project access assigned separately unless the team opens all projects to its members. Removing a member cancels all outstanding desktop codes, so a code they held cannot admit a fresh identity. Ask the owner for a new code if another pending invitation is affected. Restore also cancels outstanding codes.

Deploy the manager and its generated migration before exposing code creation in native clients. Rehearse against a disposable database first, retaining a recovery point and the current image digest. Before rolling back to a manager image that predates codes, stop candidate instances from issuing or accepting invitations, cancel every pending untargeted code, and verify none remain pending. Use the candidate owner's code-list and cancellation APIs for every team, or an approved operator database procedure. Older targeted-invitation readers cannot interpret a live code row; expired rows may also become active if a clock changes, so cancel pending codes regardless of expiry. Keep the additive schema migration applied during an image-only rollback: existing targeted rows remain valid, and accepted-code history still prevents replay. Re-enable issuance only after a code-capable manager is running again. An image predating Microsoft invitation support also needs the separate Microsoft-compatible rollback and recovery checks in the [hosted acceptance guide](0023-microsoft-team-cloud-acceptance.md).

### Invite links

The owner creates a link with `POST /v1/teams/:teamId/invite-links` and `{ "workbenchId"?: string, "reset"?: true }`. The response contains `id`, `url`, `expiresAt` and `usesLeft`. A link lasts 7 days and has 10 places. It is stored in the same table as the other invitations, with a value in `usesLeft`. The lists of codes and invitations leave links out. Only the digest is stored, so a link cannot be shown again. A new link therefore leaves earlier ones working, and `reset` cancels them all.

Joining takes the team lock, adds the member and their projects, and takes one place in the same transaction. Someone who is already a member uses no place. `workbenchId` only names the project that the app opens after joining and gives no access. Removing a member cancels all links of the team, as it does for codes. A member who leaves cancels codes but no links, so they cannot stop a link that others still need. An earlier link never readmits the same account after it left or was removed.

The page names the team and its owner before sign-in, because whoever has the link can join. A link that is used up, expired or reset always gives the same message and no longer names the team. The routes for installed apps, `/v1/team-invitations/inspect` and `/v1/team-invitations/accept`, keep their answers and also accept a link's secret.

A manager image from before invite links reads a link as a code for one person. Before such a rollback, cancel all pending rows that have a value in `usesLeft`.

## Team project grant removal

The manager grants team project membership explicitly, including owner content access. Revoke changes are serialized under the owning account lock with key reads and the final renewal check. Removing a member or accepting their request to leave revokes their grants and rotates each affected shared generation in that transaction. Project deletion remains a separate explicit action for an owner or an assigned project member. Restore retains current team authority and the newer generation history.

An already issued relay token stays valid until its configured expiry. Team sync sends writes using the lease of its existing shared live connection. Expiry aborts jobs using the old key snapshot and reconnecting fetches current keys before posting. This cutoff leaves downloads and previously issued generations on their devices. Removing a device rotates its user's private keys, reachable shared keys, and previously issued keys for paused projects.

Each active team project grant has its own identity. Team devices include that identity when asking for renewed access or keys. The manager rechecks it under the team lock. If a device misses a revocation and later sees a new grant for the same project, it folds the older queued edits and runs the returning-device flow before reconnecting. Team members use a native build that supports grant identities. Personal access continues to use the device and project identity.

Pausing a team project ends its active grants and rotates the shared key. An owner explicitly resumes their own access when restarting sync, then grants access to the other members again. Project discovery uses a single lease and only downloads the encrypted project record. While team HTTP requests are queued or streaming, their original lease expiry also cancels request admission or transfer.

## Move a project between places

A project syncs in one place: on its owner's own devices, or in a team they own. `POST /v1/workbenches/:id/move?accountId=<team>` moves it there, and without `accountId` it moves back to the owner's devices. A project that never synced is added to that place. Only the owner of both places can move a project, and the destination needs Cloud access.

- `200 {"state":"moved"}`: the project syncs in the new place.
- `202 {"state":"moving"}`: the project still syncs in its old place, and the [relay will move its data](0006-relay.md#move-a-project-to-another-account). Send the request again until it returns `200`.
- `503`: Cloud already stores this project, and `PROJECT_DELETION_RELAY_TOKEN` is not set, so the relay cannot receive the move.

Until the relay starts, a request for another place replaces the move, and a request for the current place, pausing sync or permanent deletion cancels it. After that the move always finishes. Pausing sync and permanent deletion return `409` until it has. `projectMoves` in `GET /v1/account` lists the unfinished moves that this person asked for, so all their devices can show them.

When the relay reports that it finished, one transaction changes the project's account, moves its encryption keys, adds a new shared key and grants access in the new place. The old keys travel with it because they open its history. The new key keeps later changes from people who could open the project in the old place. `movedFrom` in `GET /v1/workbenches` lists the earlier accounts, so every device can follow the project.

Starting sync at a place that a project left, or where one is about to arrive, returns `409`. Deleting a moved project permanently also ends its identity in every earlier place.

Create a team with `"membersOpenAllProjects": true` to let every member open every project in it. Members get access when they join and when a project is added, and the per-person access routes refuse changes. Teams created without it keep an access list for each project.

Snapshots hold finished and started moves and the team setting. The relay keeps the current place of each project, so restoring an older snapshot into an empty database can point at a place that a project left. Move the project again to repair it.

## Ownership consent and recovery

Ownership offers target an active member's stable user ID. Only the current owner issues or cancels an offer, and only its recipient can accept or decline. The manager verifies that both accounts remain active, updates both roles under the team lock and commits them together. Acceptance never rewrites project grants, devices, or keys.

Removing a recipient closes their pending offer. Restore closes outstanding offers and keeps the roles of existing teams. Snapshot recovery never reapplies an older offer or overwrites a surviving team with historical roles.
