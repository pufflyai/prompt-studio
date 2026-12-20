import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import type { CommandContext, JsonObject } from "@pstdio/sdk/extensions";
import { renderPrompt } from "@pstdio/sdk/prompts";
import { plannerTemplateAssets } from "../../extension-assets";
import { version as packageVersion } from "../../package.json";

export interface StoredTemplate {
  name: string;
  title: string;
  type: string;
  blobId?: string;
  deleted?: boolean;
}

export interface ResolvedTemplate extends Omit<StoredTemplate, "blobId" | "deleted"> {
  content: string;
  source: "package" | "project";
  packageVersion: string;
}

interface TemplatePreference {
  enabled: boolean;
  displayName?: string | null;
  metadata?: unknown;
}

const templateId = (ctx: CommandContext, name: string) =>
  projectCollectionItemId(ctx.storage.records.projectId, "templates", name);
const preferenceId = (ctx: CommandContext, name: string) =>
  projectCollectionItemId(ctx.storage.records.projectId, "template-preferences", name);

const readPreference = async (ctx: CommandContext, name: string) =>
  (await ctx.storage.records.get(preferenceId(ctx, name)))?.value.value as TemplatePreference | undefined;

const storedTemplate = (ctx: CommandContext, row?: { id: string; kind: string; value: JsonObject }) => {
  if (!row) return;
  const item = row.value.value as unknown as StoredTemplate | undefined;
  if (row.kind !== "templates" || (item && (typeof item.name !== "string" || row.id !== templateId(ctx, item.name))))
    throw new Error("Stored template name does not match its collection address");
  return item;
};

const loadTemplates = async (ctx: CommandContext) => {
  const overrides = new Map<string, StoredTemplate>();
  let after: string | undefined;
  do {
    const page = await ctx.storage.records.query({ kind: "templates", limit: 100, after });
    for (const row of page.rows) {
      const item = storedTemplate(ctx, row);
      if (item) overrides.set(item.name, item);
    }
    after = page.next ?? undefined;
  } while (after);
  return overrides;
};

const editTemplate = async (ctx: CommandContext, name: string) => {
  const { records, files } = ctx.storage;
  const id = templateId(ctx, name);
  const page = await records.query({ kind: "templates", where: { id }, limit: 1 });
  const previous = storedTemplate(ctx, page.rows[0]);
  return async (next?: StoredTemplate) => {
    // A reset must leave the name reusable. Records tombstones are permanent.
    const replace: JsonObject = next ? { value: { ...next } } : { reset: true };
    const result = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      observed: page.at,
      edits: [{ kind: "templates", id, replace }],
    });
    if (result.state === "refused") {
      if (next?.blobId) await files.delete(next.blobId).catch(() => undefined);
      throw new Error("Template changed. Reload and retry.");
    }
    if (previous?.blobId && previous.blobId !== next?.blobId) {
      try {
        await files.delete(previous.blobId);
      } catch (error) {
        ctx.logger.warn("Saved the template but could not remove its old attachment", { name, error: String(error) });
      }
    }
  };
};

const normalizedName = (id: string) => id.replaceAll("_", "-");
const assetByName = (name: string) => plannerTemplateAssets.find((asset) => normalizedName(asset.id) === name);

const readPackageTemplate = async (ctx: CommandContext, name: string, preference?: TemplatePreference | null) => {
  const asset = assetByName(name);
  if (!asset) return null;
  return {
    name,
    title: preference?.displayName ?? asset.title,
    type: asset.type,
    content: await ctx.packageFiles.readText(asset.path),
    source: "package" as const,
    packageVersion,
  };
};

export const listOwnedTemplates = async (ctx: CommandContext, type?: string) => {
  const [overrides, defaults] = await Promise.all([
    loadTemplates(ctx),
    ctx.storage.records.get(projectRecordId(ctx.storage.records.projectId, "template-defaults")),
  ]);
  const defaultNames = defaults?.value;
  const shippedTemplates = plannerTemplateAssets.map((asset) => ({
    name: normalizedName(asset.id),
    title: asset.title,
    type: asset.type,
  }));
  const merged = new Map(shippedTemplates.map((item) => [item.name, { ...item, ...overrides.get(item.name) }]));
  for (const item of overrides.values()) if (!merged.has(item.name)) merged.set(item.name, item);
  const preferred = await Promise.all(
    [...merged.values()].map(async (item) => ({ item, preference: await readPreference(ctx, item.name) })),
  );
  return preferred
    .filter(({ item, preference }) => !item.deleted && preference?.enabled !== false && (!type || item.type === type))
    .map(({ item: { blobId: _blobId, deleted: _deleted, ...item }, preference }) => ({
      ...item,
      title: preference?.displayName ?? item.title,
      source: _blobId ? ("project" as const) : ("package" as const),
      packageVersion,
    }))
    .sort((left, right) => {
      const defaultName = defaultNames?.[left.type];
      if (left.name === defaultName) return -1;
      if (right.name === defaultName) return 1;
      return left.name.localeCompare(right.name);
    });
};

export const readOwnedTemplate = async (ctx: CommandContext, name: string): Promise<ResolvedTemplate | null> => {
  const [row, preference] = await Promise.all([
    ctx.storage.records.get(templateId(ctx, name)),
    readPreference(ctx, name),
  ]);
  const stored = storedTemplate(ctx, row);
  if (preference?.enabled === false) return null;
  if (stored?.deleted) return null;
  if (stored?.blobId) {
    const content = new TextDecoder().decode(await ctx.storage.files.getBytes(stored.blobId));
    return {
      name: stored.name,
      title: preference?.displayName ?? stored.title,
      type: stored.type,
      content,
      source: "project",
      packageVersion,
    };
  }
  return readPackageTemplate(ctx, name, preference);
};

export const saveOwnedTemplate = async (
  ctx: CommandContext,
  input: { name: string; title?: string; type: string; content: string },
) => {
  const write = await editTemplate(ctx, input.name);
  const blob = await ctx.storage.files.put({
    name: `${input.name}.md`,
    data: new TextEncoder().encode(input.content),
    mimeType: "text/markdown",
  });
  const asset = assetByName(input.name);
  await write({
    name: input.name,
    title: input.title ?? asset?.title ?? input.name,
    type: input.type,
    blobId: blob.id,
  });
  return readOwnedTemplate(ctx, input.name);
};

export const deleteOwnedTemplate = async (ctx: CommandContext, name: string) => {
  const write = await editTemplate(ctx, name);
  const asset = assetByName(name);
  await write(asset ? { name, title: asset.title, type: asset.type, deleted: true } : undefined);
};

export const renderOwnedTemplate = async (ctx: CommandContext, name: string, data: Record<string, unknown>) => {
  const template = await readOwnedTemplate(ctx, name);
  if (!template) throw new Error(`Template not found: ${name}`);
  return renderPrompt(template.content, data);
};

export const resetOwnedTemplate = async (ctx: CommandContext, name: string) => {
  if (!assetByName(name)) throw new Error(`No package template to restore: ${name}`);
  const write = await editTemplate(ctx, name);
  const preference = await readPreference(ctx, name);
  const replacement = await readPackageTemplate(ctx, name, preference);
  await write();
  return preference?.enabled === false ? null : replacement;
};
