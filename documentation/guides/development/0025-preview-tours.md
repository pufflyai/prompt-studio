# Give a preview a welcome tour

Set up a tour for every runnable Prompt Studio preview you build for review. Each tip highlights one control. Clicking it performs the real action and advances the tour. **Next** appears only when the next control is visible. It advances without performing an action. The tour starts where its first control is and stays hidden on other pages. **Skip tour** dismisses the guide. **Dev tools → Restart tour** starts again with the reviewer's changes intact.

## Describe the demo

Write a new tour for each change in a temporary JSON file outside the checkout. The [example tour](../../../.pstdio/extensions/pstdio-dev/src/tour/example.json) shows the format and demonstrates a feature flag. Do not reuse its steps. Use plain text in the reviewer's language.

- In `setup`, describe the demo, starting state and any limits such as sample data or disconnected services. This is the agent's setup record. Prepare that state yourself.
- Write one or more `steps`. Each card shows only its `action`. Use a single short instruction with the control's exact label. Include the demo's purpose in the first instruction. Avoid restating information already visible on screen or in a previous tip.
- Lead the reviewer to the change. Every earlier click must lead toward the final control. Start in Dev tools only when the change is behind a feature flag.
  - End on a control the change adds or alters.
  - If no control changes, end on an existing control that exercises the change, such as **Save** for a fix that prevents duplicate saves.
  - If the change happens automatically and no control triggers it, prepare the result in the demo and end on a control that reveals it. For example, open the inbox to show a notification created through the API.
- If a menu can close or a control can disappear, provide an optional `recovery` instruction explaining how to reveal it. This replaces the action while the target is missing.

### Combine several changes

One preview can carry a tour for each change. Put the tours in a JSON array and give each a short `title`. Add an optional `reference`, such as the ticket and PR number, to tell similar changes apart.

```json
[
  { "title": "Extensions open in a dialog", "reference": "PS-101 · #201", "setup": "…", "steps": [] },
  { "title": "Simpler workspace settings", "reference": "PS-102 · #202", "setup": "…", "steps": [] }
]
```

Fill in the `steps` for each tour as described above. The first tip points to **Dev tools**, where **Review tours** lists them all. Choosing one starts it on the current screen, so begin every tour with a control that is always visible, such as a sidebar entry. Finished and skipped tours are marked **Seen** until the browser tab closes. Choose a tour again to replay it. A preview with one tour keeps **Restart tour**.

## Attach each tip to a control

Set `target` to a CSS selector for a single clickable element. Use a stable attribute from the running app. Avoid positional selectors, generated IDs and screen coordinates.

- For a dashboard control, use a selector such as `[data-status-bar-item='pstdio.dev.status-bar-item.feature-flags']`. Copy the attribute from the running app, not from a guess.
- Inside a sandboxed extension view, also set `view` to the host's exact `data-workbench-view` value. The selector runs inside that view. For example, the Dev tools popover has `view` set to `pstdio.dev.view.feature-flag-controls`. The selector `label:has(input[aria-label='Teams'])` highlights the visible switch around its hidden checkbox.
- The example uses English labels. Match the labels to the preview language when targeting translated controls.
- Choose the steps in the order the reviewer can perform them. Start with a control on the page the demo opens. If a click opens a menu, put the menu item in the next step. The tour waits for it to appear. Prepare the starting state so the same actions work in the reviewer's browser.

Keep it short. The text travels in the launch command and may appear in logs. Leave out secrets, private links and personal data. Do not commit the temporary file.

## Launch and check

For Cloud, follow the [launch-cloud-demo skill](../../../extensions/cloud-control/skills/launch-cloud-demo/SKILL.md). Run this repository's launcher from the repository root.

```sh
bun run demo --tour /tmp/tour.json --ref HEAD --timeout-minutes 60
```

Use the reviewed commit for a PR (004.1.12). Omit `--ref` to include working changes. Save the returned run and workspace IDs. Open the private preview through Cloud Control. The demo launcher checks the tour's format before provisioning, not its targets, and passes it separately from the commit. The workspace menu’s **Run preview** opens an unguided workspace for personal use. Always use `bun run demo` when preparing a review preview.

For a local demo, choose a fresh name and use the working checkout.

```sh
bun run demo --local --name my-demo --tour /tmp/tour.json
```

Open the printed dashboard URL. When done, stop that stack with `bun run dev:isolated -- --name my-demo --down`. Ordinary isolated test runs still use [the development launcher](0001-setup.md).

Before sharing either demo, open it in a fresh browser session. Click each highlighted control. Verify that every tip points to the right element and that the expected result appears. Restart the tour from Dev tools, or run each tour under **Review tours**, and check that it works with the changes already applied. Restore any sample settings or data you changed, then reload and verify that the dismissed tour stays closed. Open a fresh browser session to check that the first tip appears again. Fix discrepancies and relaunch before handing it over.

An agent usually cannot open the signed-in Cloud preview, so it checks the tour in a local demo of the same revision before every Cloud launch. Click through every tip with browser automation and record a screenshot of each one. Launch Cloud only after each tip highlighted the intended control and each click produced the expected result. When relaunching the same revision, reuse the checked tour unchanged.

Keep Cloud URLs private. Give authorized reviewers the workspace ID so they can choose **Open app preview** in Cloud Control. Local previews stay on the developer’s machine.

## Check an extension in Cloud

Open **Extensions** and find **Extension Lab** in the project. Open
**Marmalade** and check the artwork in both the canvas and inspector.
In the browser network panel, the frame request should return 201, followed
by a runtime document, JavaScript modules, styles and an image. Relative
files load under the same private frame path. Redact that path in reports.

If the frame request fails, check the [controller revision](../../../infra/helm/README.md)
and whether the preview is still active. The sandbox needs the controller's
read-only frame route. Keep the extension's normal asset imports.
