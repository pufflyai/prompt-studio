/** @jsxImportSource @emotion/react */
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@pstdio/ui-core/components";
import { DataTable, DataTableEditCell, dataTableEditControl } from "@pstdio/ui-core/data-table";
import { type ColumnDef, getCoreRowModel, useReactTable } from "@tanstack/react-table";
import { StatusLabel } from "./collection-layout";

export const memberStatus = ["Active", "Away"] as const;
export type MemberStatus = (typeof memberStatus)[number];
export interface Member {
  id: string;
  name: string;
  role: string;
  status: MemberStatus;
}

export const memberColumnIds = ["name", "role", "status"] as const;
export type MemberColumnId = (typeof memberColumnIds)[number];
export const memberColumnLabels: Record<MemberColumnId, string> = { name: "Name", role: "Role", status: "Status" };

export interface MemberColumns {
  columnOrder: MemberColumnId[];
  showRole: boolean;
  showStatus: boolean;
}

interface EditableMembersTableProps extends MemberColumns {
  members: Member[];
  onEdit: (id: string, patch: Partial<Pick<Member, "name" | "role" | "status">>) => void;
  onColumnOrderChange: (order: MemberColumnId[]) => void;
}

export const EditableMembersTable = ({
  members,
  columnOrder,
  showRole,
  showStatus,
  onEdit,
  onColumnOrderChange,
}: EditableMembersTableProps) => {
  const columns: ColumnDef<Member>[] = [
    {
      accessorKey: "name",
      header: memberColumnLabels.name,
      size: 235,
      enableHiding: false,
      cell: ({
        row: {
          original: { id, name },
        },
      }) => (
        <DataTableEditCell
          label={`Edit name for ${name}`}
          value={name}
          onCommit={(next) => onEdit(id, { name: next })}
        />
      ),
    },
    {
      accessorKey: "role",
      header: memberColumnLabels.role,
      size: 185,
      enableHiding: false,
      cell: ({
        row: {
          original: { id, name, role },
        },
      }) => (
        <DataTableEditCell
          label={`Edit role for ${name}`}
          value={role}
          onCommit={(next) => onEdit(id, { role: next })}
        />
      ),
    },
    {
      accessorKey: "status",
      header: memberColumnLabels.status,
      size: 130,
      enableHiding: false,
      cell: ({
        row: {
          original: { id, name, status },
        },
      }) => (
        <Menu>
          <MenuTrigger
            aria-label={`Status for ${name}: ${status}`}
            className="pstdio-action-quiet"
            css={dataTableEditControl}
          >
            <StatusLabel label={status} tone={status === "Active" ? "success" : "neutral"} />
          </MenuTrigger>
          <MenuContent className="pstdio-collection-menu">
            <MenuRadioGroup
              value={status}
              onValueChange={(next) => {
                const value = memberStatus.find((entry) => entry === next);
                if (value) onEdit(id, { status: value });
              }}
            >
              {memberStatus.map((entry) => (
                <MenuRadioItem key={entry} value={entry} closeOnSelect>
                  {entry}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuContent>
        </Menu>
      ),
    },
  ];
  const table = useReactTable({
    data: members,
    columns,
    getRowId: ({ id }) => id,
    getCoreRowModel: getCoreRowModel(),
    state: { columnOrder, columnVisibility: { role: showRole, status: showStatus } },
    onColumnOrderChange: (update) => {
      const order = typeof update === "function" ? update(columnOrder) : update;
      onColumnOrderChange(order.filter((id): id is MemberColumnId => memberColumnIds.some((key) => key === id)));
    },
    enableSorting: false,
    columnResizeMode: "onChange",
  });
  return <DataTable table={table} label="Team members" emptyMessage="No matching team members." />;
};
