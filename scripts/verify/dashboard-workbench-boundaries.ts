import { posix } from "node:path";

const dashboardSrc = "packages/pstdio-dashboard/src/";
const productCode = /^(modules|shared|lib)(\/|$)/;
const testSupport = /\.(?:p\d\.test|(?:test-)?fixture)\.(?:[cm]?ts|tsx)$/;

const resolveDashboardImport = (file: string, specifier: string) => {
  const path = specifier.replaceAll("\\", "/");
  if (path.startsWith("@/")) return posix.join(dashboardSrc, path.slice(2));
  if (path.startsWith(".")) return posix.join(posix.dirname(file), path);
};

const isWorkbenchModelImplementation = (source: string) =>
  source.startsWith("workbench/model/") && !testSupport.test(source);

export const dashboardWorkbenchFileViolation = (file: string) => {
  // The dashboard compiler adds the React runtime for JSX even without an import.
  if (
    file.startsWith(dashboardSrc) &&
    file.endsWith(".tsx") &&
    isWorkbenchModelImplementation(file.slice(dashboardSrc.length))
  ) {
    return `${file}: place JSX in Workbench presentation code`;
  }
};

export const dashboardWorkbenchImportViolation = (file: string, specifier: string) => {
  if (!file.startsWith(dashboardSrc)) return;
  const source = file.slice(dashboardSrc.length);
  const resolved = resolveDashboardImport(file, specifier);
  const target = resolved?.startsWith(dashboardSrc) ? resolved.slice(dashboardSrc.length) : "";

  if (specifier === "pstdio-dashboard/testing" || /^testing(?:\.[jt]s)?$/.test(target)) {
    return `${file}: keep the dashboard test entry point out of source ("${specifier}")`;
  }
  if (source.startsWith("workbench/") && productCode.test(target)) {
    return `${file}: workbench must not import "${specifier}"`;
  }
  const targetsWorkbench = target === "workbench" || target.startsWith("workbench/");
  const targetsModel = target === "workbench/model" || target.startsWith("workbench/model/");
  if (isWorkbenchModelImplementation(source) && targetsWorkbench && !targetsModel) {
    return `${file}: workbench core must not import "${specifier}"`;
  }
  if (
    source.startsWith("modules/") &&
    targetsWorkbench &&
    target !== "workbench/public" &&
    !target.startsWith("workbench/public/")
  ) {
    return `${file}: import Workbench through src/workbench/public/ ("${specifier}")`;
  }
};
