import { Box, Icon, useRecipe } from "@chakra-ui/react";
import { $applyNodeReplacement, DecoratorNode, type NodeKey, type SerializedLexicalNode } from "lexical";
import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";

type SerializedSkill = SerializedLexicalNode & { name: string; text: string };

const SkillChip = ({ name }: { name: string }) => {
  const styles = useRecipe({ key: "skillChip" });
  return (
    <Box as="span" css={styles()}>
      <Icon as={BookOpen} aria-hidden />
      <span>{name}</span>
    </Box>
  );
};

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
    return <SkillChip name={this.__name} />;
  }
}

export const $createSkillNode = (name: string) => $applyNodeReplacement(new SkillNode(name));
