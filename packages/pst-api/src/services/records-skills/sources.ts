import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { RecordKindDeclarations } from "pst-api-contracts/extension-kernel";
import { remapPackageAssets } from "pst-extensions";
import { resolveEnabledSourceForRecord } from "../../features/extensions/project-extension-runtime-snapshot";
import { isRecord } from "../extension-asset-catalog";
import { toExtensionSkill } from "../skill-catalog";
import { recordSkillId } from "./read";
import type { RecordsSkillsInput, SkillContext, SkillUnit } from "./types";
import { StaleRecordSkill } from "./values";

export const currentSkillSource = async (
  input: RecordsSkillsInput,
  context: SkillContext,
  unit: SkillUnit,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const ready = () =>
    input.catalog.readPublishedSnapshot(context.projectId)?.generation === context.snapshot.generation;
  if (!ready()) return false;
  const source = await input.readSource(context.projectId, unit.source.extensionInstanceId);
  signal.throwIfAborted();
  return (
    ready() &&
    !!source?.instance.enabled &&
    source.installedSource.id === unit.source.installedExtensionId &&
    canonicalExtensionId(source.installedSource.extension_id) === unit.source.ownerId &&
    source.installedSource.source_path === unit.instanceSourcePath
  );
};

const declaredSkillKind = (
  extension: SkillContext["snapshot"]["runtime"]["extensions"][number],
  contribution: unknown,
) => {
  if (!isRecord(contribution) || !isRecord(contribution.from) || !isRecord(contribution.from.records)) return;
  const kind = contribution.from.records.kind;
  const storage = extension.definition.storage;
  const kinds: RecordKindDeclarations = storage && "kinds" in storage ? (storage.kinds ?? {}) : {};
  if (
    extension.extensionApiMode?.storage !== "records" ||
    typeof kind !== "string" ||
    !Object.hasOwn(kinds, kind) ||
    !kinds[kind]?.indexes?.some((index) => index.equality?.length === 1 && index.equality[0] === "name")
  )
    throw new Error("Skill contribution must name its admitted owner kind with a name equality index");
  return { kind, declaration: kinds[kind]! };
};

/** Only normalized, currently admitted declarations can open owner-local shared skill records. */
export const loadSkillContext = async (input: RecordsSkillsInput, projectId: string, signal: AbortSignal) => {
  const snapshot = await input.catalog.get(projectId);
  signal.throwIfAborted();
  if (snapshot.stale || input.catalog.readPublishedSnapshot(projectId)?.generation !== snapshot.generation)
    throw new StaleRecordSkill("Skill contribution generation changed");
  const context: SkillContext = { projectId, snapshot, units: [], packageSkills: new Map(), diagnostics: new Map() };
  for (const skill of snapshot.runtime.skills) {
    const enabled = resolveEnabledSourceForRecord(
      skill.sourcePath,
      snapshot.enabledSources,
      snapshot.runtime.extensions,
    );
    const extension = snapshot.runtime.extensions.find(
      (row) => row.sourcePath === skill.sourcePath && row.id === skill.extensionId,
    );
    if (
      !enabled?.instance.enabled ||
      !extension ||
      canonicalExtensionId(enabled.installedSource.extension_id) !== extension.id
    )
      continue;
    const identity = {
      sourcePath: skill.sourcePath,
      instanceSourcePath: enabled.installedSource.source_path,
      source: {
        projectId,
        ownerId: extension.id,
        extensionInstanceId: enabled.instance.id,
        installedExtensionId: enabled.installedSource.id,
        installName: enabled.installedSource.install_name,
        contributionId: skill.localId,
        kind: "",
        createdAt: enabled.instance.created_at,
        updatedAt: enabled.instance.updated_at,
      },
    };
    const contribution = skill.contribution;
    const declared = declaredSkillKind(extension, contribution);
    if (declared) {
      const { kind } = declared;
      const unit: SkillUnit = {
        ...identity,
        source: { ...identity.source, kind },
        type: "records",
        kind,
        id: recordSkillId(identity.source, ""),
      };
      if (!(await currentSkillSource(input, context, unit, signal)))
        throw new StaleRecordSkill("Skill contribution changed");
      await input.records.registerKinds({ projectId, ownerId: extension.id, kinds: { [kind]: declared.declaration } });
      if (!(await currentSkillSource(input, context, unit, signal)))
        throw new StaleRecordSkill("Skill contribution changed");
      context.units.push(unit);
    } else {
      const item = toExtensionSkill({
        contribution: remapPackageAssets(contribution, extension.packagePath, enabled.installedSource.source_path),
        assetRoot: enabled.installedSource.source_path,
        includeDisabled: true,
        installedSource: enabled.installedSource,
        instance: enabled.instance,
        key: skill.localId,
        pref: undefined,
        projectId,
      });
      if (item) {
        context.units.push({ ...identity, id: item.id, type: "static", skill: item });
        const sameName = context.packageSkills.get(item.name) ?? [];
        sameName.push(item);
        context.packageSkills.set(item.name, sameName);
      }
    }
  }
  return context;
};
