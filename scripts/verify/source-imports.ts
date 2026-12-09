import { preProcessFile } from "typescript";

export const sourceImports = (source: string) =>
  preProcessFile(source, true, true).importedFiles.map((file) => file.fileName);
