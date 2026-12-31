import { frame } from "../../example-frame";
import * as CoreApiExamples from "./core-api.examples";
import * as ExtensionApiExamples from "./extension-api.examples";

export default { title: "Product/Reference/API guides" };

export const RunnableExample = { name: "Core API", ...frame(CoreApiExamples.default, CoreApiExamples.RunnableExample) };

export const ExtensionAPI = {
  name: "Extension API",
  ...frame(ExtensionApiExamples.default, ExtensionApiExamples.RunnableExample),
};
