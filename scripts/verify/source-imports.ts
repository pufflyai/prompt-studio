import {
  createSourceFile,
  forEachChild,
  isIdentifier,
  isNewExpression,
  isStringLiteralLike,
  type Node,
  preProcessFile,
  ScriptTarget,
} from "typescript";

export const sourceImports = (source: string) =>
  preProcessFile(source, true, true).importedFiles.map((file) => file.fileName);

// Workers resolve entry points outside the normal module import graph.
// A URL may be constructed separately before it is passed to the worker.
export const workerEntrypoints = (source: string, file: string) => {
  const paths: string[] = [];
  if (!source.includes("Worker") && !source.includes("import.meta")) return paths;
  const tree = createSourceFile(file, source, ScriptTarget.Latest);
  const visit = (node: Node) => {
    if (isNewExpression(node) && isIdentifier(node.expression)) {
      const [entry, base] = node.arguments ?? [];
      const worker = node.expression.text === "Worker";
      const localUrl = node.expression.text === "URL" && base?.getText(tree) === "import.meta.url";
      if ((worker || localUrl) && entry && isStringLiteralLike(entry)) paths.push(entry.text);
    }
    forEachChild(node, visit);
  };
  visit(tree);
  return paths;
};
