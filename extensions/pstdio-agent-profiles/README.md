# Agent profiles

Enable Agent profiles in Extensions and open Settings → Agent profiles. Choose **Add profile**, enter a name such as **Light Haiku**, pick an icon and color, then choose the harness, model and run options. You can also add instructions for new sessions and text generation. You can save up to 50 profiles on this device. Projects share the profiles locally. They do not sync across devices.

Open the model selector and choose **Profiles** → **Light Haiku**. The profile name and icon replace the model and run options. To edit options independently, open the selector again and choose a harness and model. Each command form remembers your last choice separately for each project in this browser.

New chats copy the profile when selected. Runtime saves its model and options as project defaults. Instructions stay out of shared defaults. When you select a profile for a new conversation or text generation, its instructions appear before the first prompt as user text.

Sessions → Chat input suggestions, Project Planner → Workflow & automation → Reviewer model and Supervisor → Instructions → Supervisor configuration keep a link to the profile. Suggestions require a harness that can generate text. Choose a model directly to switch to an independent configuration.

Renaming a profile keeps its settings linked. Edits affect future work. Running sessions and replies to an existing Supervisor thread keep their original model. If the harness or model goes away, restore it or choose another profile. Removing a profile leaves references unavailable.

## Use from another extension

Discover the contracts with `contractRef.forExtension({ publisher: "pstdio", name: "agent-profiles" })` and `ctx.commands.discover`. Require a single provider from `pstdio.agent-profiles` and call its command with `ctx.commands.execute`.

- `profiles.list.v1` accepts `{}` and returns `{ profiles }` in saved order. Each entry has an ID, name, harness ID, optional appearance, instructions, model and options, effective run options (`effectiveParams`), update time, text generation support and a reason if unavailable.
- Store only `{ profileId }` for a selected profile. Pass it to `profiles.resolve.v1` when work starts. A ready result contains `{ status: "ready", profile, harness }` with effective run options. Use that harness unchanged. A missing profile returns `{ status: "missing" }`. An unavailable choice fails the command.

Run `pst pstdio.agent-profiles --help` for the equivalent list, resolve, save and remove commands.
