import { Separator } from "@ui-sdk/react/separator";
import "./chat-message-chrome.css";

export interface ModelSwapSeparatorProps {
  fromModel: string;
  toModel: string;
}

export const ModelSwapSeparator = (props: ModelSwapSeparatorProps) => {
  const { fromModel, toModel } = props;

  return (
    <div className="pstdio-chat-model-swap">
      <Separator decorative />
      <span>
        Model changed from {fromModel} to {toModel}.
      </span>
      <Separator decorative />
    </div>
  );
};
