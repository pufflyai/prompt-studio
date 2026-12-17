import { Icon } from "@chakra-ui/react";
import { $applyNodeReplacement, DecoratorNode, type NodeKey, type SerializedLexicalNode } from "lexical";
import { FileText } from "lucide-react";
import type { ReactNode } from "react";
import { ResourceBadge } from "@/components/primitives/resource-badge";
import { resolveIconComponent } from "@/utils/resolve-icon-component";
import type { ReferencePick } from "./reference-context";

type ResourceToken = Omit<ReferencePick, "offset">;

type SerializedReference = SerializedLexicalNode & ResourceToken;

// Undo restores the selected target along with the badge. Only its alias
// belongs in the plain text and Markdown sent to the composer.
export class ResourceReferenceNode extends DecoratorNode<ReactNode> {
  __token: ResourceToken;

  static getType() {
    return "resource-reference";
  }

  static clone(node: ResourceReferenceNode) {
    return new ResourceReferenceNode(node.__token, node.__key);
  }

  constructor(token: ResourceToken, key?: NodeKey) {
    super(key);
    this.__token = token;
  }

  static importJSON({ text, icon, label, target }: SerializedReference) {
    return $createResourceReferenceNode({ text, icon, label, target });
  }

  exportJSON(): SerializedReference {
    return { type: ResourceReferenceNode.getType(), version: 1, ...this.__token };
  }

  pick(offset: number) {
    return { ...this.__token, offset };
  }

  static importDOM() {
    return null;
  }

  exportDOM() {
    return { element: document.createTextNode(this.getTextContent()) };
  }

  getTextContent() {
    return this.__token.text;
  }

  createDOM() {
    return document.createElement("span");
  }

  updateDOM() {
    return false;
  }

  isInline() {
    return true;
  }

  decorate() {
    const { text, label, icon } = this.__token;
    return (
      <ResourceBadge
        data-resource-reference=""
        display="inline-flex"
        verticalAlign="middle"
        maxW="full"
        size="sm"
        fileName={text}
        tooltip={label ?? false}
        icon={<Icon as={resolveIconComponent(icon ?? "") ?? FileText} boxSize="3" aria-hidden />}
      />
    );
  }
}

export const $createResourceReferenceNode = ({ text, icon, label, target }: ResourceToken) =>
  $applyNodeReplacement(new ResourceReferenceNode({ text, icon, label, target }));
