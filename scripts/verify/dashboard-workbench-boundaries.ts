import { posix } from "node:path";

const dashboardSrc = "packages/pstdio-dashboard/src/";
const productCode = /^(modules|shared|lib)(\/|$)/;

const resolveDashboardImport = (file: string, specifier: string) => {
  if (specifier.startsWith("@/")) return posix.normalize(specifier.slice(2));
  if (specifier.startsWith(".")) return posix.join(posix.dirname(file), specifier);
};

export const dashboardWorkbenchViolation = (file: string, specifier: string) => {
  if (!file.startsWith(dashboardSrc)) return;
  const source = file.slice(dashboardSrc.length);
  const target = resolveDashboardImport(source, specifier);
  if (!target) return;

  if (source.startsWith("workbench/") && productCode.test(target)) {
    return `${file}: workbench must not import "${specifier}"`;
  }
  if (
    source.startsWith("modules/") &&
    target.startsWith("workbench/") &&
    target !== "workbench/public" &&
    !target.startsWith("workbench/public/")
  ) {
    return `${file}: import Workbench through src/workbench/public/ ("${specifier}")`;
  }
};
