import { expect } from "bun:test";
import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, expect as browserExpect, chromium, type Page } from "@playwright/test";
import { createClient } from "@pstdio/sdk/client";
import { e2eExtensions } from "../default-extensions";
import { folderProjectInput } from "../helpers/folder-project";
import { PACKAGED_DASHBOARD_BROWSER } from "./packaged-chromium";
import { runtimeAuthorization, signInBrowser, startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { createPackagedSyncPeer } from "./packaged-sync-relay.fixture";

export const waitForCloud = async (ready: () => Promise<boolean>) => {
  await browserExpect.poll(ready, { message: "Cloud project synchronization did not finish" }).toBe(true);
};
const signIn = async (client: ReturnType<typeof createClient>, origin: string) => {
  await client.account.updateCloudPreferences({ managerOrigin: origin });
  const login = new URL((await client.account.login()).url);
  const callback = new URL(login.searchParams.get("callback")!);
  callback.searchParams.set("state", login.searchParams.get("state")!);
  callback.searchParams.set("code", "fixture-code");
  expect((await fetch(callback)).ok).toBe(true);
};

const createProjectInBrowser = async (
  browser: Browser,
  host: Awaited<ReturnType<typeof startPackagedServe>>,
  folder: string,
) => {
  const page = await browser.newPage();
  try {
    await signInBrowser(page, host.descriptor);
    const picker = page.getByRole("dialog", { name: "Projects", exact: true });
    await picker.getByRole("button", { name: "Create project", exact: true }).click();
    const path = page.getByRole("textbox", { name: "Folder path", exact: true });
    await path.fill(folder);
    await path.press("Enter");
    const created = page.waitForResponse(
      (response) => response.request().method() === "POST" && new URL(response.url()).pathname === "/v1/projects",
    );
    await page.getByRole("button", { name: "Open folder", exact: true }).click();
    const response = await created;
    expect(response.status()).toBe(201);
    return (await response.json()) as { id: string; name: string };
  } finally {
    await page.close();
  }
};

const signInThroughSettingsFromEmptyPicker = async (page: Page, origin: string) => {
  const picker = page.getByRole("dialog", { name: "Projects", exact: true });
  await browserExpect(picker.getByText("No projects yet", { exact: true })).toBeVisible();
  await browserExpect(picker.getByRole("button", { name: /^(Sign in to Cloud( again)?|Cloud settings)$/ })).toHaveCount(
    0,
  );
  await picker.screenshot({
    path: join(import.meta.dir, "../../test-results/cloud-empty-project-picker.png"),
    animations: "disabled",
  });
  await picker.getByRole("button", { name: "Settings", exact: true }).click();
  await page
    .getByRole("region", { name: "Settings navigation" })
    .getByRole("option", { name: "Cloud", exact: true })
    .click();

  const settings = page.getByRole("dialog", { name: "Cloud", exact: true });
  await settings.getByRole("button", { name: "Advanced", exact: true }).click();
  await settings.getByRole("textbox", { name: "Account manager URL" }).fill(origin);
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" && new URL(response.url()).pathname === "/v1/account/cloud-preferences",
  );
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  expect((await saved).ok()).toBe(true);
  const enabled = settings.getByRole("checkbox", { name: "Enable Cloud on this device" });
  await browserExpect(enabled).not.toBeChecked();
  await browserExpect(enabled).toBeEnabled();
  await enabled.press("Space");
  await browserExpect(enabled).toBeChecked();

  const context = page.context();
  const popup = context.waitForEvent("page");
  const destination = context.waitForEvent(
    "request",
    (request) => new URL(request.url()).origin === origin && new URL(request.url()).pathname === "/v1/native-login",
  );
  await settings.getByRole("button", { name: "Sign in with Google", exact: true }).click();
  const login = new URL((await destination).url());
  const callback = new URL(login.searchParams.get("callback")!);
  callback.searchParams.set("state", login.searchParams.get("state")!);
  callback.searchParams.set("code", "fixture-code");
  expect((await fetch(callback)).ok).toBe(true);
  await (await popup).close();
};

