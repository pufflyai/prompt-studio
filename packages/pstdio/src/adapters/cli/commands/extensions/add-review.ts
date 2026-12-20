import { homedir } from "node:os";
import { resolve } from "node:path";
import { type InspectGitHub, type InstallTarget, inspectGitHubSchema, installTargetSchema } from "pst-api-contracts";
import { manifestFields } from "pst-extensions";
import { expandHomePath } from "pst-paths";
import type { apiClient } from "@/features/api-client";
import type { localExtensionSourceRequest } from "@/features/extensions/local-source-request";
import { isLocalExtensionSource } from "@/features/extensions/upload-source";
import type { ExtensionsAddArgs } from "./shared";

type Review = Pick<ReturnType<typeof apiClient>["extensions"], "inspectGitHub" | "inspectInstallTarget"> & {
  ask?: (question: string) => Promise<string | null>;
  log: (message: string) => void;
};

export const parseSource = (args: ExtensionsAddArgs) => {
  const local = isLocalExtensionSource(args.source);
  const github = !local && /[:/@]/.test(args.source);
  const refs = (["branch", "tag", "commit"] as const).filter((kind) => args[kind] !== undefined);
  if (args.link && (!local || args.source.endsWith(".tgz")))
    throw new Error("--link needs a folder path, such as ~/OneDrive/extensions/my-extension.");
  if (args["expected-target"] !== undefined && (!args.force || !args["expected-target"]))
    throw new Error("Use --expected-target with --force when replacing an extension or switching copies.");
  if (github) {
    if (refs.length > 1) throw new Error("Choose only one of --branch, --tag or --commit.");
    const kind = refs[0];
    const parsed = inspectGitHubSchema.safeParse({
      url: args.source,
      ...(kind && { ref: { kind, value: args[kind] } }),
      ...(args.path !== undefined && { path: args.path }),
    });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message);
    return { kind: "github", input: parsed.data } as const;
  }
  if (refs.length || args.path !== undefined || args["trust-source"])
    throw new Error(
      "Git options require a GitHub URL. Try pst extensions add https://github.com/acme/tools --branch main --path extensions/tool",
    );
  if (local) return { kind: "local" } as const;
  if (!/^[a-z][a-z0-9-]*\.[a-z][a-z0-9-]*$/.test(args.source))
    throw new Error("Use the full PSX ID publisher.name, an HTTPS GitHub repository URL or a path like ./tool.");
  return { kind: "catalog" } as const;
};

// Keep untrusted metadata on a single line, including in interactive prompts.
const plain = (value: string) => value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, "�");

const showTarget = (target: InstallTarget, deps: Review) => {
  const { existing, host, project, scope, installName, id } = target;
  deps.log(plain(`Install ${id} on ${host} for ${project} (${scope}, ${installName})`));
  if (!existing) return;
  const { affectedProjects, otherAffectedProjectCount, source, version, localEdits, activeSource, switchOnly } =
    existing;
  if (switchOnly || activeSource)
    deps.log(
      plain(
        `${project} will switch from ${activeSource ?? source}. Prompt Studio will keep that copy and its local changes.`,
      ),
    );
  if (!switchOnly) {
    deps.log(plain(`Replace ${existing.id} ${version ?? ""} from ${source}. Local edits: ${localEdits}.`));
    if (localEdits !== "none") deps.log("Back up local changes before replacing this copy. They may be lost.");
  }
  const affected = [...affectedProjects];
  if (otherAffectedProjectCount) affected.push(`${otherAffectedProjectCount} more`);
  if (affected.length) deps.log(plain(`Affected projects: ${affected.join(", ")}`));
};

export const showTargetConflict = (details: unknown, deps: Review) => {
  const target = installTargetSchema.safeParse(details);
  if (!target.success) return;
  showTarget(target.data, deps);
  const token = target.data.existing?.expectedTarget;
  if (token && /^[a-f0-9]{64}$/.test(token))
    deps.log(`Review the change, then repeat with --force --expected-target ${token}`);
};

const reviewTarget = async (
  target: InstallTarget,
  args: ExtensionsAddArgs,
  deps: Review,
  unapprovedCommit?: string,
) => {
  showTarget(target, deps);
  const { existing } = target;
  const expectedTarget = existing?.expectedTarget;
  const supplied = args["expected-target"];
  if (supplied && supplied !== expectedTarget)
    throw new Error("The destination changed. Review it again without --expected-target.");
  const retry = existing ? ` --force --expected-target ${expectedTarget}` : "";
  if (!deps.ask && unapprovedCommit !== undefined)
    throw new Error(`Review the source, then repeat with --commit ${unapprovedCommit} --trust-source${retry}`);
  if (existing && (!args.force || (!supplied && !deps.ask)))
    throw new Error(`Review the change, then repeat with${retry}`);
  if (unapprovedCommit !== undefined || (existing && !supplied)) {
    const action = existing ? "Replace the installed copy" : "Trust and install this extension";
    const answer = await deps.ask?.(`${existing?.switchOnly ? "Switch to this copy" : action}? [y/N]`);
    if (!/^y(es)?$/i.test(answer?.trim() ?? "")) throw new Error("Install cancelled.");
  }
  return { force: Boolean(existing), expectedTarget };
};

