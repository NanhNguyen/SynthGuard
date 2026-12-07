import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface ColumnDef<T> {
  key: string;
  header: string;
  numeric?: boolean;
  mono?: boolean;
  render?: (row: T) => ReactNode;
  className?: string;
}

export interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey?: (row: T, index: number) => string;
  emptyMessage?: string;
  className?: string;
}

export function DataTable<T extends object>({
  columns,
  rows,
  rowKey,
  emptyMessage = "No rows to display.",
  className,
}: DataTableProps<T>) {
  return (
    <div
      className={cn(
        "w-full overflow-x-auto rounded-md border border-border",
        className
      )}
    >
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/50">
            {columns.map((col) => (
              <th
                key={col.key}
                className={cn(
                  "px-3.5 py-2.5 text-xs font-medium text-muted-foreground",
                  col.numeric ? "text-right" : "text-left",
                  col.className
                )}
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={columns.length}
                className="px-3.5 py-6 text-center text-sm text-muted-foreground"
              >
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row, idx) => (
              <tr
                key={rowKey ? rowKey(row, idx) : String(idx)}
                className="transition-colors hover:bg-muted/30"
              >
                {columns.map((col) => {
                  const raw = (row as Record<string, unknown>)[col.key];
                  const content = col.render
                    ? col.render(row)
                    : raw === null || raw === undefined
                      ? "—"
                      : String(raw);
                  return (
                    <td
                      key={col.key}
                      className={cn(
                        "px-3.5 py-2 text-card-foreground",
                        col.numeric && "text-right tabular-nums",
                        col.mono && "font-mono text-xs",
                        col.className
                      )}
                    >
                      {content}
                    </td>
                  );
                })}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
