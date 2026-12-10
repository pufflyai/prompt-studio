# Remote automation

Remote services can run extension commands in a project with a machine token.

A token is limited to one project, an exact list of command IDs, and an expiry time. Only commands that opt in with `automation: true` can be added to a token.

These examples assume your enabled `acme.remote` extension provides a `launch`
command with `automation: true` and a `ticketId` parameter. Replace that command
ID with your provider's published ID. Planner's normal workflow commands do not
opt into remote automation automatically.

Issue a token with the normal Prompt Studio runtime credential:

```sh
pst auth tokens issue \
  --name notion-ticket-trigger \
  --project project-id \
  --command acme.remote.command.launch \
  --expires-in 30d
```

The raw token is shown once. Store it in the calling service's secret store. Prompt Studio stores a slow hash, not the raw token.

Each token owns its runs and idempotency keys independently. To replace a credential, issue a new token with the required project and command scopes, switch the caller, and revoke the old token. The new token starts its own idempotency history.

Set the token for machine commands:

```sh
export PSTDIO_AUTOMATION_TOKEN='pst_at_...'

pst automation run \
  --project project-id \
  --command acme.remote.command.launch \
  --idempotency-key notion-page-123-revision-7 \
  --input '{"params":{"ticketId":"PS-294"}}'
```

Use one stable idempotency key for one logical request. Repeating the same key and input returns the original run. Reusing the key with different input returns a conflict.

Inspect or control a run:

```sh
pst automation status --project project-id --id run-id
pst automation events --project project-id --id run-id --after 0
pst automation watch --project project-id --id run-id
pst automation cancel --project project-id --id run-id
```

List and revoke credentials with `pst auth tokens list --project project-id` and `pst auth tokens revoke --id token-id`.

The host accepts at most 60 new runs per principal and project each minute by default. Set `PSTDIO_AUTOMATION_RUNS_PER_MINUTE` to change the limit. Idempotent retries do not consume another run. Accepted runs are stored before execution. Queued runs resume after a host restart. A run that was executing when the host stopped fails with a retryable `host_restarted` error, because extension commands cannot resume halfway. Terminal runs and their events are retained for 30 days and pruned at startup and during new-run admission.

The gated [SQLite automation primitives](../architecture/0016-remote-execution-and-automation.md#experimental-sqlite-automation)
replace this recovery contract with a process-owned registry capped at 1,000 runs and 24 hours of
terminal results. Shutdown cancels queued and active runs. After restart or eviction, status, events
and cancellation return `404 run_unknown`; retry the original request with its stable idempotency key.
The command receives the same `ctx.run.id` for deriving effect IDs. Changed input is rejected only
while the prior run is retained. External effects can repeat. This behavior is experimental and the
full API refuses the SQLite opt-in until its Phase 4 records integration exists.

*Updated at: 2026-10-06*
