import { createHash } from "node:crypto";
import { z } from "zod";

// One internal controller permission and budget covers all project-defined jobs.
export const jobFamily = "workspace-job";
export const jobPolicy = z.strictObject({
  image: z.string().regex(/^[^\s@]+@sha256:[a-f0-9]{64}$/),
  maxCpu: z.int().positive(),
  maxMemoryGiB: z.int().positive(),
  maxDiskGiB: z.int().positive(),
  previewOrigin: z.url({ protocol: /^https$/ }),
});
export const projectTemplate = z.strictObject({
  name: z.string().regex(/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/),
  cpu: z.string().regex(/^(?:[1-9]\d{0,6}m|(?:0|[1-9]\d{0,3})(?:\.\d{1,3})?)$/),
  memory: z.string().regex(/^[1-9]\d{0,7}(Mi|Gi)$/),
  diskGiB: z.int().positive(),
  port: z
    .int()
    .min(1024)
    .max(65535)
    .refine((port) => ![3284, 5900, 5901, 6080, 9222, 9229].includes(port))
    .optional(),
});

// Only the resource shape goes into the shared controller catalog. Project names,
// source, commands and transfer URLs belong to the account's workspace alone.
export function runtimeManifest(policy: z.infer<typeof jobPolicy>, input: z.infer<typeof projectTemplate>) {
  const { port, diskGiB } = input;
  const cpu = input.cpu.endsWith("m") ? Number(input.cpu.slice(0, -1)) : Math.round(Number(input.cpu) * 1000);
  const memory = parseInt(input.memory, 10) * (input.memory.endsWith("Gi") ? 1024 : 1);
  if (cpu < 1 || cpu > policy.maxCpu * 1000 || memory > policy.maxMemoryGiB * 1024 || diskGiB > policy.maxDiskGiB)
    return null;
  const spec = {
    image: policy.image,
    harness: {
      command: ["bun", "/opt/pstdio/job.ts"],
      env: {
        HOME: "/workspace",
        ...(port ? { PORT: String(port), WORKSPACE_PREVIEW_ORIGIN: policy.previewOrigin } : {}),
      },
    },
    resources: {
      cpu: cpu % 1000 === 0 ? String(cpu / 1000) : `${cpu}m`,
      memory: `${memory}Mi`,
      ephemeralStorage: `${diskGiB + 1}Gi`,
    },
    persistence: {
      mounts: [{ name: "checkout", target: "/workspace", maxBytes: diskGiB * 1024 ** 3, maxFiles: 2000000 }],
    },
    timeouts: { start: "7m", maxAge: "2h", idle: "2h", disconnectGrace: "30s", terminateGrace: "10s" },
    previews: port ? { web: { port } } : {},
  };
  const version = `1.0.0-${createHash("sha256").update(JSON.stringify(spec)).digest("hex").slice(0, 32)}`;
  return {
    apiVersion: "pocketcoder.dev/v1alpha1",
    kind: "Template",
    metadata: { name: jobFamily },
    spec: { ...spec, version },
  };
}
