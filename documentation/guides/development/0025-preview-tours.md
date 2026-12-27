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

## Prepare a fresh Cloud project

Cloud creates a project from the selected source. The tour's `setup` text does not run commands. Local installs, records, open tabs and browser preferences stay on your machine. A valid tour can remain invisible if its first target is missing.

When the reviewed revision lacks sample data, make a disposable preview commit on top of it. Keep the product code unchanged. Record the parent and preview SHAs, save the setup diff with the review evidence and keep the tour JSON outside Git. Check the diff for private data before upload.

1. In the preview commit only, add the sample sources and prepare them in [the preview script](../../../.pstdio/cloud/preview.ts). Before `createApp`, append the required extensions to the starter list. Build their dependencies first if using `skipInstall`. For a Shared board demo, include the actual board extension and the SDK it uses. A view ID in the tour cannot install a tool.
2. After project creation, use the returned project ID to open the project and create sample records before serving requests. Fail startup if setup fails. For UI Canvas, build the sample with [the Canvas CLI](../../../packages/canvas/bin/pstdio-canvas.ts) into the project's `.pstdio/extension-storage/pstdio.canvas/build`. Enable the Sessions widget and import a completed conversation with synthetic messages using the [history importer](../../../packages/pst-api/src/features/sessions/imports/import-session.ts) as a reference. Opening saved history needs no harness. Creating a new session can start an agent.
3. Send the root request to the sample's project page with its resource link. Use the generated project ID and the extension's resource identity. For Canvas, use the design link from the list command. Keep asset and API routes unchanged.
4. Check the preview SHA locally as described below, then launch it in Cloud. In a clean browser, wait for the design or board to load. Check that the first tip appears without any setup. For a session picker, target the enabled sample row and exclude disabled group headings. Check the transcript in Side while the design stays in Main.

### Run the Cloud template on loopback

