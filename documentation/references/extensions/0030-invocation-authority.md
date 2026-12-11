# Invocation authority

On `main`, extension API 0.6.6 adds `ctx.invocation.authority` to command and
middleware contexts. A supporting host sets `{ version: 1, projectId, deviceId,
subject }`, including `subject: null` for an unverified caller. Older hosts omit
the field. Detect support with `ctx.invocation.authority?.version === 1`.

This is authenticated identity, not permission to perform an extension's domain
action. Extensions own their grants, destinations, expiry, revocation and quota.
Check those again before every external attempt, including work accepted earlier.
Follow RB 1.A.3, RB 1.A.4 and RB 6.A.32.

## Subjects and trust

- `human` identifies the device's local owner as `local-owner:<deviceId>`. It
  requires the host's distinct signed-in browser credential. Cloud login is not
  required. Dashboard command actions and command stream subscriptions use that
  credential. A generic runtime bearer and unauthenticated loopback traffic do
  not prove a human action.
- `session-request` identifies one project, device, session and canonical queued
  request (`<sessionId>:<queuePosition>`). The host creates a random opaque
  credential only after validating a durable queue dispatch. It supplies it as
  optional `HarnessStartInput.invocationToken`. A supporting harness forwards it
  only to that request's tool environment as `PSTDIO_INVOCATION_TOKEN`.
- `automation` identifies the exact host-claimed run and its original command
  reference. The executor checks machine credentials again before starting
  queued work. Extension-owned automations use their host-owned run as well.

The host supplies the same identity across nested `ctx.commands.execute` calls,
subject to the existing dependency rules. Middleware may replace invocation
metadata but cannot replace the host identity. Isolated workers receive identity
as data; changing the worker's copy does not change nested command authority.
`source`, metadata, environment session IDs and command parameters never prove
identity. This trust boundary does not isolate hostile code running as the same
OS user with access to the owner's host credentials.

## Task credential lifetime

SDK clients send `PSTDIO_INVOCATION_TOKEN` (or explicit `ClientOptions.invocationToken`)
in `x-pstdio-invocation-token`, in addition to ordinary API authentication. Both
credentials are withheld from absolute URLs on another origin. An invalid,
expired or wrong-project task credential yields an unverified subject and never
falls back to human identity.

The host retains only credential hashes in memory. Credentials expire after at
most 24 hours and when their provider run ends, fails, is cancelled, or loses
its active session ownership. A resumed request receives a new credential. A
host restart invalidates all prior credentials. Reattached execution does not
recover a credential. Live steering invalidates the initiating request's
credential; a harness must start a fresh request to gain a fresh identity. This
prevents later input from borrowing an earlier task grant.

## Release qualification

The host and SDK containing this API have **not yet been published**. The first
supporting versions must be recorded before separately released consumers enable
sends. The last published SDK alone does not provide this contract. A local
source build or packed candidate establishes development compatibility only.

Harness adoption is released separately. Providers that ignore `invocationToken`
continue working but their tools cannot claim a task subject. Codex requires
request-specific thread shell policy and credential rotation even when its
app-server and native thread stay warm. Do not place task credentials in a shared
app-server environment. Consumers must qualify the delivered host, SDK and
harness versions and keep outbound actions disabled if any required capability
is absent.
