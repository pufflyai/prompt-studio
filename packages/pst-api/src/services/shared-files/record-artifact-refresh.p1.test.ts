import { expect, test } from "bun:test";
import { createProjectWork } from "../project-work";
import type { ProjectRecordsChange } from "../records/types";
import { artifactDocumentKind, artifactRecordKind } from "./artifact-storage";
import { startRecordArtifactRefresh } from "./record-artifact-refresh";

test("remote mounts coalesce by owner and drain the next change before shutdown", async () => {
  const work = createProjectWork();
  let emit!: (change: ProjectRecordsChange) => void;
  const started = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const calls: Array<string[] | undefined> = [];
  let stopped = false;
  const close = startRecordArtifactRefresh(
    {
      subscribeProjectChanges: (listener) => {
        emit = listener;
        return () => {
          stopped = true;
        };
      },
    },
    work,
    async (id, owners, signal) => {
      expect(id).toBe("p");
      calls.push(owners ? [...owners] : undefined);
      if (calls.length === 1) {
        started.resolve();
        await resume.promise;
      } else {
        second.resolve();
        await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
      }
    },
  );
  const event = { projectId: "p", origin: "remote" as const, kinds: [`notes/${artifactRecordKind}`] };
  try {
    emit({ ...event, origin: "local" });
    emit({ ...event, kinds: ["other/ticket"] });
    await Bun.sleep(0);
    expect(calls).toEqual([]);
    emit(event);
    emit({ ...event, kinds: [`notes/${artifactDocumentKind}`, `files/${artifactRecordKind}`] });
    await started.promise;
    emit(event);
    emit({ ...event, origin: "reset", kinds: [] });
    emit(event);
    resume.resolve();
    await second.promise;
    expect(calls).toEqual([["notes", "files"], undefined]);
  } finally {
    resume.resolve();
    await close();
  }
  expect(stopped).toBe(true);
  emit(event);
  await Bun.sleep(0);
  expect(calls).toHaveLength(2);
});
