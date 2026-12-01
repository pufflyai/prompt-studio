import {
  DecoratorNode,
  type EditorConfig,
  type LexicalEditor,
  type LexicalNode,
  type SerializedLexicalNode,
} from "lexical";

export type SerializedHRNode = SerializedLexicalNode;

// A divider is an atomic block: text cannot enter it, and Backspace beside it selects or removes it.
export class HRNode extends DecoratorNode<null> {
  static getType() {
    return "hr";
  }

  static clone(node: HRNode) {
    return new HRNode(node?.__key);
  }

  static importJSON(_serializedNode: SerializedHRNode) {
    return $createHRNode();
  }

  exportJSON(): SerializedHRNode {
    return { type: "hr", version: 1 };
  }

  createDOM(_config: EditorConfig, _editor: LexicalEditor): HTMLElement {
    const element = document.createElement("hr");
    element.style = "margin: 2rem 0;";
    return element;
  }

  updateDOM() {
    return false;
  }

  isInline() {
    return false;
  }

  getTextContent() {
    return "\n";
  }

  decorate() {
    return null;
  }
}

export function $createHRNode(): HRNode {
  return new HRNode();
}

export function $isHRNode(node: LexicalNode | null | undefined): node is HRNode {
  return node instanceof HRNode;
}
