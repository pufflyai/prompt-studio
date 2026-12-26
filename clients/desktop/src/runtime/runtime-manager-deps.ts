import { randomUUID } from "node:crypto";
import type { EventEmitter } from "node:events";
import { existsSync } from "node:fs";
import {
  discoverRuntime,
  isRuntimePidAlive,
  observeRuntimeShutdown,
  readBlockedFolders,
  readRuntimeDescriptor,
  requestRuntimeShutdown,
  resolveRuntimeEnvironment,
  waitForRuntimeExit,
} from "pstdio/runtime";
import { canReadFolder } from "./blocked-runtime";
import { verifyExternalRuntime } from "./runtime-controller";
import { spawnRuntimeProcess } from "./runtime-process";

type RuntimeProcess = {
  pid?: number;
  kill: (signal?: NodeJS.Signals | number) => boolean;
  readOutput: () => string;
  once: EventEmitter["once"];
};

type RuntimeSpawnOptions = {
  env: NodeJS.ProcessEnv;
  outputPath: string;
};

export type RuntimeManagerDeps = {
  canReadFolder: typeof canReadFolder;
  readBlockedFolders: typeof readBlockedFolders;
  createInstanceId: () => string;
  discoverRuntime: typeof discoverRuntime;
  existsSync: typeof existsSync;
  isRuntimePidAlive: typeof isRuntimePidAlive;
  observeRuntimeShutdown: typeof observeRuntimeShutdown;
  readRuntimeDescriptor: typeof readRuntimeDescriptor;
  resolveEnvironment: typeof resolveRuntimeEnvironment;
  requestRuntimeShutdown: typeof requestRuntimeShutdown;
  sleep: (milliseconds: number) => Promise<void>;
  spawn: (path: string, args: string[], options: RuntimeSpawnOptions) => RuntimeProcess;
  verifyExternalRuntime: typeof verifyExternalRuntime;
  waitForRuntimeExit: typeof waitForRuntimeExit;
};

export const defaultRuntimeManagerDeps: RuntimeManagerDeps = {
  canReadFolder,
  readBlockedFolders,
  createInstanceId: randomUUID,
  discoverRuntime,
  existsSync,
  isRuntimePidAlive,
  observeRuntimeShutdown,
  readRuntimeDescriptor,
  resolveEnvironment: resolveRuntimeEnvironment,
  requestRuntimeShutdown,
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  spawn: spawnRuntimeProcess,
  verifyExternalRuntime,
  waitForRuntimeExit,
};
