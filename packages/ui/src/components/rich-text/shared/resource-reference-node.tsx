import { $applyNodeReplacement, DecoratorNode, type NodeKey, type SerializedLexicalNode } from "lexical";
import { type ReactNode, useContext } from "react";
import { ComposerBadge } from "./composer-badge";
import { type ReferencePick, ReferenceSearchContext } from "./reference-context";

type ResourceToken = Omit<ReferencePick, "offset">;

type SerializedReference = SerializedLexicalNode & ResourceToken;

const ReferenceBadge = ({ text, label, icon, target }: ResourceToken) => {
  const open = useContext(ReferenceSearchContext)?.openReference;
  return (
    <ComposerBadge
      kind="resource"
      text={text}
      icon={icon}
      label={label}
      onOpen={target && open ? () => open(target) : undefined}
    />
  );
};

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
    return <ReferenceBadge {...this.__token} />;
  }
}

export const $createResourceReferenceNode = ({ text, icon, label, target }: ResourceToken) =>
  $applyNodeReplacement(new ResourceReferenceNode({ text, icon, label, target }));