For a preview-only commit, run both the template and its relay **inside** a uniquely named Docker stack ([005.8.2–4](../../guidance/0005-testing.md#8-app-isolation-and-manual-validation)). The ordinary local demo uses Vite and skips the Cloud setup script. This check uses the same [isolated launcher](../../../scripts/dev/dev-isolated.ts) with a temporary Compose override. Only Docker publishes the dashboard and readiness ports on host loopback. Never expose this test relay through a tunnel.

Follow the [development prerequisites](0001-setup.md#prerequisites). From the repository root, run the blocks in order in a fresh Bash shell. Stop if a command fails. Set `ref` to the trusted preview SHA and `tour` to the same synthetic tour file you will use in Cloud. The launcher gives the stack its own `PSTDIO_HOME`. The source archive builds in the stack's disposable project volume.

```bash
ref=HEAD
tour=/tmp/tour.json
name="tour-$(bun -e 'console.log(crypto.randomUUID())')"
echo "$name"
export PSTDIO_ISOLATED_AGENT_CREDENTIALS=0
TOUR_INPUT=$(mktemp -d)
export TOUR_INPUT
export PSTDIO_ISOLATED_COMPOSE_FILE="$TOUR_INPUT/compose.yaml"
git archive --output="$TOUR_INPUT/source.tar" "$ref"
cp "$tour" "$TOUR_INPUT/tour.json"
cat > "$PSTDIO_ISOLATED_COMPOSE_FILE" <<'YAML'
services:
  prompt-studio:
    working_dir: /workspace/project
    volumes:
      - ${TOUR_INPUT}:/tour:ro
    environment:
      PORT: "18305"
      WORKSPACE_PREVIEW_ORIGIN: https://preview.test
      HOST_DASHBOARD_PORT: ${HOST_DASHBOARD_PORT:-0}
    command:
      - bash
      - -ec
      - |
        unset PSTDIO_DEFAULT_EXTENSIONS PSTDIO_EXTENSION_SOURCE_ROOT
        tar -xf /tour/source.tar
        bun install --frozen-lockfile
        bun run build -- --scope pst-dashboard --include-dependencies
        encoded=$$(bun -e 'import { encodeTours } from "./.pstdio/extensions/pstdio-dev/src/tour/model";
          console.log(encodeTours(await Bun.file("/tour/tour.json").json()))')
        PSTDIO_PREVIEW_TOUR="$$encoded" bun --conditions=source .pstdio/cloud/preview.ts &
        node /tour/relay.mjs &
        wait -n
YAML
```

Create the relay input. The first listener maps the printed dashboard origin to a synthetic Cloud origin and handles the frame handshake. The app still verifies signed frame paths. The second listener only lets the launcher query the real seeded project with its per-run token.

```bash
cat > "$TOUR_INPUT/relay.mjs" <<'JS'
import http from "node:http";
import net from "node:net";

const host = "127.0.0.1";
const port = Number(process.env.PORT);
const browser = host + ":" + process.env.HOST_DASHBOARD_PORT;
const origin = "http://" + browser;
const cloud = "https://" + "a".repeat(32) + "-web.preview.test";
const frame = /^\/\.pc\/frames\/[\w-]{43}/;

function headers(req) {
  const h = { ...req.headers, host: host + ":" + port };
  if (h.origin === origin) h.origin = cloud;
  return h;
}

const relay = http.createServer((req, res) => {
  const from = req.headers.origin;
  const guest = from === "null" && frame.test(req.url) && req.method === "GET";
  if (req.headers.host !== browser || (from && from !== origin && !guest)) {
    return res.writeHead(403).end();
  }
  if (req.method === "POST" && from === origin && req.url.match(frame)?.[0] === req.url) {
    res.writeHead(201, { "content-type": "application/json" });
    return res.end(JSON.stringify({ path: req.url + "/" }));
  }
  const options = { host, port, path: req.url, method: req.method, headers: headers(req) };
  const upstream = http.request(options, reply => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  });
  upstream.on("error", () => res.destroy());
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
});

relay.on("upgrade", (req, socket, head) => {
  if (req.headers.host !== browser || req.headers.origin !== origin) return socket.destroy();
  const upstream = net.connect(port, host, () => {
    const lines = Object.entries(headers(req)).map(([key, value]) => key + ": " + value);
    upstream.write(["GET " + req.url + " HTTP/1.1", ...lines, "", ""].join("\r\n"));
    upstream.write(head);
    socket.pipe(upstream).pipe(socket);
  });
  socket.on("error", () => upstream.destroy());
  upstream.on("error", () => socket.destroy());
});
relay.listen(5173, "0.0.0.0");

http.createServer((req, res) => {
  if (req.method !== "GET" || req.url !== "/v1/projects/query" ||
      req.headers.authorization !== "Bearer " + process.env.PSTDIO_ISOLATED_API_TOKEN) {
    return res.writeHead(403).end();
  }
  http.get({ host, port, path: req.url }, reply => {
    res.writeHead(reply.statusCode, reply.headers);
    reply.pipe(res);
  }).on("error", () => res.writeHead(503).end());
}).listen(19841, "0.0.0.0");
JS
bun run dev:isolated -- --name "$name"
```

Open the printed **Dashboard** URL in a fresh browser session. Its root takes you to the seeded page. Use that URL for browser automation. Leave the internal `PORT` private. This checks the tour and fixtures locally. Verify Cloud sign-in separately.

After testing or a failed start, close the test tabs and stop only this stack. Keep the override until shutdown succeeds. If shutdown fails, retain the input directory and retry the same cleanup command.

```bash
if bun run dev:isolated -- --name "${name:?}" --down; then
  rm -rf "${TOUR_INPUT:?}"
  unset PSTDIO_ISOLATED_COMPOSE_FILE PSTDIO_ISOLATED_AGENT_CREDENTIALS TOUR_INPUT
fi
```

## Launch and check

For Cloud, follow the [launch-cloud-demo skill](../../../extensions/cloud-control/skills/launch-cloud-demo/SKILL.md). Run this repository's launcher from the repository root.

```sh
bun run demo --tour /tmp/tour.json --ref HEAD --timeout-minutes 60
```

Use the reviewed commit for a PR (004.1.12). Omit `--ref` to include working changes. Save the returned run and workspace IDs. Open the private preview through Cloud Control. The demo launcher checks the tour's format before provisioning, not its targets, and passes it separately from the commit. The workspace menu’s **Run preview** opens an unguided workspace for personal use. Always use `bun run demo` when preparing a review preview.

For an ordinary local demo without a Cloud setup script, use the working checkout. The local demo launcher passes the tour and unique name to `dev:isolated`.

```sh
name="demo-$(bun -e 'console.log(crypto.randomUUID())')"
bun run demo --local --name "$name" --tour /tmp/tour.json
```

Open the printed dashboard URL. When done, stop that stack with `bun run dev:isolated -- --name "$name" --down`. Ordinary isolated test runs still use [the development launcher](0001-setup.md).

Before sharing either demo, open it in a fresh browser session. Click each highlighted control. Verify that every tip points to the right element and that the expected result appears. Restart the tour from Dev tools, or run each tour under **Review tours**, and check that it works with the changes already applied. Restore any sample settings or data you changed, then reload and verify that the dismissed tour stays closed. Open a fresh browser session to check that the first tip appears again. Fix discrepancies and relaunch before handing it over.

Check the same revision locally before launch. For a preview-only setup, [run the Cloud template on loopback](#run-the-cloud-template-on-loopback). Click through every tip with browser automation and record a screenshot of each one. Launch Cloud only after each tip highlighted the intended control and each click produced the expected result. When relaunching the same revision, reuse the checked tour unchanged.

Repeat the walkthrough in the signed-in Cloud app. Reopen the same preview and check the first tip in a fresh browser session. A successful sign-in page does not verify the app. If sign-in is unavailable, label the evidence local and leave Cloud verification pending.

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
