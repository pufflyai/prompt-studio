import { createHash } from "node:crypto";
import type { Skill, SkillFile } from "pstdio-api-contracts";
import type { AssetReference, ExtensionAssetsApi, Records, RecordView } from "pstdio-api-contracts/extension-kernel";
import { canonicalJson } from "pstdio-sync-contracts";
import { InvalidRecordSkill, parseRecordSkill, StaleRecordSkill } from "./values";

export interface RecordSkillSource {
  projectId: string;
  ownerId: string;
  extensionInstanceId: string;
  installedExtensionId: string;
  installName: string;
  contributionId: string;
  kind: string;
  createdAt: string;
  updatedAt: string;
}

const readAssetText = async (assets: Pick<ExtensionAssetsApi, "read">, asset: AssetReference, signal?: AbortSignal) => {
  signal?.throwIfAborted();
  const reader = (await assets.read(asset)).getReader();
  const hash = createHash("sha256");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const chunks: string[] = [];
  const decode = (chunk?: Uint8Array) => {
    try {
      chunks.push(decoder.decode(chunk, { stream: chunk !== undefined }));
    } catch {
      throw new InvalidRecordSkill("Skill asset must contain UTF-8 text");
    }
  };
  let bytes = 0,
    finished = false;
  const abort = () => {
    void reader.cancel(signal?.reason).catch(() => {});
  };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    while (true) {
      signal?.throwIfAborted();
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) {
        finished = true;
        break;
      }
      bytes += value.byteLength;
      if (bytes > asset.byteLength) throw new InvalidRecordSkill("Skill asset integrity mismatch");
      hash.update(value);
      decode(value);
    }
    if (bytes !== asset.byteLength || hash.digest("hex") !== asset.sha256)
      throw new InvalidRecordSkill("Skill asset integrity mismatch");
    decode();
    return chunks.join("");
  } finally {
    signal?.removeEventListener("abort", abort);
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
};

export const recordSkillKey = (contributionId: string, itemId: string) =>
  `records:${Buffer.from(contributionId).toString("hex")}:${Buffer.from(itemId).toString("hex")}`;

/** Static contribution keys are arbitrary strings; their legacy IDs must never alias a Records skill. */
export const recordSkillId = (
  source: Pick<RecordSkillSource, "extensionInstanceId" | "contributionId">,
  itemId: string,
) => `record-skill:${source.extensionInstanceId}:${recordSkillKey(source.contributionId, itemId)}`;

export const readRecordSkill = async (input: {
  source: RecordSkillSource;
  row: RecordView;
  records: Pick<Records, "get">;
  assets: Pick<ExtensionAssetsApi, "read">;
  signal?: AbortSignal;
  isCurrent(): Promise<boolean>;
}) => {
  const { source, row } = input;
  const fingerprint = canonicalJson(row.value);
  const assertCurrent = async () => {
    input.signal?.throwIfAborted();
    if (!(await input.isCurrent())) throw new StaleRecordSkill("Skill contribution is no longer enabled");
    const current = await input.records.get(row.id);
    if (
      !current ||
      current.kind !== source.kind ||
      current.rev !== row.rev ||
      canonicalJson(current.value) !== fingerprint
    )
      throw new StaleRecordSkill("Skill item changed during the catalog read");
  };
  await assertCurrent();
  if (row.kind !== source.kind) throw new InvalidRecordSkill("Skill belongs to another record kind");
  const value = parseRecordSkill(row.value);
  const files: SkillFile[] = [];
  for (const [path, content] of Object.entries(value.files).sort(([a], [b]) => (a < b ? -1 : Number(a > b)))) {
    input.signal?.throwIfAborted();
    files.push({
      path,
      encoding: "utf8",
      content: typeof content === "string" ? content : await readAssetText(input.assets, content.$asset, input.signal),
    });
  }
  await assertCurrent();
  const key = recordSkillKey(source.contributionId, row.id);
  return {
    id: recordSkillId(source, row.id),
    key,
    project_id: source.projectId,
    name: value.name,
    title: value.title ?? value.name,
    description: value.description,
    files,
    source_kind: "extension",
    enabled: true,
    editable: true,
    extension_instance_id: source.extensionInstanceId,
    extension_id: source.ownerId,
    installed_extension_id: source.installedExtensionId,
    install_name: source.installName,
    created_at: source.createdAt,
    updated_at: source.updatedAt,
    deleted_at: null,
  } satisfies Skill;
};
