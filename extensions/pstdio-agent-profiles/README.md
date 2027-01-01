# Agent profiles

Enable Agent profiles in Extensions and open Settings → Agent profiles. Choose **Add profile**, enter a name such as **Light Haiku**, then choose the harness, model and run options. You can save up to 50 profiles on this device. Projects share the profiles locally. They do not sync across devices.

Choose a profile in Sessions → Chat input suggestions, Project Planner → Workflow & automation → Reviewer model or Supervisor → Instructions → Supervisor configuration. Suggestions require a harness that can generate text. Select **Custom harness and model** to use an independent choice.

Renaming a profile keeps its settings linked. Edits affect future work. Running sessions and replies to an existing Supervisor thread keep their original model. If the harness or model goes away, restore it or choose another profile. Removing a profile leaves references unavailable.

## Use from another extension

Discover the contracts with `contractRef.forExtension({ publisher: "pstdio", name: "agent-profiles" })` and `ctx.commands.discover`. Require a single provider from `pstdio.agent-profiles` and call its command with `ctx.commands.execute`.

- `profiles.list.v1` accepts `{}` and returns `{ profiles }` in saved order. Each entry has an ID, name, harness ID, optional model and options, update time, text generation support and a reason if unavailable.
- Store only `{ profileId }` for a selected profile. Pass it to `profiles.resolve.v1` when work starts. A ready result contains `{ status: "ready", profile, harness }` with effective run options. Use that harness unchanged. A missing profile returns `{ status: "missing" }`. An unavailable choice fails the command.

Run `pst pstdio.agent-profiles --help` for the equivalent list, resolve, save and remove commands.
