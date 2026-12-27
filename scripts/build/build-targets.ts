type BuildTarget = {
  target: string;
  pkg: string;
  bin: string;
};

export const resolveBuildTargets = (
  buildTargets: BuildTarget[],
  packageOverride = process.env.PSTDIO_BUILD_PLATFORM_PKG,
) => {
  if (!packageOverride) return buildTargets;

  const buildTarget = buildTargets.find((target) => target.pkg === packageOverride);
  if (!buildTarget) {
    throw new Error(`No compiled build target is configured for PSTDIO_BUILD_PLATFORM_PKG=${packageOverride}`);
  }

  return [buildTarget];
};

// JavaScriptCore bytecode must match the runtime. Never emit it for cross builds.
export const nativeBytecodeFlags = (
  target: string,
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
) => {
  if (target !== `bun-${platform}-${arch}`) return [];
  return target === "bun-darwin-arm64" || target === "bun-linux-x64" ? ["--bytecode", "--format=esm"] : [];
};
