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
  requires an owner browser credential bootstrapped by the native desktop shell.
  The shell uses a separate random secret from the protected runtime descriptor;
  ordinary API discovery never exports that secret. Generic browser login codes
  produce normal browser sessions without owner authority. Cloud login is not
  required. Declare `requiresOwnerConfirmation: true` on commands that need an
  explicit owner action. The workbench shows the command and captured inputs for
  approval, then submits that invocation. A Settings toolbar action with
  an explicit `submitLabel` and a required, always visible input marked with
  `metadata: { confirmOnSubmit: true }` uses its form submission as approval
  for its own extension's command. Show all decision-relevant inputs in the
  form. Actions without a form still require separate approval. Background browser calls,
  subscriptions, CLI-created browser links and runtime bearers have no owner
  confirmation.
- `session-request` identifies one project, device, session and canonical queued
  request (`<sessionId>:<queuePosition>`). The host creates a random opaque
  credential only after validating a durable queue dispatch. It supplies it as
  optional `HarnessStartInput.invocationToken` for compatibility with harnesses
  that forward it to a request-specific tool environment.
- `automation` identifies the exact host-claimed run and its original command
  reference. The executor checks machine credentials again before starting
  queued work. Extension-owned automations use their host-owned run as well.

Verified command handlers can pass their task or automation identity through
nested `ctx.commands.execute` calls under the existing dependency rules. Middleware,
lifecycle callbacks, and their nested calls have no verified subject. Middleware
can observe or reject a verified invocation. The host rejects attempts to change
a verified task's inputs or an owner-confirmed invocation. Owner identity applies
to the command the person approved. Each command that requires owner
confirmation needs its own confirmed workbench invocation. Isolated workers
receive identity as data. The host retains authority over its use.
`source`, metadata, environment session IDs and command parameters never prove
identity. This trust boundary does not isolate hostile code running as the same
OS user with access to the owner's host credentials.

## Native shell verification

On macOS and Linux, a supporting harness calls `input.bindCli(providerPid)`
before starting the prompt and returns `ownsCliShell(pids)` on its live
`HarnessSession`. The host gets the caller PID from a local socket, walks only
its ancestors and checks their process start times again after verification.
Exactly one live request under the matching provider must confirm the shell.
OpenCode checks the owned server's running shells for a matching PID, native
session and start time after request preparation. It omits the invocation
credential and server password from tool environments.

The local `pst` CLI asks for verification after discovery, just before command execution.
The host issues a single-use proof valid for up to ten seconds on the same
request and project. Only command execution receives it. Older hosts and
Windows use the existing request environment transport. Direct SDK callers
still need an explicit credential or a supporting environment.

## Task credential lifetime

SDK clients send `PSTDIO_INVOCATION_TOKEN` (or explicit `ClientOptions.invocationToken`)
in `x-pstdio-invocation-token`, in addition to ordinary API authentication. Both
credentials are withheld from absolute URLs on another origin. Delegated calls
reject redirects so fetch cannot forward their custom credential header. An invalid,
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

Separately released consumers must record the supporting host and SDK versions
before enabling sends. SDK declarations describe the authority contract. The
installed host enforces subject propagation and protects verified inputs. A local
source build or packed candidate establishes development compatibility.

Harness adoption is released separately. Providers that ignore `invocationToken`
continue working but their tools cannot claim a task subject. Codex requires
request-specific thread shell policy and credential rotation even when its
app-server and native thread stay warm. Do not place task credentials in a shared
app-server environment. Consumers must qualify the delivered host, SDK and
harness versions and keep outbound actions disabled if any required capability
is absent.


Owner bootstrap stays outside the generic API bearer: a runtime bearer alone can
create ordinary browser sessions, but cannot mint owner authority. A Cloud
preview must supply the separate owner bootstrap through its operator-managed
login helper before it can qualify owner actions; ordinary preview login is
unverified. Same-OS processes that read the protected descriptor still fall
within the trusted local-owner boundary.


## Owner sign-in for isolated previews

Each isolated runtime has its own protected descriptor and owner bootstrap.
The native desktop login helper, `createRuntimeLoginUrl` in
`clients/desktop/src/security/runtime-session.ts`, performs this protocol:

1. The trusted local operator selects the target runtime's protected descriptor,
   verifies its instance and origin through normal runtime discovery, and keeps
   its credentials inside the native process. Do this separately for each
   isolated preview; never reuse another runtime's descriptor or owner secret.
2. The helper posts to that origin's `/runtime/browser-login` using the ordinary
   bearer plus `x-pstdio-owner-bootstrap` from `browserOwnerToken`. The runtime
   refuses redirects. The helper receives a single-use, 60-second login link.
3. Native navigation opens that link at the same origin. The dashboard redeems
   its fragment at `/runtime/browser-session` and keeps the resulting owner
   session in that origin's browser storage. Never print the bootstrap, session
   bearer or private login link in chat, shell text, logs or public evidence.
4. Check `ctx.invocation.authority` through a read-only command using the normal
   dashboard command edge. It must report `version: 1`, the target project and
   device, and a `human` subject. A generic CLI browser link must report a null
   subject. A link from one preview must not authenticate another preview.

The native desktop uses this helper automatically when opening a supporting
runtime. A browser-only preview needs an operator-managed native login helper
with access to that preview's protected descriptor; a generic HTTP API token is
not a replacement. If the preview system cannot supply that path, owner grant
issuance and live sends remain unavailable there. This is a separate acceptance
check from a healthy dashboard shell or an authenticated ordinary browser.

*Updated at: 2026-12-11*

## Check an action on a shared resource

On main, extension API 0.7.0 adds `ctx.resources.checkAccess(resource, operation)`.
The first release covers only resources already shared with authorized members
of a Teams project. The team owner manages membership. Project members manage
project grants through Teams. The account manager verifies the device and its
current project grant online. A cached roster or an unexpired Relay credential
cannot authorize a protected action. Ordinary local and offline saves are unchanged.

The extension that owns the resource kind administers its action rules and
declares two read-only command references on the kind. Its `resolveMany`
confirms the resource exists. Its `authorizeAccess` receives a
`ResourceAccessRequest` with the canonical resource, operation and participant.
Return `{ allowed: true }` only for an action the participant can perform.
Supported operations are `view`, `join-presence`, `broadcast`,
`supply-agent-context` and `approve`. Keep the check free of side effects.
Calling that command directly cannot grant access. The host supplies the
identity and checks the project again after the owner responds.

A `ResourceParticipant` separates the signed-in person's stable account ID,
device ID and display alias. The actor is a human, an agent working on a
specific request for that person, or an automation run. A
`ResourceViewParticipant` adds a host-issued view ID. PS-1671 defines the identity
contract. PS-1672 binds it to the lifetime of a live subscription. Use the person ID
for grouping and the view ID for transient state. Never identify someone by
alias, email, host name or fields from command parameters.

Run the same check in the command applying the change, on the executing
device, for every entry point. For example, after a person confirms a dialog,
call the SDK helper immediately before writing the approval.

```ts
const participant = await requireResourceAccess(ctx.resources, card, "approve");
await recordApproval(card.id, participant.personId);
```

The helper throws if the host lacks support or cannot verify access. Discard
earlier decisions when retrying. Reject unverified callers. A successful check
does not authorize another operation, transfer control of a device or expose
private sessions. These checks cannot hide or retract records already distributed
to project members. Private record distribution and custom roles remain outside
this contract. See RB 1.A.3 and RB 6.A.32.
