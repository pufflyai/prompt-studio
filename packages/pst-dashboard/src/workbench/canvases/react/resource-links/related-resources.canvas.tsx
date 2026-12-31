import { frame, variants } from "../../example-frame";
import * as RelatedResourcesExamples from "./related-resources.examples";
import * as ResourceLinkPickerExamples from "./resource-link-picker.examples";
import * as ResourceLinkProgressExamples from "./resource-link-progress.examples";

export default { title: "Product/Workbench/Resources/Links" };

export const Related = {
  name: "Resource links",
  ...variants(RelatedResourcesExamples.default, {
    Related: RelatedResourcesExamples.Related,
    Empty: RelatedResourcesExamples.Empty,
    Failure: RelatedResourcesExamples.Failure,
    Loading: RelatedResourcesExamples.Loading,
  }),
};

export const Search = {
  name: "Resource link picker",
  ...variants(ResourceLinkPickerExamples.default, {
    Search: ResourceLinkPickerExamples.Search,
    Empty: ResourceLinkPickerExamples.Empty,
    Failure: ResourceLinkPickerExamples.Failure,
  }),
};

export const LinkChangeFeedback = {
  name: "Link progress",
  ...frame(ResourceLinkProgressExamples.default, ResourceLinkProgressExamples.LinkChangeFeedback),
};
