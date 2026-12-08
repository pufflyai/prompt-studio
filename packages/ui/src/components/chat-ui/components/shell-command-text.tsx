import { Fragment } from "react";
import { Prism } from "@/components/rich-text/shared/prism-global";
import "prismjs/components/prism-bash";

type ShellToken = ReturnType<typeof Prism.tokenize>[number];

const tokenClassNames: Record<string, string> = {
  comment: "rich-text__tokenComment",
  function: "rich-text__tokenFunction",
  keyword: "rich-text__tokenProperty",
  operator: "rich-text__tokenOperator",
  punctuation: "rich-text__tokenPunctuation",
  string: "rich-text__tokenSelector",
  variable: "rich-text__tokenVariable",
};

const ShellTokens = ({ tokens }: { tokens: ShellToken[] }) =>
  tokens.map((token, index) => {
    if (typeof token === "string") return <Fragment key={index}>{token}</Fragment>;
    return (
      <span className={tokenClassNames[token.type]} key={index}>
        <ShellTokens tokens={Array.isArray(token.content) ? token.content : [token.content]} />
      </span>
    );
  });

export const ShellCommandText = ({ code }: { code: string }) =>
  Prism.languages.bash ? <ShellTokens tokens={Prism.tokenize(code, Prism.languages.bash)} /> : code;
