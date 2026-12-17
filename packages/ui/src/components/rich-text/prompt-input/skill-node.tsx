import { $applyNodeReplacement, DecoratorNode, type NodeKey, type SerializedLexicalNode } from "lexical";
import type { ReactNode } from "react";

import { ComposerBadge } from "../shared/composer-badge";

type SerializedSkill = SerializedLexicalNode & { name: string; text: string };

// The agent receives a plain instruction. Only explicit skill selections become atomic editor tokens.
export class SkillNode extends DecoratorNode<ReactNode> {
  __name: string;

  static getType() {
    return "skill";
  }

  static clone(node: SkillNode) {
    return new SkillNode(node.__name, node.__key);
  }

  constructor(name: string, key?: NodeKey) {
    super(key);
    this.__name = name;
  }

  static importJSON(node: SerializedSkill) {
    return $createSkillNode(node.name);
  }

  exportJSON(): SerializedSkill {
    return { type: "skill", version: 1, name: this.__name, text: this.getTextContent() };
  }

  getTextContent() {
    return `Use the ${this.__name} skill`;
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
    return <ComposerBadge kind="skill" text={this.__name} icon="book-open" label={this.__name} />;
  }
}

export const $createSkillNode = (name: string) => $applyNodeReplacement(new SkillNode(name));
