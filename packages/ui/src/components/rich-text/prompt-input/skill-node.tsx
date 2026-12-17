import { Box, Icon } from "@chakra-ui/react";
import { $applyNodeReplacement, DecoratorNode, type NodeKey, type SerializedLexicalNode } from "lexical";
import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";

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
    return (
      <Box
        as="span"
        display="inline-flex"
        alignItems="center"
        verticalAlign="middle"
        gap="2xs"
        bg="bg.muted"
        color="fg"
        borderRadius="md"
        py="2xs"
        px="xs"
        textStyle="label/S/medium"
        maxW="full"
      >
        <Icon as={BookOpen} boxSize="3.5" flexShrink="0" aria-hidden />
        <Box as="span" truncate>
          {this.__name}
        </Box>
      </Box>
    );
  }
}

export const $createSkillNode = (name: string) => $applyNodeReplacement(new SkillNode(name));
