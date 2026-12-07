const TREE_NODE_DATA_TYPE = "application/x-pstdio-tree-node";

export const writeDraggedTreeNodeId = (dataTransfer: Pick<DataTransfer, "setData">, nodeId: string) => {
  dataTransfer.setData(TREE_NODE_DATA_TYPE, nodeId);
};

export const hasDraggedTreeNode = (dataTransfer: Pick<DataTransfer, "types">) =>
  dataTransfer.types.includes(TREE_NODE_DATA_TYPE);

export const readDraggedTreeNodeId = (dataTransfer: Pick<DataTransfer, "getData">) =>
  dataTransfer.getData(TREE_NODE_DATA_TYPE) || undefined;
