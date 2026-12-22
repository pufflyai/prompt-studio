import { createHash } from "node:crypto";
import { basename, extname } from "node:path";
import type { ArtifactMount, Records } from "@pstdio/sdk/extensions";
import { decodeHTML } from "entities";
import { artifactCatalog } from "./artifact-catalog";
import { artifactIdFromUrl, artifactResource, artifactTarget, artifactUrl } from "./contracts";

export interface ArtifactRevision {
  id: string;
  artifactId: string;
  title: string;
  favicon?: string;
  label?: string;
  publishedAt: string;
  size: number;
  hash: string;
  source?: { workspaceId?: string; path: string };
}

interface ArtifactServiceInput {
  extensionId?: string;
  projectId: string;
  records: Records;
  ids?: Pick<Records["ids"], "create">;
  snapshots: Pick<ArtifactMount, "readText" | "writeText" | "delete">;
}

interface PublishInput {
  file_path: string;
  html: string;
  url?: string;
  favicon?: string;
  label?: string;
  workspaceId?: string;
}

const titleFromHtml = async (html: string, path: string) => {
  let title = "";
  let finished = false;
  const rewriter = new HTMLRewriter().on("title", {
    element(element) {
      element.onEndTag(() => {
        finished = true;
      });
    },
    text(chunk) {
      if (!finished) title += chunk.text;
    },
  });
  await rewriter.transform(new Response(html)).text();
  return decodeHTML(title).trim() || basename(path, extname(path));
};

export const createArtifactService = (input: ArtifactServiceInput) => {
  const { projectId, records, snapshots, ids = records.ids } = input;
  const catalog = artifactCatalog(records);
  const summaryWithName = (revision: ArtifactRevision, name?: { title: string }) => {
    const title = name?.title ?? revision.title;
    return {
      ...revision,
      title,
      revisionId: revision.id,
      url: artifactUrl(projectId, revision.artifactId, input.extensionId),
      resource: artifactResource(projectId, revision.artifactId, title, input.extensionId),
      target: artifactTarget(projectId, revision.artifactId, title, input.extensionId),
    };
  };
  const summary = async (revision: ArtifactRevision) =>
    summaryWithName(revision, await catalog.title(revision.artifactId));

  const findRevisions = async (id: string) => {
    if (!(await catalog.live(id))) return [];
    return Array.fromAsync(catalog.pages(id));
  };

  const revisions = async (url: string) => {
    const id = artifactIdFromUrl(projectId, url, input.extensionId);
    const items = await findRevisions(id);
    if (!items.length) throw new Error("Artifact not found.");
    const name = await catalog.title(id);
    return items.map((item) => summaryWithName(item, name));
  };

  const latestRevision = async (id: string) => {
    if (!(await catalog.live(id))) return;
    for await (const revision of catalog.pages(id, 1)) return revision;
  };
  const latestAt = async (url: string) => {
    const current = await latestRevision(artifactIdFromUrl(projectId, url, input.extensionId));
    if (!current) throw new Error("Artifact not found.");
    return current;
  };

  const resolve = async (id: string) => {
    const current = await latestRevision(id);
    return current ? (await summary(current)).resource : null;
  };

  // A snapshot of any revision opens its artifact with the current name.
  const resolveRevision = async (revisionId: string) => {
    const revision = await catalog.revision(revisionId);
    const resource = revision ? await resolve(revision.artifactId) : null;
    return resource
      ? { resource, target: artifactTarget(projectId, resource.id, resource.label, input.extensionId) }
      : null;
  };

  const read = async (url: string, revisionId?: string) => {
    const id = artifactIdFromUrl(projectId, url, input.extensionId);
    let revision: ArtifactRevision | undefined;
    if (revisionId) {
      if (!(await catalog.live(id))) throw new Error("Artifact not found.");
      revision = await catalog.revision(revisionId);
      if (revision?.artifactId !== id) throw new Error("Artifact revision not found.");
    } else {
      revision = await latestRevision(id);
      if (!revision) throw new Error("Artifact not found.");
    }
    return { ...(await summary(revision)), html: await snapshots.readText(`${revision.id}.html`) };
  };

  const list = async (search = "") => {
    const latest = new Map<string, ArtifactRevision>();
    for await (const revision of catalog.pages()) {
      if (!latest.has(revision.artifactId)) latest.set(revision.artifactId, revision);
    }
    const query = search.trim().toLocaleLowerCase();
    const existing = await Promise.all(
      [...latest.values()].map(async (revision) => ((await catalog.live(revision.artifactId)) ? revision : undefined)),
    );
    const items = await Promise.all(existing.filter((revision) => revision !== undefined).map(summary));
    return items.filter((item) => item.title.toLocaleLowerCase().includes(query));
  };

  const nextRevision = async (value: PublishInput, previous?: ArtifactRevision) => {
    const id = ids.create();
    const favicon = value.favicon ?? previous?.favicon;
    const revision: ArtifactRevision = {
      id,
      artifactId: previous?.artifactId ?? ids.create(),
      title: await titleFromHtml(value.html, value.file_path),
      ...(favicon !== undefined ? { favicon } : {}),
      ...(value.label !== undefined ? { label: value.label } : {}),
      publishedAt: new Date(Math.max(Date.now(), previous ? Date.parse(previous.publishedAt) + 1 : 0)).toISOString(),
      size: Buffer.byteLength(value.html, "utf8"),
      hash: createHash("sha256").update(value.html).digest("hex"),
      source: { path: value.file_path, ...(value.workspaceId ? { workspaceId: value.workspaceId } : {}) },
    };
    return revision;
  };
  const publish = async (value: PublishInput) => {
    if (!/\.html?$/i.test(value.file_path)) throw new Error("Publish a self-contained HTML (.html or .htm) file.");

    const previous = value.url ? await latestAt(value.url) : undefined;
    const owner = previous ? await catalog.live(previous.artifactId) : undefined;
    if (previous && !owner) throw new Error("Artifact not found.");
    const revision = await nextRevision(value, previous);
    const { id } = revision;
    const path = `${id}.html`;
    try {
      await snapshots.writeText(path, value.html);
    } catch (error) {
      await snapshots.delete(path).catch(() => {});
      throw error;
    }
    // Only a definitive refusal allows removing this file. A lost reply can
    // arrive after both the revision and the artifact identity were saved.
    if (!(await catalog.publish(revision, owner))) {
      await snapshots.delete(path);
      if (previous && !(await catalog.live(previous.artifactId))) throw new Error("Artifact not found.");
      throw new Error("Revision already exists.");
    }
    return summary(revision);
  };

  const rename = async (url: string, value: string) => {
    const title = value.trim();
    if (!title) throw new Error("Enter an artifact name.");
    const current = await latestAt(url);
    await catalog.rename(current.artifactId, title);
    return summary(current);
  };

  const remove = async (url: string) => {
    const id = artifactIdFromUrl(projectId, url, input.extensionId);
    await catalog.remove(id, (revisionId) => snapshots.delete(`${revisionId}.html`));
    return { artifactId: id };
  };

  return { publish, read, list, revisions, resolve, resolveRevision, rename, remove };
};

export type ArtifactSummary = Awaited<ReturnType<ReturnType<typeof createArtifactService>["publish"]>>;
export type ArtifactContent = Awaited<ReturnType<ReturnType<typeof createArtifactService>["read"]>>;