export const githubRequest = async (projectId: string, args: ExtensionsAddArgs, input: InspectGitHub, deps: Review) => {
  const { url, commit, candidates } = await deps.inspectGitHub(projectId, input);
  if (input.ref?.kind === "commit" && commit !== input.ref.value.toLowerCase())
    throw new Error("The inspected revision differs from the requested commit. Inspect again.");
  deps.log(plain(`${url} (${input.ref?.value ?? "HEAD"}) @ ${commit}`));
  if (!candidates.length)
    throw new Error("No extensions found. Check the revision and the folder containing package.json.");
  for (const [index, c] of candidates.entries()) {
    deps.log(
      plain(`${index + 1}. ${c.id} ${c.version} — ${c.path} (${c.scope}, ${c.incompatibleReason ?? "compatible"})`),
    );
  }
  let index = 0;
  if (candidates.length > 1) {
    if (!deps.ask) throw new Error("Choose an extension using --path, --commit <full SHA> and --trust-source.");
    const selection = await deps.ask("Choose an extension number, or press Enter to cancel.");
    if (!selection?.trim()) throw new Error("Install cancelled.");
    index = Number(selection) - 1;
  }
  const selected = candidates[index];
  if (!selected) throw new Error("Choose a listed extension number.");
  if (selected.incompatibleReason) throw new Error(plain(selected.incompatibleReason));
  const { id, scope, path, extensionPack } = selected;
  const github = { url, commit, path };
  const installName = args.name ?? id;
  const target = await deps.inspectInstallTarget(projectId, { id, scope, github, installName });
  deps.log(plain(`Selected ${id} at ${path}. This code can run on the installation host.`));
  if (extensionPack?.length) deps.log(plain(`Pack members: ${extensionPack.join(", ")}`));
  const trusted = input.ref?.kind === "commit" && args["trust-source"] === true;
  return {
    ...(await reviewTarget(target, args, deps, trusted ? undefined : commit)),
    installName,
    skipInstall: args["skip-install"],
    source: { kind: "github", ...github, expectedId: id, trustSource: true },
  } as const;
};

const uploadTarget = async (upload: FormData) => {
  const file = upload
    .getAll("files")
    .find((part): part is File => part instanceof File && part.name === "package.json");
  if (!file) throw new Error("Choose a folder containing package.json.");
  const manifest = JSON.parse(await file.text());
  if (typeof manifest?.publisher !== "string" || typeof manifest?.name !== "string")
    throw new Error("Provide publisher and name in package.json.");
  const { metadata, key, error } = manifestFields(manifest);
  if (error) throw new Error(error);
  const scope = (metadata as { scope?: unknown } | undefined)?.scope ?? "user";
  if (scope !== "user" && scope !== "repo") throw new Error(`Use user or repo for ${key}.scope.`);
  return {
    id: `${manifest.publisher}.${manifest.name}`,
    scope,
    installName: String(upload.get("installName") ?? upload.get("folderName")),
  } as const;
};

export type AddReview = Review & {
  cwd: () => string;
  upload: (
    source: string,
    options: Parameters<typeof localExtensionSourceRequest>[2],
    projectId: string,
  ) => ReturnType<typeof localExtensionSourceRequest>;
};

export const folderRequest = async (projectId: string, args: ExtensionsAddArgs, deps: AddReview) => {
  const path = resolve(deps.cwd(), expandHomePath(args.source, homedir()));
  const options = { installName: args.name, skipInstall: args["skip-install"] };
  const request = args.link
    ? ({ ...options, source: { kind: "host-folder", path, link: true } } as const)
    : await deps.upload(args.source, options, projectId);
  const input =
    "upload" in request && request.upload
      ? await uploadTarget(request.upload)
      : { hostFolder: path, installName: args.name };
  const target = await deps.inspectInstallTarget(projectId, input);
  deps.log(plain(`Selected ${path}`));
  const approval = await reviewTarget(target, args, deps);
  const fields = { ...approval, expectedId: target.id, expectedScope: target.scope };
  if ("upload" in request && request.upload) {
    for (const [key, value] of Object.entries(fields)) if (value !== undefined) request.upload.set(key, String(value));
    return { upload: request.upload };
  }
  return { ...request, ...fields, expectedSource: target.expectedSource };
};