const startClients = async (
  homes: [string, string],
  env: [Record<string, string>, Record<string, string>],
  retain: (host: Awaited<ReturnType<typeof startPackagedServe>>, index: number) => void,
  retainBrowser: (browser: Browser) => void,
) => {
  const starts = await Promise.allSettled([
    ...homes.map(async (home, index) => retain(await startPackagedServe(home, env[index]), index)),
    chromium.launch(PACKAGED_DASHBOARD_BROWSER).then(retainBrowser),
  ]);
  const errors = starts.flatMap((start) => (start.status === "rejected" ? [start.reason] : []));
  if (errors.length) throw new AggregateError(errors, "Cloud Notes runtimes failed to start");
};

const createCertificate = (root: string) => {
  const key = join(root, "key.pem"),
    cert = join(root, "cert.pem");
  const openssl = Bun.spawnSync([
    "openssl",
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    key,
    "-out",
    cert,
    "-days",
    "1",
    "-subj",
    "/CN=localhost",
    "-addext",
    "subjectAltName=IP:127.0.0.1,DNS:localhost",
  ]);
  expect(openssl.exitCode).toBe(0);
  return { key, cert };
};

interface CloudProjectFixture {
  a: ReturnType<typeof createClient>;
  b: ReturnType<typeof createClient>;
  project: { id: string; name: string };
  page: Page;
  sourceFolder: string;
  second: Awaited<ReturnType<typeof startPackagedServe>>;
  phase(name: string): void;
}

// Each case owns two cold runtimes and a cold browser; neither shares warmed resources.
export const withCloudProject = async (
  kind: "notes" | "recovery",
  run: (fixture: CloudProjectFixture) => Promise<void>,
) => {
  const startedAt = performance.now();
  const phase = (name: string) =>
    console.info(`Cloud ${kind} +${Math.round(performance.now() - startedAt)}ms: ${name}`);
  const root = await realpath(await mkdtemp(join(tmpdir(), `cloud-${kind}-`)));
  let peer: ReturnType<typeof createPackagedSyncPeer> | undefined;
  let first: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
  let second: Awaited<ReturnType<typeof startPackagedServe>> | undefined;
  let browser: Browser | undefined;
  try {
    const { key, cert } = createCertificate(root);
    peer = createPackagedSyncPeer({ key: Bun.file(key), cert: Bun.file(cert) });
    const env = { NODE_EXTRA_CA_CERTS: cert, PSTDIO_EXTENSION_WEBVIEW_BUILDS: "1" };
    const homes: [string, string] = [join(root, "a"), join(root, "b")];
    await Promise.all(homes.map((home) => mkdir(home)));
    await startClients(
      homes,
      [
        { ...env, PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions(...(kind === "notes" ? ["pstdio-notes"] : [])) },
        { ...env, PSTDIO_DEFAULT_EXTENSIONS: e2eExtensions() },
      ],
      (host, index) => {
        if (index === 0) first = host;
        else second = host;
      },
      (started) => {
        browser = started;
      },
    );
    const a = createClient({ baseUrl: first!.baseUrl, token: first!.descriptor.token });
    const b = createClient({ baseUrl: second!.baseUrl, token: second!.descriptor.token });
    phase("both runtimes and browser ready");
    const sourceFolder = join(root, kind === "notes" ? "Cloud notes" : "source");
    await mkdir(sourceFolder);
    const createSource = async () => {
      const project =
        kind === "notes"
          ? await createProjectInBrowser(browser!, first!, sourceFolder)
          : await a.projects.create(folderProjectInput({ name: `Cloud ${kind}` }, sourceFolder));
      if (kind === "notes") {
        const seeded = await a.extensions.execute("pstdio.notes.command.notes.create", {
          projectId: project.id,
          params: { title: "From device A" },
          source: "api",
        });
        expect(seeded.outcome.ok).toBe(true);
      }
      return project;
    };
    const prepareReceiver = async () => {
      if (kind === "notes") return;
      const localFolder = join(root, "local");
      await mkdir(localFolder);
      await b.projects.create(folderProjectInput({ name: "Local project" }, localFolder));
    };
    // Authoring, receiver setup and signing in the author are independent.
    const setup = await Promise.allSettled([createSource(), prepareReceiver(), signIn(a, peer.origin)]);
    const [source, receiver, signedIn] = setup;
    if (source.status === "rejected" || receiver.status === "rejected" || signedIn.status === "rejected") {
      throw new AggregateError(
        setup.flatMap((result) => (result.status === "rejected" ? [result.reason] : [])),
        "Cloud project setup failed",
      );
    }
    const project = source.value;
    phase(`source project ${project.id} created; A signed in`);
    await a.account.syncProject(project.id);
    if (kind === "notes") {
      const extension = (await a.extensions.listProject(project.id)).extensions.find(
        ({ extensionId }) => extensionId === "pstdio.notes",
      );
      expect(extension?.enabled).toBe(true);
      const endpoint = `${first!.baseUrl}/v1/projects/${project.id}/extension-publications`;
      const headers = runtimeAuthorization(first!.descriptor);
      const listing = await fetch(endpoint, { headers });
      expect(listing.ok).toBe(true);
      const records: { recordId: string; revision: string }[] = await listing.json();
      const selector = records.find(({ recordId }) => recordId === extension!.extensionId);
      expect(selector).toBeDefined();
      const published = await fetch(endpoint, {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ kind: "publish", instanceId: extension!.id, expectedRevision: selector!.revision }),
      });
      expect(published.status, await published.text()).toBe(200);
    }
    await waitForCloud(async () => (await a.account.projectSyncStatus(project.id)).offlineReady);
    phase("A offline-ready; sign in B");
    const page = await browser!.newPage({ ignoreHTTPSErrors: true });
    page.on("pageerror", (error) => console.error(`Cloud ${kind} page error:`, error.message));
    if (kind === "notes") {
      expect((await b.projects.query()).items).toEqual([]);
      expect((await b.account.status()).login).toBeNull();
      await signInBrowser(page, second!.descriptor);
      await signInThroughSettingsFromEmptyPicker(page, peer.origin);
      await waitForCloud(async () => Boolean((await b.account.status()).login));
      phase("B signed in through Settings with no local project");
    } else await signIn(b, peer.origin);
    await waitForCloud(async () => (await b.projects.query()).items.some((item) => item.id === project.id));
    await waitForCloud(async () => (await b.account.projectSyncStatus(project.id)).offlineReady);
    await waitForCloud(async () => {
      const response = await fetch(`${second!.baseUrl}/v1/workspaces?project_id=${project.id}`, {
        headers: runtimeAuthorization(second!.descriptor),
      });
      const workspaces = (await response.json()) as Array<{
        is_default: boolean;
        device?: unknown;
        root_path: string | null;
      }>;
      return workspaces.some((row) => row.is_default && row.device && row.root_path);
    });
    phase("B downloaded");
    expect((await b.projects.folder(project.id)).path).toBeNull();
    if (kind === "notes") {
      expect((await b.projects.query()).items.map(({ id }) => id)).toEqual([project.id]);
      expect((await a.account.status()).cloudProjects).toEqual([project.id]);
    }
    await run({ a, b, project, page, sourceFolder, second: second!, phase });
  } finally {
    const cleanup = await Promise.allSettled([
      browser?.close(),
      first && stopProcess(first.child),
      second && stopProcess(second.child),
      peer?.stop(),
    ]);
    await rm(root, { recursive: true, force: true });
    const errors = cleanup.filter((result) => result.status === "rejected").map((result) => result.reason);
    expect(errors, "Cloud test cleanup failed").toEqual([]);
  }
};
